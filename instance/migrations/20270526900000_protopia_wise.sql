-- Payments read from Wise and matched to guests (web/src/modules/m20-stays/wise/README.md).
-- One payment can be told to the portal several times: by Wise's webhook, by reading the account, and by the "you received" email.
-- It is kept as one row of stay_incoming_payments, which learns more each time, and counts once.
-- * public.wise_keep(): keeps what Wise said, or adds it to the row that is there.
-- * public.wise_settle(): puts a payment on a stay and, when asked, counts it as paid. What was there before is kept for Undo.
-- * public.wise_undo(): takes that back.
-- * public.wise_board(): the "Who is this from?" list and the latest matches. Admins only.
-- Only the server calls the first three, after checking who asks. Nothing here sends or moves money.
-- No real names or amounts in this file: the repo is public. Needs 20270106000000 and 20270520900000. Safe to run again.
begin;
set local lock_timeout = '5s';

alter table public.stay_incoming_payments
  -- Who told us, and under which number: {"webhook": "36454", "balance": "…", "statement": "TRANSFER-36454", "activity": "…", "email": "…"}
  add column if not exists seen        jsonb not null default '{}' check (jsonb_typeof(seen) = 'object'),
  -- How its stay was found: the booking code, a name and amount that fit, a sender someone matched before, or a person
  add column if not exists how         text check (how in ('code', 'name', 'sender', 'hand')),
  add column if not exists matched_at  timestamptz,
  -- Somebody took a match back: from then on only a person matches it
  add column if not exists by_hand     boolean not null default false,
  -- Wise cancelled it or sent it back
  add column if not exists returned_at timestamptz,
  -- What the stay and its payment were before, for Undo
  add column if not exists before      jsonb;

alter table public.stay_payments drop constraint if exists stay_payments_source_check;
alter table public.stay_payments add constraint stay_payments_source_check check (source in ('guest', 'manual', 'wise-email', 'wise'));

-- Whose money a sender's is, as an admin said. No stay: never a guest's. Gone with the stay
create table if not exists public.wise_senders (
  id         uuid primary key default gen_random_uuid(),
  -- The words of the name in order, without accents: "doe jane"
  sender     text not null check (length(sender) between 2 and 200),
  stay_id    uuid references public.stays(id) on delete cascade,
  created_by uuid references public.user_profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  unique nulls not distinct (sender, stay_id)
);
create index if not exists wise_senders_stay on public.wise_senders (stay_id);
create index if not exists wise_senders_created_by on public.wise_senders (created_by);

-- The last time the account was read, and whose it is. No key and no name in here
create table if not exists public.wise_reading (
  id         boolean primary key default true check (id),
  profiles   bigint[] not null default '{}',
  -- statement: with the message the payer wrote. activity: without
  way        text check (way in ('statement', 'activity')),
  tried_at   timestamptz,
  ok_at      timestamptz,
  heard_at   timestamptz,
  problem    text check (length(problem) <= 300)
);
insert into public.wise_reading (id) values (true) on conflict do nothing;

alter table public.wise_senders enable row level security;
alter table public.wise_reading enable row level security;
revoke all on public.wise_senders, public.wise_reading from public, anon, authenticated;
grant all on public.wise_senders, public.wise_reading to service_role;

-- Money that isn't a guest's is nobody's business but the admins'
drop policy if exists "incoming payments: the team reads" on public.stay_incoming_payments;
create policy "incoming payments: the team reads" on public.stay_incoming_payments for select to authenticated
  using ((select private.stays_admin()) or (stay_id is not null and (select private.stays_host())));

-- The digits that make two of Wise's numbers the same payment: TRANSFER-36454 and 36454
create or replace function private.wise_number(p text) returns text language sql immutable set search_path = '' as $$
  select case when length(d) >= 5 then d end from (select regexp_replace(coalesce(p, ''), '^[A-Za-z_-]+', '') as d) x where d ~ '^[0-9]+$'
$$;
-- Two names that can be one person's: every word of the shorter is in the longer. A missing name fits anybody
create or replace function private.wise_same_name(a text, b text) returns boolean language sql immutable set search_path = '' as $$
  select coalesce(a, '') = '' or coalesce(b, '') = '' or string_to_array(a, ' ') <@ string_to_array(b, ' ') or string_to_array(b, ' ') <@ string_to_array(a, ' ')
$$;

-- p: source, id, at, amount, currency, sender, sender_words, reference, subject, returned, only_fill (never a new row)
create or replace function public.wise_keep(p jsonb) returns public.stay_incoming_payments language plpgsql security definer set search_path = '' as $$
declare r public.stay_incoming_payments; v_source text := p->>'source'; v_ext text := nullif(p->>'id', ''); v_at timestamptz := coalesce(nullif(p->>'at', '')::timestamptz, now());
  v_amount numeric := round(nullif(p->>'amount', '')::numeric, 2); v_currency text := nullif(p->>'currency', ''); v_words text := coalesce(p->>'sender_words', ''); v_mail text;
begin
  if v_source is null or v_source not in ('webhook', 'balance', 'credit', 'statement', 'activity', 'email') or v_ext is null then raise exception 'Not a payment'; end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('wise'));
  v_mail := case when v_source = 'email' then v_ext else left('wise:' || v_source || ':' || v_ext, 200) end;
  -- The same one again, or the same number from another side
  select * into r from public.stay_incoming_payments i
   where i.message_id = v_mail or i.seen->>v_source = v_ext
      or (v_source <> 'email' and private.wise_number(v_ext) is not null and not i.seen ? v_source
          and exists (select 1 from jsonb_each_text(i.seen) s where s.key <> 'email' and private.wise_number(s.value) = private.wise_number(v_ext)))
   order by (i.message_id = v_mail or i.seen->>v_source = v_ext) desc nulls last, i.created_at limit 1 for update;
  -- Another side's word about the same money: the same amount within two days, and no other name. The nearest, and each side once.
  -- Never for one that may be money going out: its name could be somebody else's
  if r.id is null and v_amount is not null and v_currency is not null and not coalesce((p->>'returned')::boolean, false) and not coalesce((p->>'only_fill')::boolean, false) then
    select * into r from public.stay_incoming_payments i
     where i.amount = v_amount and i.currency = v_currency and not i.seen ? v_source and not (v_source = 'email' and i.seen = '{}'::jsonb) and i.returned_at is null
       and coalesce(i.received_at, i.created_at) between v_at - interval '48 hours' and v_at + interval '48 hours'
       and private.wise_same_name(private.wise_words(i.sender), v_words)
     order by (coalesce(i.sender, '') <> '' and v_words <> '') desc, abs(extract(epoch from coalesce(i.received_at, i.created_at) - v_at)) limit 1 for update;
  end if;
  if r.id is null then
    if coalesce((p->>'only_fill')::boolean, false) or coalesce((p->>'returned')::boolean, false) then return null; end if;
    insert into public.stay_incoming_payments (message_id, received_at, amount, currency, sender, reference, subject, seen)
    values (v_mail, v_at, v_amount, v_currency, nullif(left(p->>'sender', 200), ''), nullif(left(p->>'reference', 200), ''), nullif(left(p->>'subject', 300), ''), jsonb_build_object(v_source, v_ext)) returning * into r;
    return r;
  end if;
  update public.stay_incoming_payments i set seen = case when i.seen ? v_source then i.seen else i.seen || jsonb_build_object(v_source, v_ext) end,
      amount = coalesce(i.amount, v_amount), currency = coalesce(i.currency, v_currency), subject = coalesce(i.subject, nullif(left(p->>'subject', 300), '')),
      -- The account knows better than an email what a name or a message says
      sender = case when v_source = 'email' then coalesce(i.sender, nullif(left(p->>'sender', 200), '')) else coalesce(nullif(left(p->>'sender', 200), ''), i.sender) end,
      reference = case when v_source = 'email' then coalesce(i.reference, nullif(left(p->>'reference', 200), '')) else coalesce(nullif(left(p->>'reference', 200), ''), i.reference) end
   where i.id = r.id returning * into r;
  return r;
end $$;

-- The same words as web/src/modules/m20-stays/lib/incoming.ts › nameWords, in order
create or replace function private.wise_words(p text) returns text language sql stable set search_path = '' as $$
  select coalesce(string_agg(distinct w, ' ' order by w), '') from unnest(regexp_split_to_array(replace(replace(lower(regexp_replace(normalize(coalesce(p, ''), NFD), '[\u0300-\u036f]', '', 'g')), '''', ''), '’', ''), '[^a-z0-9]+')) w where length(w) > 1
$$;

-- What was paid in the stay's own currency, and the stage that makes: as public.stay_payment_check, for the server
create or replace function private.wise_stage(p_stay uuid) returns text language sql stable security definer set search_path = '' as $$
  select case when s.total_amount is not null and p.paid >= s.total_amount then 'fully_paid' when p.n > 0 then 'deposit_paid' end
    from public.stays s, lateral (select count(*) as n, coalesce(sum(y.amount) filter (where y.currency = s.currency), 0) as paid from public.stay_payments y where y.stay_id = s.id and y.checked_at is not null) p
   where s.id = p_stay
$$;

-- p_counts: what it counts as in the stay's currency, when Wise received another one
create or replace function public.wise_settle(p_id uuid, p_stay uuid, p_how text, p_check boolean, p_by uuid default null, p_counts numeric default null, p_remember boolean default false)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare r public.stay_incoming_payments; s public.stays; y public.stay_payments; v_new public.stays; v_tz text := coalesce((select time_zone from public.community_settings where id), 'UTC');
  v_amount numeric; v_did text; v_words text; v_seen jsonb; v_on date; v_before jsonb;
begin
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('wise'));
  select * into r from public.stay_incoming_payments where id = p_id for update;
  if r.id is null then raise exception 'No such payment.' using errcode = 'P0001'; end if;
  if r.returned_at is not null then raise exception 'Wise sent this money back.' using errcode = 'P0001'; end if;
  if r.stay_id is not null and r.stay_id <> p_stay then raise exception 'It is matched already.' using errcode = 'P0001'; end if;
  if p_by is null and r.by_hand then raise exception 'A person decides on this one.' using errcode = 'P0001'; end if;
  select * into s from public.stays where id = p_stay for update;
  if s.id is null then raise exception 'No such stay.' using errcode = 'P0001'; end if;
  if r.amount is null or r.amount <= 0 or r.currency is null then
    if p_check then raise exception 'Wise didn''t say how much it was. Record it on the stay by hand.' using errcode = 'P0001'; end if;
    v_amount := r.amount;
  elsif r.currency = s.currency then v_amount := r.amount;
  elsif p_counts > 0 then v_amount := round(p_counts, 2);
  else raise exception 'It came in as %, and the stay is in %. Say how much it counts for.', r.currency, s.currency using errcode = 'P0001'; end if;

  v_seen := jsonb_build_object('amount', r.amount, 'currency', r.currency, 'sender', r.sender, 'reference', r.reference, 'received_at', r.received_at, 'message_id', r.message_id);
  v_on := (coalesce(r.received_at, r.created_at) at time zone v_tz)::date;
  v_before := jsonb_build_object('stage', s.stage, 'hold_until', s.hold_until);

  if r.stay_id is not null then
    -- On this stay already, from an email: only the counting is left
    select * into y from public.stay_payments where id = r.payment_id for update;
    if y.id is null or y.checked_at is not null or not p_check then return jsonb_build_object('did', 'nothing', 'payment', r.payment_id, 'stage', s.stage, 'was', s.stage); end if;
    v_did := coalesce(r.before->>'did', 'claimed'); v_before := v_before || jsonb_build_object('payment', coalesce(r.before->'payment', '{}'::jsonb));
  else
    -- The guest said they paid this, and nobody has counted it yet
    select * into y from public.stay_payments where stay_id = s.id and checked_at is null and wise_seen is null and claimed_at is not null and (amount is null or abs(amount - v_amount) < 1) order by created_at limit 1 for update;
    if y.id is not null then v_did := 'claimed';
    else
      -- Somebody wrote it down by hand: the same money, so it is tied to it and counts once
      select * into y from public.stay_payments where stay_id = s.id and checked_at is not null and wise_seen is null and currency = s.currency and abs(amount - v_amount) < 1 and (method is null or method in ('wise', 'bank'))
         and coalesce(paid_on, (coalesce(claimed_at, checked_at) at time zone v_tz)::date) between v_on - 14 and v_on + 14 order by abs(coalesce(paid_on, checked_at::date) - v_on) limit 1 for update;
      if y.id is not null then v_did := 'tied'; end if;
    end if;
    if y.id is null then
      v_did := 'made';
      insert into public.stay_payments (stay_id, kind, source, method, amount, currency)
      values (s.id, case when exists (select 1 from public.stay_payments x where x.stay_id = s.id and x.checked_at is not null) then 'balance' when s.total_amount is not null and v_amount >= s.total_amount then 'full' else 'deposit' end,
        case when r.seen - 'email' = '{}'::jsonb then 'wise-email' else 'wise' end, 'wise', v_amount, s.currency) returning * into y;
    end if;
    v_before := v_before || jsonb_build_object('payment', jsonb_build_object('amount', y.amount, 'currency', y.currency, 'method', y.method, 'paid_on', y.paid_on));
  end if;

  update public.stay_payments set wise_seen = v_seen, wise_seen_at = coalesce(wise_seen_at, now()), paid_on = coalesce(paid_on, v_on), method = coalesce(method, 'wise'),
      amount = case when v_did = 'tied' then amount else v_amount end, currency = case when v_did = 'tied' then currency else s.currency end,
      checked_at = case when p_check then coalesce(checked_at, now()) else checked_at end, checked_by = case when p_check and checked_at is null then p_by else checked_by end
   where id = y.id returning * into y;
  v_new := s;
  if p_check and v_did <> 'tied' then
    if s.stage in ('confirmed', 'deposit_paid', 'fully_paid') then
      update public.stays set stage = private.wise_stage(s.id), hold_until = null where id = s.id returning * into v_new;
    end if;
    insert into public.stay_events (stay_id, by, kind, data) values (s.id, p_by, 'checked', jsonb_build_object('payment', y.id, 'amount', y.amount, 'wise', r.id));
    if v_new.stage in ('deposit_paid', 'fully_paid', 'arriving', 'on_site') then perform private.stays_make_members(s.id); end if;
  end if;
  update public.stay_incoming_payments set stay_id = s.id, payment_id = y.id, how = coalesce(how, p_how), matched_by = coalesce(matched_by, p_by), matched_at = coalesce(matched_at, now()), set_aside_at = null, set_aside_by = null,
      before = v_before || jsonb_build_object('did', v_did, 'counted', p_check and v_did <> 'tied', 'after', v_new.stage) where id = r.id;
  v_words := private.wise_words(r.sender);
  if p_remember and p_by is not null and length(v_words) > 1 then
    delete from public.wise_senders where sender = v_words and stay_id is null;
    insert into public.wise_senders (sender, stay_id, created_by) values (v_words, s.id, p_by) on conflict do nothing;
  end if;
  return jsonb_build_object('did', v_did, 'payment', y.id, 'stage', v_new.stage, 'was', s.stage);
end $$;

-- p_by: the admin; empty when the portal corrects itself. p_returned: Wise sent the money back
create or replace function public.wise_undo(p_id uuid, p_by uuid default null, p_returned boolean default false) returns jsonb language plpgsql security definer set search_path = '' as $$
declare r public.stay_incoming_payments; s public.stays; b jsonb; v_stage text;
begin
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('wise'));
  select * into r from public.stay_incoming_payments where id = p_id for update;
  if r.id is null then raise exception 'No such payment.' using errcode = 'P0001'; end if;
  if r.stay_id is null then
    update public.stay_incoming_payments set returned_at = case when p_returned then coalesce(returned_at, now()) end, set_aside_at = null, set_aside_by = null, by_hand = by_hand or p_by is not null where id = r.id;
    if p_by is not null then delete from public.wise_senders where sender = private.wise_words(r.sender) and stay_id is null; end if;
    return jsonb_build_object('stay', null);
  end if;
  select * into s from public.stays where id = r.stay_id for update;
  b := coalesce(r.before, '{}'::jsonb);
  if b->>'did' is null then raise exception 'This one was matched before Undo was here. Change it on the stay.' using errcode = 'P0001'; end if;
  if b->>'did' = 'made' then delete from public.stay_payments where id = r.payment_id;
  elsif b->>'did' = 'tied' then update public.stay_payments set wise_seen = null, wise_seen_at = null, method = b->'payment'->>'method', paid_on = (b->'payment'->>'paid_on')::date where id = r.payment_id;
  else update public.stay_payments set wise_seen = null, wise_seen_at = null, checked_at = null, checked_by = null, amount = (b->'payment'->>'amount')::numeric, currency = coalesce(b->'payment'->>'currency', currency), method = b->'payment'->>'method', paid_on = (b->'payment'->>'paid_on')::date where id = r.payment_id;
  end if;
  if (b->>'counted')::boolean and s.stage in ('deposit_paid', 'fully_paid') then
    v_stage := coalesce(private.wise_stage(s.id), case when b->>'stage' in ('deposit_paid', 'fully_paid') then 'confirmed' else b->>'stage' end, 'confirmed');
    -- Not released the moment it goes back to unpaid
    update public.stays set stage = v_stage, hold_until = case when v_stage = 'confirmed' and b->>'hold_until' is not null then greatest((b->>'hold_until')::timestamptz, now() + interval '2 days') end where id = s.id;
  end if;
  update public.stay_incoming_payments set stay_id = null, payment_id = null, how = null, matched_by = null, matched_at = null, before = null, by_hand = by_hand or p_by is not null, returned_at = case when p_returned then coalesce(returned_at, now()) end where id = r.id;
  if p_by is not null then delete from public.wise_senders where sender = private.wise_words(r.sender) and stay_id = s.id; end if;
  insert into public.stay_events (stay_id, by, kind, body, data) values (s.id, p_by, case when p_returned then 'warning' else 'changed' end,
    case when p_returned then 'Wise sent the payment of ' || r.currency || ' ' || r.amount || ' back: it no longer counts' else 'The payment of ' || r.currency || ' ' || r.amount || ' was taken off this stay' end, jsonb_build_object('wise', r.id));
  return jsonb_build_object('stay', s.id, 'stage', coalesce(v_stage, s.stage));
end $$;

-- Not a guest's money. p_remember: nor is the next from the same sender
create or replace function public.wise_aside(p_id uuid, p_by uuid, p_remember boolean default false) returns void language plpgsql security definer set search_path = '' as $$
declare r public.stay_incoming_payments;
begin
  update public.stay_incoming_payments set set_aside_at = now(), set_aside_by = p_by where id = p_id and stay_id is null returning * into r;
  if r.id is null then raise exception 'It is matched already.' using errcode = 'P0001'; end if;
  if p_remember and p_by is not null and length(private.wise_words(r.sender)) > 1 then
    insert into public.wise_senders (sender, stay_id, created_by) values (private.wise_words(r.sender), null, p_by) on conflict do nothing;
  end if;
end $$;

-- The stays money can be for, with what the matching looks at. p_sender: the words of a name, to say who it was before
create or replace function private.wise_stays() returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'ref', s.ref, 'stage', s.stage, 'currency', s.currency, 'total', s.total_amount, 'deposit', s.deposit_amount, 'check_in', s.check_in, 'check_out', s.check_out,
      -- More than one currency: what is left can't be worked out
      'owed', case when s.total_amount is not null and not s.booked_before and s.price_unsure is null and not exists (select 1 from public.stay_payments x where x.stay_id = s.id and x.checked_at is not null and x.currency <> s.currency)
        and not exists (select 1 from public.stay_charges h where h.stay_id = s.id and h.currency <> s.currency) then o.owed end,
      'paid', o.paid, 'people', p.people,
      'payments', (select coalesce(jsonb_agg(jsonb_build_object('amount', x.amount, 'currency', x.currency, 'method', x.method, 'checked', x.checked_at is not null, 'claimed', x.claimed_at is not null, 'seen', x.wise_seen is not null,
                     'on', coalesce(x.paid_on, (coalesce(x.claimed_at, x.checked_at, x.created_at) at time zone 'UTC')::date))), '[]') from public.stay_payments x where x.stay_id = s.id),
      'senders', (select coalesce(jsonb_agg(distinct w.sender), '[]') from public.wise_senders w where w.stay_id = s.id
                     or w.stay_id in (select b.stay_id from public.stay_people a join public.stay_people b on b.profile_id = a.profile_id where a.stay_id = s.id and a.is_booker and b.is_booker))) order by s.check_in nulls last, s.ref), '[]')
    from public.stays s cross join lateral private.stay_owed(s.id) o
    cross join lateral (select coalesce(jsonb_agg(jsonb_build_object('first_name', b.first_name, 'last_name', b.last_name) order by b.is_booker desc, b.sort_order), '[]') as people from public.stay_people b where b.stay_id = s.id and not b.is_child) p
   where s.stage in ('talking', 'confirmed', 'deposit_paid', 'fully_paid', 'arriving', 'on_site') or s.stage in ('left', 'not_coming') and coalesce(s.check_out, s.created_at::date) > current_date - 60
$$;
create or replace function public.wise_match_data() returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('stays', private.wise_stays(), 'not_guests', (select coalesce(jsonb_agg(sender), '[]') from public.wise_senders where stay_id is null))
$$;

create or replace function public.wise_board() returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_waiting jsonb; v_lately jsonb;
begin
  perform private.money_admin();
  select coalesce(jsonb_agg(jsonb_build_object('id', i.id, 'at', coalesce(i.received_at, i.created_at), 'amount', i.amount, 'currency', i.currency, 'sender', i.sender, 'reference', i.reference) order by coalesce(i.received_at, i.created_at) desc), '[]')
    into v_waiting from (select * from public.stay_incoming_payments x where x.stay_id is null and x.set_aside_at is null and x.returned_at is null order by coalesce(x.received_at, x.created_at) desc limit 100) i;
  select coalesce(jsonb_agg(l.j order by l.at desc), '[]') into v_lately from (
    select coalesce(i.matched_at, i.set_aside_at, i.returned_at, i.created_at) as at, jsonb_build_object('id', i.id, 'at', coalesce(i.received_at, i.created_at), 'amount', i.amount, 'currency', i.currency, 'sender', i.sender, 'how', i.how,
        'state', case when i.returned_at is not null then 'returned' when i.stay_id is null then 'aside' when y.checked_at is null then 'to_check' else 'paid' end, 'undo', i.returned_at is null and (i.stay_id is null or i.before->>'did' is not null),
        'stay', i.stay_id, 'who', coalesce(nullif(btrim(concat_ws(' ', p.first_name, p.last_name)), ''), s.ref), 'counts', y.amount, 'counts_currency', y.currency, 'tied', i.before->>'did' = 'tied',
        'left', case when s.total_amount is not null and s.price_unsure is null and y.currency = s.currency then (select o.owed from private.stay_owed(s.id) o) end) as j
      from public.stay_incoming_payments i left join public.stays s on s.id = i.stay_id left join public.stay_payments y on y.id = i.payment_id
      left join lateral (select b.* from public.stay_people b where b.stay_id = s.id order by b.is_booker desc, b.sort_order limit 1) p on true
     where (i.stay_id is not null or i.set_aside_at is not null or i.returned_at is not null) and coalesce(i.matched_at, i.set_aside_at, i.returned_at, i.created_at) > now() - interval '30 days'
     order by 1 desc limit 30) l;
  return jsonb_build_object('waiting', v_waiting, 'lately', v_lately, 'stays', case when v_waiting = '[]' then '[]'::jsonb else private.wise_stays() end,
    'reading', (select jsonb_build_object('way', w.way, 'ok_at', w.ok_at, 'heard_at', w.heard_at, 'problem', w.problem) from public.wise_reading w where w.id));
end $$;

revoke all on function private.wise_number(text), private.wise_same_name(text, text), private.wise_words(text), private.wise_stage(uuid), private.wise_stays() from public, anon, authenticated;
revoke all on function public.wise_keep(jsonb), public.wise_settle(uuid, uuid, text, boolean, uuid, numeric, boolean), public.wise_undo(uuid, uuid, boolean), public.wise_aside(uuid, uuid, boolean), public.wise_match_data(), public.wise_board() from public, anon, authenticated;
grant execute on function public.wise_keep(jsonb), public.wise_settle(uuid, uuid, text, boolean, uuid, numeric, boolean), public.wise_undo(uuid, uuid, boolean), public.wise_aside(uuid, uuid, boolean), public.wise_match_data() to service_role;
grant execute on function public.wise_board() to authenticated;

-- The central tools read the payments, not how they are kept
do $$ begin
  if to_regclass('private.hub_tables') is not null then
    update private.hub_tables set hide = '{message_id,seen,before,by_hand}' where name = 'stay_incoming_payments';
  end if;
end $$;
commit;
