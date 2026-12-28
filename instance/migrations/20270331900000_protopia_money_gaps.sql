-- Roux, 28 Dec 2026: "make sure that we're not making any pricing assumptions that goes against what's been agreed ... the
-- most important data gaps is the money aspects". The WhatsApp questions now ask about money first:
--   stay_price        a booked stay with no agreed total
--   stay_price_check  a total nobody agreed (stays.price_unsure = 'worked_out'), or one set for another number of nights ('dates')
--   stay_paid         money a guest says they paid, a deposit or price with no payment recorded, or the rest before they leave
-- Nothing here ever works a price out. An answer is saved only when it holds one clear amount (or a clear yes, no or
-- "nothing"); anything else waits as "Answer to read". What was saved can be undone. Admins only, as for payments.
-- Functions that others also change are edited where they stand (the live copies have no comments). Needs 20270318900000.
-- Safe to run again.
begin;

-- ── A total nobody agreed ────────────────────────────────────────────────────
alter table public.stays
  add column if not exists price_unsure text check (price_unsure in ('worked_out', 'dates')),
  -- The nights the total was set for
  add column if not exists price_nights smallint;
comment on column public.stays.price_unsure is 'The total needs a yes: worked_out (nobody agreed it) or dates (set for another number of nights). Cleared when the total is set or confirmed';

create or replace function private.stays_price_unsure()
 returns trigger language plpgsql set search_path to ''
as $$
declare was int := old.check_out - old.check_in; is_now int := new.check_out - new.check_in;
begin
  -- Set together with the change: whoever sets it knows
  if new.price_unsure is distinct from old.price_unsure then return new; end if;
  if new.total_amount is distinct from old.total_amount or new.decided_at is distinct from old.decided_at then
    new.price_unsure := null;
    new.price_nights := case when new.total_amount is not null then is_now end;
  elsif was <> is_now and new.total_amount > 0 and not new.ongoing and new.stage in ('confirmed', 'deposit_paid', 'fully_paid', 'arriving', 'on_site') then
    new.price_nights := coalesce(old.price_nights, was);
    new.price_unsure := case when new.price_unsure = 'worked_out' then 'worked_out' when new.price_nights <> is_now then 'dates' end;
  end if;
  return new;
end $$;
revoke all on function private.stays_price_unsure() from public, anon, authenticated;
drop trigger if exists stays_price_unsure on public.stays;
create trigger stays_price_unsure before update on public.stays for each row execute function private.stays_price_unsure();

-- ── The gaps ─────────────────────────────────────────────────────────────────
alter table public.data_gaps drop constraint if exists data_gaps_kind_check;
alter table public.data_gaps add constraint data_gaps_kind_check check (kind in ('email', 'phone', 'leaving', 'diet', 'event_lead', 'event_people', 'event_price', 'project_lead', 'step_lead', 'other',
  'stay_price', 'stay_price_check', 'stay_paid'));
alter table public.data_gaps
  add column if not exists stay_id uuid references public.stays(id) on delete cascade,
  -- What a plain "yes" to the question on WhatsApp means
  add column if not exists asked_amount numeric(10,2);
create index if not exists data_gaps_stay on public.data_gaps (stay_id);

-- What was paid, what is left and what the question is about
create or replace function private.stay_owed(p_stay uuid)
 returns table (paid numeric, owed numeric, claim_id uuid, claim numeric, expected numeric)
 language sql stable security definer set search_path to ''
as $$
  select x.paid, x.owed, c.id, c.amount,
         coalesce(c.amount, case when x.paid = 0 and x.stage = 'confirmed' and x.deposit_amount > 0 then x.deposit_amount else x.owed end)
    from (select s.stage, s.deposit_amount, p.paid,
                 greatest(s.total_amount + coalesce((select sum(h.amount) from public.stay_charges h where h.stay_id = s.id and h.currency = s.currency), 0) - p.paid, 0) as owed
            from public.stays s, lateral (select coalesce(sum(y.amount), 0) as paid from public.stay_payments y where y.stay_id = s.id and y.checked_at is not null) p
           where s.id = p_stay) x
    left join lateral (select y.id, y.amount from public.stay_payments y where y.stay_id = p_stay and y.checked_at is null and y.amount > 0 order by y.created_at desc limit 1) c on true
$$;
revoke all on function private.stay_owed(uuid) from public, anon, authenticated;

create or replace function private.stay_money_gaps()
 returns table (key text, kind text, about text, profile_id uuid, person_id uuid, year_item_id uuid, initiative_id uuid, step_id uuid, priority smallint)
 language sql stable security definer set search_path to ''
as $$
  with s as (
    select st.*, d.today, o.*,
           left(coalesce(nullif(btrim(concat_ws(' ', p.first_name, p.last_name)), ''), st.ref), 160) as who,
           (select max(y.checked_at) from public.stay_payments y where y.stay_id = st.id) as last_paid
      from public.stays st
      cross join (select private.community_today() as today) d
      cross join lateral private.stay_owed(st.id) o
      left join lateral (select b.* from public.stay_people b where b.stay_id = st.id order by b.is_booker desc, b.sort_order limit 1) p on true
     where (st.stage in ('confirmed', 'deposit_paid', 'fully_paid', 'arriving', 'on_site') and coalesce(st.check_out, d.today) >= d.today
            or st.stage = 'left' and st.check_out >= d.today - 14
            or st.dates_pending_since is not null and st.stage <> 'not_coming')
       and not exists (select 1 from public.presence t where t.profile_id = p.profile_id and t.presence = 'test')
       -- The core team and staff don't pay to be here
       and not exists (select 1 from public.stay_staff f join public.stays x on x.id = f.stay_id left join public.stay_people xp on xp.stay_id = x.id
                        where f.guest_type in ('team', 'staff') and (x.id = st.id or xp.profile_id = p.profile_id) and x.stage <> 'not_coming')
       and coalesce((select h.stay_type from public.schedule_people h where h.profile_id = p.profile_id), '') not in ('team', 'staff')
  ), g as (
    select 'stay_price:' || s.id as key, 'stay_price' as kind, s.who, s.stage, s.check_in, s.today from s
     where s.total_amount is null and not s.ongoing and s.stage <> 'left' and s.dates_pending_since is null and s.check_in is not null
    union all
    select 'stay_price_check:' || s.id, 'stay_price_check', s.who, s.stage, s.check_in, s.today from s
     where s.price_unsure is not null and s.total_amount is not null and s.dates_pending_since is null and s.stage <> 'left'
    union all
    -- Nothing recorded yet. A deposit is asked about in the days before the room would be released
    select 'stay_paid:' || s.id, 'stay_paid', s.who, s.stage, s.check_in, s.today from s
     where s.paid = 0 and (s.claim is not null or s.dates_pending_since is not null
        or s.owed > 0 and s.price_unsure is null and (s.stage <> 'confirmed' or s.check_in <= s.today + 7 or s.hold_until < now() + interval '3 days'))
    union all
    -- The rest, just before they leave and after
    select 'stay_paid:' || s.id || ':rest', 'stay_paid', s.who, s.stage, s.check_in, s.today from s
     where s.paid > 0 and s.dates_pending_since is null and s.price_unsure is null and s.last_paid < now() - interval '20 hours'
       and (s.claim is not null or s.owed > 0 and (s.stage = 'left' or s.stage = 'on_site' and s.check_out <= s.today + 3))
  )
  select g.key, g.kind, g.who, null::uuid, null::uuid, null::uuid, null::uuid, null::uuid,
         (case when g.stage in ('on_site', 'arriving', 'left') then 1 else 2 end)::smallint from g
$$;
revoke all on function private.stay_money_gaps() from public, anon, authenticated;

-- What goes first: money that should have arrived, totals to confirm, then missing prices; the nearest date first
create or replace function private.stay_money_order(p_stay uuid, p_kind text)
 returns integer language sql stable security definer set search_path to ''
as $$
  select case p_kind when 'stay_paid' then 0 when 'stay_price_check' then 2000 else 4000 end
       + least(greatest(coalesce(least(case when s.stage in ('on_site', 'left') then s.check_out else s.check_in end, case when s.stage = 'confirmed' and s.hold_until > now() then s.hold_until::date end,
                                       case when o.claim is not null then private.community_today() + 8 end), private.community_today() + 365) - private.community_today(), 0), 1500)
    from public.stays s, lateral private.stay_owed(s.id) o where s.id = p_stay
$$;
revoke all on function private.stay_money_order(uuid, text) from public, anon, authenticated;

create or replace function private.data_gaps_stay()
 returns trigger language plpgsql security definer set search_path to ''
as $$
begin
  if new.kind like 'stay%' then
    new.stay_id := coalesce(new.stay_id, split_part(new.key, ':', 2)::uuid);
    if tg_op = 'UPDATE' and new.status = 'asked' and old.status is distinct from 'asked' then new.asked_amount := (select o.expected from private.stay_owed(new.stay_id) o);
    elsif new.status = 'open' then new.asked_amount := null; end if;
  end if;
  return new;
end $$;
revoke all on function private.data_gaps_stay() from public, anon, authenticated;
drop trigger if exists data_gaps_stay on public.data_gaps;
create trigger data_gaps_stay before insert or update on public.data_gaps for each row execute function private.data_gaps_stay();

-- ── The question ─────────────────────────────────────────────────────────────
create or replace function private.stay_money_say(p numeric, p_currency text)
 returns text language sql immutable set search_path to ''
as $$ select case when p_currency = 'USD' then '$' else p_currency || ' ' end || to_char(p, case when p = trunc(p) then 'FM999,999,990' else 'FM999,999,990.00' end) $$;
create or replace function private.stay_money_day(d date, p_es boolean)
 returns text language sql immutable set search_path to ''
as $$
  select extract(day from d)::int || ' ' || (case when p_es then array['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic']
    else array['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'] end)[extract(month from d)::int]
$$;
revoke all on function private.stay_money_say(numeric, text), private.stay_money_day(date, boolean) from public, anon, authenticated;

create or replace function private.stay_money_question(g public.data_gaps, es boolean)
 returns text language plpgsql stable security definer set search_path to ''
as $$
declare s public.stays; o record; v_when text; v_room text; v_nights int; total text; x text; rest boolean;
begin
  select * into s from public.stays where id = g.stay_id;
  if s.id is null then return g.about; end if;
  select * into o from private.stay_owed(s.id);
  v_nights := s.check_out - s.check_in;
  v_when := private.stay_money_day(s.check_in, es) || case when es then ' al ' else ' to ' end || private.stay_money_day(s.check_out, es);
  v_room := (select b.name from public.booking_items b where b.id = s.item_id);
  total := private.stay_money_say(s.total_amount, s.currency);
  if g.kind = 'stay_price' then
    x := coalesce(v_when || ', ', '') || v_nights || case when es then ' noches' else ' nights' end || coalesce(', ' || v_room, '');
    return case when es then '¿qué precio total se acordó con ' || g.about || ' (' || x || ')? Una cifra por toda la estadía, o "nada" si no paga.'
                else 'what total price was agreed with ' || g.about || ' (' || x || ')? One amount for the whole stay, or "nothing" if they don''t pay.' end;
  elsif g.kind = 'stay_price_check' and s.price_unsure = 'worked_out' then
    return case when es then 'el total de ' || g.about || ' (' || v_when || ') dice ' || total || ', pero lo calculó Claude y nadie lo acordó. ¿Qué total se acordó? Di "sí" si es ese.'
                else g.about || '''s total (' || v_when || ') says ' || total || ', but Claude worked that out and nobody agreed it. What total was agreed? Say "yes" if it''s that.' end;
  elsif g.kind = 'stay_price_check' then
    return case when es then 'el total de ' || g.about || ' es ' || total || ', puesto para ' || s.price_nights || ' noches. Ahora son ' || v_nights || ' (' || v_when || '). ¿Sigue bien? Di "sí" o envía el total correcto.'
                else g.about || '''s total is ' || total || ', set for ' || s.price_nights || ' nights. It''s now ' || v_nights || ' (' || v_when || '). Is it still right? Say "yes" or send the right total.' end;
  end if;
  rest := o.paid > 0;
  if o.claim is not null then
    return case when es then g.about || ' dice que pagó ' || private.stay_money_say(o.claim, s.currency) || coalesce(' (' || v_when || ')', '') || '. ¿Llegó? Di sí, no o cuánto.'
                else g.about || ' says they paid ' || private.stay_money_say(o.claim, s.currency) || coalesce(' (' || v_when || ')', '') || '. Has it arrived? Say yes, no or how much.' end;
  elsif s.total_amount is null then
    return case when es then '¿cuánto depósito nos quedamos de ' || g.about || '? No hay ninguna cifra registrada.' else 'how much deposit did we keep for ' || g.about || '? No amount is recorded.' end;
  elsif not rest and o.expected < o.owed then
    return case when es then '¿pagó ' || g.about || ' el depósito de ' || private.stay_money_say(o.expected, s.currency) || ' (' || v_when || ', total ' || total || ')? No hay ningún pago registrado'
                                || coalesce(' y el cuarto se libera el ' || private.stay_money_day(s.hold_until::date, true), '') || '. Di sí, no o cuánto.'
                else 'has ' || g.about || ' paid the ' || private.stay_money_say(o.expected, s.currency) || ' deposit (' || v_when || ', total ' || total || ')? No payment is recorded'
                                || coalesce(', and the room is released on ' || private.stay_money_day(s.hold_until::date, false), '') || '. Say yes, no or how much.' end;
  end if;
  return case when es then '¿pagó ' || g.about || case when rest then ' los ' || private.stay_money_say(o.owed, s.currency) || ' que faltan de ' || total else ' los ' || private.stay_money_say(o.owed, s.currency) end
                || ' (' || v_when || ')?' || case when rest then '' else ' No hay ningún pago registrado.' end || ' Di sí, no o cuánto.'
              else 'has ' || g.about || ' paid the ' || case when rest then 'last ' || private.stay_money_say(o.owed, s.currency) || ' of ' || total else private.stay_money_say(o.owed, s.currency) end
                || ' (' || v_when || ')?' || case when rest then '' else ' No payment is recorded.' end || ' Say yes, no or how much.' end;
end $$;
revoke all on function private.stay_money_question(public.data_gaps, boolean) from public, anon, authenticated;

-- ── Reading an answer ────────────────────────────────────────────────────────
-- One amount in dollars for the whole thing, or null: two amounts, a price per night or another currency are for a person
create or replace function private.gap_read_money(p text)
 returns numeric language plpgsql immutable set search_path to ''
as $$
declare
  t text := lower(coalesce(p, ''));
  num constant text := '([0-9]{1,3}(?:[,.][0-9]{3})+(?:\.[0-9]{1,2})?|[0-9]+(?:[,.][0-9]{1,2})?)';
  mon constant text := '(?:jan|ene|feb|mar|apr|abr|may|jun|jul|aug|ago|sep|oct|nov|dec|dic)[a-zé]*';
  span constant text := '(?:night|day|week|month|noche|d[ií]a|semana|mes)(?:s|es)?';
  v text[]; n text;
begin
  if t ~ '(₡|€|£|\m(crc|col[oó]n|colones|eur|euros?|gbp|pounds?|libras?)\M)' then return null; end if;
  t := regexp_replace(t, '\m(for|por) (a|an|one|the|un|una|el|la) ' || span || '\M', ' ', 'g');
  if t ~ ('(\m(per|a|an|each|every|por|al|a la|cada)\s+|/\s*)(' || span || '|person|persona|head|pp)\M') or t ~ '\m(nightly|daily|weekly|monthly)\M' then return null; end if;
  -- Dates, lengths, hours, rooms and references aren't amounts
  t := regexp_replace(t, '\m20[0-9]{2}-[0-9]{2}-[0-9]{2}\M|\mproto-[0-9]+|\m(room|cuarto|habitaci[oó]n) [0-9]+\M', ' ', 'g');
  t := regexp_replace(t, '\m([0-9]{1,2}) ?(to|-|–|al|a) ?(?=[0-9]{1,2} ' || mon || '\M)', ' ', 'g');
  t := regexp_replace(t, '\m[0-9]{1,2}(st|nd|rd|th)\M|\m[0-9]{1,2} (de |of )?' || mon || '\M(,? 20[0-9]{2}\M)?|\m' || mon || ' (the )?[0-9]{1,2}\M(,? 20[0-9]{2}\M)?', ' ', 'g');
  t := regexp_replace(t, '\m[0-9]+\s*-?\s*(' || span || '|hours?|hrs?|h|horas?|people|guests|personas|%|percent)(\M|$|\s)', ' ', 'g');
  if t ~ '%' then return null; end if;
  if t ~ '[0-9]\s*k\M' or t ~ '\m(not|isn.?t|no es)\M[^0-9]{0,12}[0-9]' then return null; end if;
  select array_agg(distinct m[1]) into v from regexp_matches(t, '(?<![0-9.,])' || num || '(?![0-9])', 'g') m;
  if v is null or cardinality(v) <> 1 then return null; end if;
  n := v[1];
  if n ~ '^[0-9]{1,3}([,.][0-9]{3})+(\.[0-9]{1,2})?$' then
    n := case when n ~ '\.[0-9]{1,2}$' then replace(regexp_replace(n, '\.([0-9]{1,2})$', '_\1'), ',', '') else regexp_replace(n, '[,.]', '', 'g') end;
    n := replace(replace(n, '.', ''), '_', '.');
  else n := replace(n, ',', '.'); end if;
  return case when n::numeric <= 50000 then n::numeric end;
end $$;
revoke all on function private.gap_read_money(text) from public, anon, authenticated;

-- Saves a clear answer: {"old", "new"}. {"wait": …}: not paid yet, ask again then. Null: not clear
create or replace function private.stay_money_fill(g public.data_gaps, t text, p_by uuid)
 returns jsonb language plpgsql security definer set search_path to ''
as $$
declare
  s public.stays; n public.stays; o record;
  x text := lower(btrim(coalesce(t, '')));
  v numeric := private.gap_read_money(t);
  v_free boolean; v_no boolean; v_yes boolean; v_today date := private.community_today(); v_me text; v_sub text; v_pay uuid; v_method text; v_was jsonb; v_expected numeric; v_who text;
begin
  if not exists (select 1 from public.user_profiles where id = p_by and role = 'admin') then raise exception 'Only an admin can save prices and payments.' using errcode = '42501'; end if;
  select * into s from public.stays where id = g.stay_id for update;
  if s.id is null then return null; end if;
  v_who := coalesce((select nullif(btrim(first_name), '') from public.user_profiles where id = p_by), 'The team');
  v_was := jsonb_build_object('total', s.total_amount, 'deposit', s.deposit_amount, 'unsure', s.price_unsure, 'nights', s.price_nights, 'hold_until', s.hold_until, 'stage', s.stage);
  v_no := x ~ '^\W*(no|nope|not|none|nothing|nada|todav[ií]a no|a[uú]n no)\M' or x ~ '\m(not|hasn.?t|haven.?t|didn.?t|never|no ha|no han)\M';
  v_yes := not v_no and x !~ '\m(but|except|pero|maybe|think|probably|quiz[aá]s?|creo)\M'
    and (x ~ '^\W*(yes|yeah|yep|yup|correct|right|ok|okay|agreed|exactly|s[ií]|correcto|exacto|as[ií] es)(\M|$)' or x ~ '\m(is|it.?s|that.?s|still|est[aá]|sigue) (still |all )?(right|correct|agreed|the same|fine|ok|good|bien|igual)\M');

  if g.kind in ('stay_price', 'stay_price_check') then
    v_free := x ~ '\m(nothing|free|gratis|nada|zero|no charge|no paga|no pagan|(doesn.?t|does not|don.?t|do not|isn.?t|not|won.?t) (have to |need to )?pay(ing)?)\M' or v = 0;
    if v_free and coalesce(v, 0) = 0 then v := 0; elsif v_free then return null; end if;
    if v is null and g.kind = 'stay_price_check' and v_yes and x !~ '[0-9]' then v := s.total_amount; end if;
    if v is null then return null; end if;
    update public.stays set total_amount = v, deposit_amount = least(deposit_amount, v), hold_until = case when v = 0 then null else hold_until end,
           price_nights = check_out - check_in where id = s.id;
    -- Confirmed as it was: the trigger sees no new total
    update public.stays set price_unsure = null where id = s.id and price_unsure is not null returning * into n;
    insert into public.stay_events (stay_id, by, kind, body, data) values (s.id, p_by, 'deal',
      'Agreed total: ' || private.stay_money_say(v, s.currency) || ', as ' || v_who || ' said (data gaps)', jsonb_build_object('total', v, 'was', s.total_amount, 'gap', g.id));
    return jsonb_build_object('old', v_was, 'new', jsonb_build_object('total', v));
  end if;

  select * into o from private.stay_owed(s.id);
  v_expected := coalesce(g.asked_amount, o.expected);
  if x ~ '\m(half|part|partly|some|mitad|parte|owes?|owing|still|remaining|left|missing|falta|faltan|debe|deben|and|y)\M' and v is not null and x !~ '^\W*(yes|no|s[ií])?\W*(he|she|they)?\W*(only |paid )*\$?[0-9.,]+\W*(paid|only)?\W*$' then return null; end if;
  if v is null then
    if v_no then
      -- Before they arrive: on arrival. While they're here: the day before they leave
      return jsonb_build_object('wait', greatest(now() + interval '20 hours', ((case when s.stage = 'on_site' then s.check_out - 1 when s.hold_until is not null then least(s.check_in, s.hold_until::date - 1) else coalesce(s.check_in, v_today) end) + time '15:30') at time zone 'UTC'));
    elsif x ~ '\m(half|part|partly|some|mitad|parte|maybe|think|probably|but|pero|except)\M' or x ~ '[0-9]' then return null;
    elsif x ~ '\m(all|full|fully|everything|whole|total|todo|completo|completa)\M' then v := o.owed;
    elsif v_yes or x ~ '\m(paid|arrived|received|got it|pag[oó]|lleg[oó]|recibido)\M' then v := v_expected; end if;
  end if;
  -- More than they still owe is more likely a misreading
  if v is null or v <= 0 or v > greatest(o.owed, o.claim) + 5 then return null; end if;
  v_method := case when x ~ '\mwise\M' then 'wise' when x ~ '\m(cash|efectivo)\M' then 'cash' when x ~ '\m(card|tarjeta)\M' then 'card' when x ~ '\m(bank|transfer|banco|transferencia|sinpe)\M' then 'bank' end;

  v_pay := o.claim_id;
  if v_pay is null then
    insert into public.stay_payments (stay_id, kind, source, method, amount, currency)
    values (s.id, case when o.paid > 0 then 'balance' when v >= o.owed then 'full' else 'deposit' end, 'manual', v_method, v, s.currency) returning id into v_pay;
  elsif v_method is not null then update public.stay_payments set method = v_method where id = v_pay; end if;
  -- As the person who answered: only an admin's word counts
  v_sub := current_setting('request.jwt.claim.sub', true);
  perform set_config('request.jwt.claim.sub', p_by::text, true);
  n := public.stay_payment_check(v_pay, v);
  perform set_config('request.jwt.claim.sub', coalesce(v_sub, ''), true);
  insert into public.stay_events (stay_id, by, kind, body) values (s.id, p_by, 'note', private.stay_money_say(v, s.currency) || ' received, as ' || v_who || ' said (data gaps)');
  return jsonb_build_object('old', v_was || jsonb_build_object('claim', o.claim), 'new', jsonb_build_object('payment', v_pay, 'amount', v, 'stage', n.stage, 'made', o.claim_id is null));
end $$;
revoke all on function private.stay_money_fill(public.data_gaps, text, uuid) from public, anon, authenticated;

create or replace function private.stay_money_undo(g public.data_gaps, p_by uuid)
 returns void language plpgsql security definer set search_path to ''
as $$
declare o jsonb := g.saved->'old'; n jsonb := g.saved->'new'; v_done boolean;
begin
  if not exists (select 1 from public.user_profiles where id = p_by and role = 'admin') then raise exception 'Only an admin can change prices and payments.' using errcode = '42501'; end if;
  if n ? 'total' then
    update public.stays set total_amount = (o->>'total')::numeric, deposit_amount = (o->>'deposit')::numeric, price_unsure = o->>'unsure', price_nights = (o->>'nights')::smallint,
           hold_until = case when o->>'hold_until' is not null then greatest((o->>'hold_until')::timestamptz, now() + interval '2 days') end
     where id = g.stay_id and total_amount = (n->>'total')::numeric;
    v_done := found;
  else
    if (n->>'made')::boolean then delete from public.stay_payments where id = (n->>'payment')::uuid and amount = (n->>'amount')::numeric;
    else update public.stay_payments set checked_at = null, checked_by = null, amount = (o->>'claim')::numeric where id = (n->>'payment')::uuid and amount = (n->>'amount')::numeric; end if;
    v_done := found;
    -- Not released the moment it goes back to unpaid
    if v_done then update public.stays set stage = o->>'stage', hold_until = case when o->>'hold_until' is not null then greatest((o->>'hold_until')::timestamptz, now() + interval '2 days') end
      where id = g.stay_id and stage = n->>'stage'; end if;
  end if;
  if v_done then insert into public.stay_events (stay_id, by, kind, body) values (g.stay_id, p_by, 'note', 'Taken back: ' || coalesce('the total ' || (n->>'total'), 'the payment of ' || (n->>'amount')) || ' from data gaps'); end if;
end $$;
revoke all on function private.stay_money_undo(public.data_gaps, uuid) from public, anon, authenticated;

-- "Ana's total: $900", for the reply
create or replace function private.stay_money_label(g public.data_gaps)
 returns text language sql stable security definer set search_path to ''
as $$
  select case when g.saved->'new' ? 'total' then case when (g.saved->'new'->>'total')::numeric = 0 then g.about || ' pays nothing' else g.about || '''s total: ' || private.stay_money_say((g.saved->'new'->>'total')::numeric, s.currency) end
              when g.saved->'new' ? 'amount' then private.stay_money_say((g.saved->'new'->>'amount')::numeric, s.currency) || ' received from ' || g.about
              when g.kind = 'stay_paid' then case when g.status = 'open' then g.about || ' hasn''t paid yet' else g.about || '''s payment' end
              else g.about || '''s price' end
    from public.stays s where s.id = g.stay_id
$$;
revoke all on function private.stay_money_label(public.data_gaps) from public, anon, authenticated;

-- ── Into what is there ───────────────────────────────────────────────────────
create or replace function pg_temp.edit(p_fn text, p_done text, variadic p text[]) returns void language plpgsql as $$
declare f text := pg_get_functiondef(p_fn::regprocedure); i int;
begin
  if position(p_done in f) > 0 then return; end if;
  for i in 1 .. array_length(p, 1) by 2 loop
    if position(p[i] in f) = 0 then raise exception '% differs: %', p_fn, p[i]; end if;
    f := replace(f, p[i], p[i + 1]);
  end loop;
  execute f;
end $$;

select pg_temp.edit('private.data_gaps_now()', 'stay_money_gaps',
  'where b.lead_id is null and i.lead_user_id is null', 'where b.lead_id is null and i.lead_user_id is null
  union all select * from private.stay_money_gaps()');
select pg_temp.edit('private.data_gap_text(public.data_gaps,uuid,text)', 'stay_money_question',
  'else coalesce(g.question_es, g.question) end', 'else case when g.stay_id is not null then private.stay_money_question(g, true) else coalesce(g.question_es, g.question) end end',
  'else g.question end', 'else case when g.stay_id is not null then private.stay_money_question(g, false) else g.question end end',
  'case when p_lang = ''es'' then ''Responde solo', 'case when g.stay_id is not null then '''' when p_lang = ''es'' then ''Responde solo');
select pg_temp.edit('private.data_gap_fill(uuid,text,text,uuid,text)', 'stay_money_fill',
  'if g.kind in (''email'', ''phone'') and private.gap_read_email(',
  'if g.stay_id is not null then
    v_new := coalesce(private.stay_money_fill(g, t, p_by), case when raw <> '''' and raw <> t then private.stay_money_fill(g, raw, p_by) end);
    if v_new ? ''wait'' then
      update public.data_gaps set status = ''open'', ask_id = null, asked_to = null, tries = 0, ask_after = (v_new->>''wait'')::timestamptz where id = g.id;
      return ''open'';
    elsif v_new is not null then
      update public.data_gaps set status = ''answered'', answer = t, answered_by = p_by, answered_at = now(), via = p_via, saved = v_new where id = g.id;
      if g.ask_id is not null and p_via = ''portal'' then
        update public.whatsapp_team_asks set status = ''closed'' where id = g.ask_id and status = ''sent'';
      end if;
      return ''answered'';
    end if;
  end if;
  if g.kind in (''email'', ''phone'') and private.gap_read_email(',
  'if g.kind = ''email'' then', 'if g.stay_id is not null then null;
  elsif g.kind = ''email'' then');
select pg_temp.edit('public.data_gap_act(uuid,text,uuid)', 'stay_money_undo',
  'if g.kind = ''email'' and g.profile_id is not null then', 'if g.stay_id is not null then perform private.stay_money_undo(g, me);
      elsif g.kind = ''email'' and g.profile_id is not null then');
select pg_temp.edit('private.whatsapp_capture_place(uuid,uuid,jsonb)', 'stay_money_label',
  'when ''event_people'' then ''number of people for '' || g.about', 'when ''stay_price'' then private.stay_money_label(g) when ''stay_price_check'' then private.stay_money_label(g) when ''stay_paid'' then private.stay_money_label(g)
                                when ''event_people'' then ''number of people for '' || g.about',
  'v_place := ''asked again tomorrow''', 'v_place := case when g.ask_after > now() + interval ''30 hours'' then ''asked again on '' || to_char(g.ask_after, ''FMDD Mon'') else ''asked again tomorrow'' end');
select pg_temp.edit('public.whatsapp_anything_apply(text,uuid,text,jsonb)', 'replace(c.place, ''asked again ''',
  ''': I''''ll ask again tomorrow.''', ''': I''''ll ask again '' || coalesce(nullif(replace(c.place, ''asked again '', ''''), ''''), ''tomorrow'') || ''.''');
-- Money first. And a question that got no answer for most of a day gives way to it, instead of blocking it
select pg_temp.edit('private.data_gaps_sweep()', 'stay_money_order',
  'where t.gaps_person in (d.profile_id, d.person_id)) desc,', 'where t.gaps_person in (d.profile_id, d.person_id)) desc, case when d.stay_id is not null then private.stay_money_order(d.stay_id, d.kind) end nulls last,',
  'v_in_hours := v_local::time between s.ask_from and s.ask_until;', 'v_in_hours := v_local::time between s.ask_from and s.ask_until;
  if v_in_hours and exists (select 1 from public.data_gaps m where m.stay_id is not null and m.status = ''open'' and m.tries < 3 and coalesce(m.ask_after, now()) <= now()) then
    update public.whatsapp_team_asks q set status = ''closed'' where q.topic = ''data_gap'' and q.status = ''sent'' and exists (select 1 from public.data_gaps d join public.whatsapp_team_people t on t.user_id = d.asked_to and t.only_gaps
      where d.ask_id = q.id and d.status = ''asked'' and d.asked_at < now() - interval ''20 hours'');
    update public.data_gaps d set status = ''open'', ask_id = null, asked_to = null, tries = greatest(d.tries - 1, 0), ask_after = now() + interval ''20 hours''
     where d.status = ''asked'' and d.asked_at < now() - interval ''20 hours'' and exists (select 1 from public.whatsapp_team_people t where t.user_id = d.asked_to and t.only_gaps);
  end if;');
commit;
