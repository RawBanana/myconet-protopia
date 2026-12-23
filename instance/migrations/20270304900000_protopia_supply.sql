-- Protopia: shopping list, delivery days and what it all costs (Roux, 23 Dec 2026: "define delivery days and rough times
-- for things and start booking them in properly … people can put the shopping list on the portal … mark them as bought …
-- it's really important to track the costs from there as well as everything we buy and how we use it").
--
--   supply_buyers     who shops, with the WhatsApp number they answer from. They don't need a portal account
--   supply_days       a delivery or shopping run that comes back every week: days, rough time, when its list closes
--   supply_trips      one date of it, booked ahead for three weeks; or a one-off
--   supply_items      the list: needed -> bought -> used up. Bought things are the record of costs and use
--   supply_receipts   one amount paid for several things at once. Money spent = receipts + prices of things without one
--   supply_events     who did what, written by a trigger
--
-- Everything goes through the functions below: the tables hold prices and phone numbers, so nobody reads them directly.
-- Anyone in the community sees the list and adds to it; marking bought, prices and settings are for the team: admins, the
-- hospitality lead, the kitchen circle (private.reads_food_needs) and buyers with an account.
-- WhatsApp: the parts shop_add, shop_bought and shop_missing of web/src/modules/whatsapp/team/anything.ts.
-- No real names, numbers or prices in here: the repo is public. Safe to run again.

begin;

-- ── Tables ───────────────────────────────────────────────────────────────────
create table if not exists public.supply_settings (
  id          boolean primary key default true check (id),
  currency    text not null default 'CRC' check (currency in ('CRC', 'USD')),
  -- Colones for a dollar, to add both up. Empty: shown apart
  crc_per_usd numeric(10, 2) check (crc_per_usd > 0),
  -- The buyer gets the list on WhatsApp when it closes
  send_lists  boolean not null default false,
  updated_at  timestamptz not null default now()
);
insert into public.supply_settings (id) values (true) on conflict do nothing;

create table if not exists public.supply_buyers (
  id         uuid primary key default gen_random_uuid(),
  name       text not null check (length(btrim(name)) between 1 and 60),
  phone      text unique check (phone ~ '^[1-9][0-9]{6,15}$'),
  language   text not null default 'es' check (language in ('en', 'es')),
  user_id    uuid references public.user_profiles(id) on delete set null,
  active     boolean not null default true,
  created_at timestamptz not null default now()
);

create table if not exists public.supply_days (
  id           uuid primary key default gen_random_uuid(),
  name         text not null check (length(btrim(name)) between 1 and 80),
  -- delivery: it comes to us. run: someone goes shopping
  kind         text not null default 'run' check (kind in ('delivery', 'run')),
  -- 0 = Sunday
  weekdays     smallint[] not null check (cardinality(weekdays) between 1 and 7 and weekdays <@ '{0,1,2,3,4,5,6}'::smallint[]),
  from_time    time not null,
  to_time      time not null check (to_time > from_time),
  -- The list closes this many hours before; later things wait for the next one, urgent ones still go
  closes_hours smallint not null default 12 check (closes_hours between 0 and 168),
  buyer_id     uuid references public.supply_buyers(id) on delete set null,
  -- What it brings; empty: anything
  categories   text[] not null default '{}',
  note         text check (length(note) <= 500),
  -- A first guess that nobody confirmed
  guess        boolean not null default false,
  active       boolean not null default true,
  created_at   timestamptz not null default now()
);

create table if not exists public.supply_trips (
  id         uuid primary key default gen_random_uuid(),
  day_id     uuid references public.supply_days(id) on delete set null,
  name       text not null check (length(btrim(name)) between 1 and 80),
  kind       text not null default 'run' check (kind in ('delivery', 'run')),
  on_date    date not null,
  from_time  time not null,
  to_time    time not null check (to_time > from_time),
  closes_at  timestamptz not null,
  buyer_id   uuid references public.supply_buyers(id) on delete set null,
  categories text[] not null default '{}',
  note       text check (length(note) <= 500),
  status     text not null default 'planned' check (status in ('planned', 'done', 'skipped')),
  -- Changed by hand: a new weekly time doesn't move it
  by_hand    boolean not null default false,
  sent_at    timestamptz,
  done_at    timestamptz,
  created_at timestamptz not null default now(),
  unique (day_id, on_date)
);
create index if not exists supply_trips_date on public.supply_trips (on_date);

create table if not exists public.supply_receipts (
  id         uuid primary key default gen_random_uuid(),
  trip_id    uuid references public.supply_trips(id) on delete set null,
  on_date    date not null,
  amount     numeric(12, 2) not null check (amount > 0),
  currency   text not null check (currency in ('CRC', 'USD')),
  note       text check (length(note) <= 300),
  created_at timestamptz not null default now(),
  created_by uuid references public.user_profiles(id) on delete set null
);
create index if not exists supply_receipts_date on public.supply_receipts (on_date);

create table if not exists public.supply_items (
  id         uuid primary key default gen_random_uuid(),
  name       text not null check (length(btrim(name)) between 1 and 120),
  -- The same thing over time: lower case, single spaces
  item_key   text generated always as (lower(regexp_replace(btrim(name), '\s+', ' ', 'g'))) stored,
  qty        text check (length(qty) <= 60),
  category   text not null default 'food' check (category in ('food', 'cleaning', 'house', 'building', 'garden', 'other')),
  note       text check (length(note) <= 500),
  urgent     boolean not null default false,
  -- The project it is for (Operations), so a project's costs can be seen
  initiative_id uuid references public.initiatives(id) on delete set null,
  asked_by   uuid references public.user_profiles(id) on delete set null,
  asked_name text check (length(asked_name) <= 80),
  via        text not null default 'portal' check (via in ('portal', 'whatsapp')),
  trip_id    uuid references public.supply_trips(id) on delete set null,
  -- Put on that date by hand: stays there
  pinned     boolean not null default false,
  -- The shop didn't have it: not before this day again
  not_before date,
  missed     smallint not null default 0,
  status     text not null default 'needed' check (status in ('needed', 'bought', 'dropped')),
  bought_on  date,
  bought_by  uuid references public.user_profiles(id) on delete set null,
  bought_name text check (length(bought_name) <= 80),
  cost       numeric(12, 2) check (cost >= 0),
  currency   text check (currency in ('CRC', 'USD')),
  receipt_id uuid references public.supply_receipts(id) on delete set null,
  used_up_on date,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check ((status = 'bought') = (bought_on is not null)),
  check (cost is null or currency is not null)
);
create index if not exists supply_items_open on public.supply_items (created_at) where status = 'needed';
create index if not exists supply_items_bought on public.supply_items (bought_on desc) where status = 'bought';

create table if not exists public.supply_events (
  id       bigint generated always as identity primary key,
  item_id  uuid not null references public.supply_items(id) on delete cascade,
  -- added, bought, back (not bought after all), missed, dropped, price, used_up, changed
  kind     text not null,
  detail   text,
  by_user  uuid references public.user_profiles(id) on delete set null,
  by_name  text,
  at       timestamptz not null default now()
);
create index if not exists supply_events_item on public.supply_events (item_id, at);

do $$ declare t text; begin
  foreach t in array array['supply_settings', 'supply_buyers', 'supply_days', 'supply_trips', 'supply_receipts', 'supply_items', 'supply_events'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant all on public.%I to service_role', t);
  end loop;
end $$;

-- ── Who ──────────────────────────────────────────────────────────────────────
-- 'team', 'member' or null. A member is anyone let in, or here now
create or replace function private.supply_role()
 returns text language sql stable security definer set search_path to ''
as $$
  select case
    when (select auth.uid()) is null then null
    when coalesce((select public.is_admin()), false) or coalesce((select private.reads_food_needs()), false)
      or exists (select 1 from public.supply_buyers b where b.user_id = (select auth.uid()) and b.active) then 'team'
    when exists (select 1 from public.user_profiles u where u.id = (select auth.uid()) and (u.approved or u.role <> 'explorer'))
      or exists (select 1 from private.on_site_on(private.community_today()) o where o.profile_id = (select auth.uid())) then 'member'
  end
$$;
revoke all on function private.supply_role() from public, anon, authenticated;

create or replace function private.supply_need(p_role text)
 returns void language plpgsql stable security definer set search_path to ''
as $$
declare r text := private.supply_role();
begin
  if r is null or (p_role = 'team' and r <> 'team') then
    raise exception '%', case when p_role = 'team' then 'Only the team that shops can do this.' else 'You can add to the list once you''ve joined.' end using errcode = '42501';
  end if;
end $$;
revoke all on function private.supply_need(text) from public, anon, authenticated;

create or replace function private.supply_name(p_user uuid)
 returns text language sql stable security definer set search_path to ''
as $$ select coalesce(nullif(btrim(first_name), ''), username) from public.user_profiles where id = p_user $$;
revoke all on function private.supply_name(uuid) from public, anon, authenticated;

create or replace function private.supply_tz() returns text language sql stable security definer set search_path to ''
as $$ select coalesce((select timezone from public.whatsapp_team_settings where id), 'America/Costa_Rica') $$;
revoke all on function private.supply_tz() from public, anon, authenticated;

-- ── The log ──────────────────────────────────────────────────────────────────
create or replace function private.supply_log()
 returns trigger language plpgsql security definer set search_path to ''
as $$
declare k text; v_by uuid := (select auth.uid()); v_name text := nullif(current_setting('supply.by', true), ''); d text;
begin
  if tg_op = 'INSERT' then k := case when new.status = 'bought' then 'bought' else 'added' end;
  elsif new.status is distinct from old.status then k := case new.status when 'bought' then 'bought' when 'dropped' then 'dropped' else 'back' end;
  elsif new.missed > old.missed then k := 'missed';
  elsif new.used_up_on is distinct from old.used_up_on then k := case when new.used_up_on is null then 'changed' else 'used_up' end;
  elsif new.cost is distinct from old.cost or new.receipt_id is distinct from old.receipt_id then k := 'price';
  elsif (new.name, new.qty, new.category, new.note, new.urgent) is distinct from (old.name, old.qty, old.category, old.note, old.urgent) then k := 'changed';
  else return null;
  end if;
  if k in ('bought', 'price') and new.cost is not null then d := new.currency || ' ' || new.cost; end if;
  insert into public.supply_events (item_id, kind, detail, by_user, by_name)
  values (new.id, k, d, (select id from public.user_profiles where id = v_by), coalesce(v_name, private.supply_name(v_by)));
  return null;
end $$;
revoke all on function private.supply_log() from public, anon, authenticated;
drop trigger if exists supply_log on public.supply_items;
create trigger supply_log after insert or update on public.supply_items for each row execute function private.supply_log();

-- ── Booking dates ahead ──────────────────────────────────────────────────────
-- Three weeks of dates for every weekly day; planned ones follow a change of its days or times
create or replace function private.supply_book_ahead()
 returns void language plpgsql security definer set search_path to ''
as $$
declare v_today date := private.community_today(); tz text := private.supply_tz();
begin
  delete from public.supply_trips t using public.supply_days d
   where d.id = t.day_id and t.status = 'planned' and not t.by_hand and t.on_date >= v_today
     and (not d.active or not extract(dow from t.on_date)::smallint = any (d.weekdays))
     and not exists (select 1 from public.supply_items i where i.trip_id = t.id and i.status = 'bought')
     and not exists (select 1 from public.supply_receipts r where r.trip_id = t.id);
  insert into public.supply_trips as t (day_id, name, kind, on_date, from_time, to_time, closes_at, buyer_id, categories, note)
  select d.id, d.name, d.kind, x::date, d.from_time, d.to_time,
         (x::date + d.from_time) at time zone tz - make_interval(hours => d.closes_hours), d.buyer_id, d.categories, d.note
    from public.supply_days d cross join generate_series(v_today, v_today + 20, interval '1 day') x
   where d.active and extract(dow from x)::smallint = any (d.weekdays)
  on conflict (day_id, on_date) do update
     set name = excluded.name, kind = excluded.kind, from_time = excluded.from_time, to_time = excluded.to_time,
         closes_at = excluded.closes_at, buyer_id = excluded.buyer_id, categories = excluded.categories, note = excluded.note
   where t.status = 'planned' and not t.by_hand
     and (t.name, t.kind, t.from_time, t.to_time, t.closes_at, t.buyer_id, t.categories, t.note)
         is distinct from (excluded.name, excluded.kind, excluded.from_time, excluded.to_time, excluded.closes_at, excluded.buyer_id, excluded.categories, excluded.note);
end $$;
revoke all on function private.supply_book_ahead() from public, anon, authenticated;

-- Each needed thing goes on the next date that brings its kind and whose list is still open. Urgent ones go on the next
-- date even when its list has closed. A thing already on a closed list stays on it until that date is over
create or replace function private.supply_place()
 returns void language sql security definer set search_path to ''
as $$
  update public.supply_items i set trip_id = n.id, pinned = i.pinned and n.id is not distinct from i.trip_id
    from public.supply_items j
    left join lateral (
      select t.id from public.supply_trips t
       where t.status = 'planned' and (t.on_date + t.to_time) at time zone private.supply_tz() > now()
         and t.on_date >= coalesce(j.not_before, t.on_date)
         and (cardinality(t.categories) = 0 or j.category = any (t.categories) or (j.pinned and t.id = j.trip_id))
         and (t.closes_at > now() or j.urgent or t.id = j.trip_id)
       order by (j.pinned and t.id = j.trip_id) desc, t.on_date, t.from_time, t.id limit 1) n on true
   where i.id = j.id and j.status = 'needed' and n.id is distinct from i.trip_id
$$;
revoke all on function private.supply_place() from public, anon, authenticated;

create or replace function private.supply_daily()
 returns void language sql security definer set search_path to ''
as $$ select private.supply_book_ahead(); select private.supply_place(); $$;
revoke all on function private.supply_daily() from public, anon, authenticated;

-- ── Changes, for the portal and WhatsApp ─────────────────────────────────────
create or replace function private.supply_guess_category(p_name text)
 returns text language sql stable security definer set search_path to ''
as $$
  -- What it was last time, else a few plain words, else food
  select coalesce((select i.category from public.supply_items i where i.item_key = lower(regexp_replace(btrim(p_name), '\s+', ' ', 'g')) order by i.created_at desc limit 1),
    case when p_name ~* '\m(soap|bleach|detergent|sponge|toilet paper|trash bag|garbage bag|bin bag|cleaner|mop|broom|jab[oó]n|cloro|detergente|esponja|papel higi[eé]nico|bolsas? de basura|escoba)' then 'cleaning'
         when p_name ~* '\m(nail|screw|cement|paint|wood|plywood|pipe|wire|drill|clavo|tornillo|cemento|pintura|madera|tubo|cable)' then 'building'
         when p_name ~* '\m(seed|seedling|sapling|compost|fertili[sz]er|hose|shovel|semilla|abono|manguera|pala)' then 'garden'
         when p_name ~* '\m(bulb|batter(y|ies)|sheet|towel|pillow|candle|gas|bombillo|bater[ií]a|s[aá]bana|toalla|almohada|vela)' then 'house'
         else 'food' end)
$$;
revoke all on function private.supply_guess_category(text) from public, anon, authenticated;

create or replace function private.supply_add(p_name text, p_qty text, p_category text, p_note text, p_urgent boolean, p_project uuid, p_by uuid, p_by_name text, p_via text)
 returns uuid language plpgsql security definer set search_path to ''
as $$
declare v_name text := left(regexp_replace(btrim(coalesce(p_name, '')), '\s+', ' ', 'g'), 120); v_id uuid;
begin
  if v_name = '' then raise exception 'What do we need?' using errcode = 'P0001'; end if;
  insert into public.supply_items (name, qty, category, note, urgent, initiative_id, asked_by, asked_name, via)
  values (v_name, nullif(left(btrim(coalesce(p_qty, '')), 60), ''), coalesce(nullif(p_category, ''), private.supply_guess_category(v_name)),
          nullif(left(btrim(coalesce(p_note, '')), 500), ''), coalesce(p_urgent, false), p_project, p_by, coalesce(p_by_name, private.supply_name(p_by)), p_via)
  returning id into v_id;
  perform private.supply_place();
  return v_id;
end $$;
revoke all on function private.supply_add(text, text, text, text, boolean, uuid, uuid, text, text) from public, anon, authenticated;

-- The date a purchase belongs to: today's or one of the last two days', else the next one it was waiting for
create or replace function private.supply_current_trip(p_buyer uuid default null)
 returns uuid language sql stable security definer set search_path to ''
as $$
  select t.id from public.supply_trips t
   where t.status <> 'skipped' and t.on_date between private.community_today() - 2 and private.community_today()
   order by (t.buyer_id is not distinct from p_buyer and p_buyer is not null) desc, t.on_date desc,
            abs(extract(epoch from ((t.on_date + t.from_time) at time zone private.supply_tz() - now()))) limit 1
$$;
revoke all on function private.supply_current_trip(uuid) from public, anon, authenticated;

-- One price for one thing is its own; one price for several is a receipt. Returns { items, receipt }
create or replace function private.supply_buy(p_ids uuid[], p_amount numeric, p_currency text, p_trip uuid, p_by uuid, p_by_name text, p_buyer uuid default null, p_receipt boolean default false)
 returns jsonb language plpgsql security definer set search_path to ''
as $$
declare v_today date := private.community_today(); v_cur text; v_trip uuid; v_on date; v_receipt uuid; v_ids uuid[];
begin
  select array_agg(id) into v_ids from (select id from public.supply_items where id = any (p_ids) and status = 'needed' for update) x;
  if v_ids is null then raise exception 'Someone already marked that.' using errcode = 'P0001'; end if;
  if p_amount is not null and (p_amount <= 0 or p_amount > 99999999) then raise exception 'That price doesn''t look right.' using errcode = 'P0001'; end if;
  v_cur := coalesce(nullif(p_currency, ''), (select currency from public.supply_settings where id));
  v_trip := coalesce(p_trip, private.supply_current_trip(p_buyer));
  v_on := least(coalesce((select on_date from public.supply_trips where id = v_trip), v_today), v_today);
  if p_amount is not null and (cardinality(v_ids) > 1 or p_receipt) then
    insert into public.supply_receipts (trip_id, on_date, amount, currency, created_by) values (v_trip, v_on, p_amount, v_cur, p_by) returning id into v_receipt;
  end if;
  update public.supply_items set status = 'bought', bought_on = v_on, bought_by = p_by, bought_name = coalesce(p_by_name, private.supply_name(p_by)), trip_id = v_trip, pinned = false,
         receipt_id = v_receipt, cost = case when v_receipt is null then p_amount end, currency = case when v_receipt is null and p_amount is not null then v_cur end, updated_at = now()
   where id = any (v_ids);
  return jsonb_build_object('items', to_jsonb(v_ids), 'receipt', v_receipt);
end $$;
revoke all on function private.supply_buy(uuid[], numeric, text, uuid, uuid, text, uuid, boolean) from public, anon, authenticated;

-- One amount for everything bought on a date that has no price yet
create or replace function private.supply_receipt(p_trip uuid, p_amount numeric, p_currency text, p_note text, p_by uuid)
 returns uuid language plpgsql security definer set search_path to ''
as $$
declare v_id uuid; v_on date := private.community_today();
begin
  if p_amount is null or p_amount <= 0 or p_amount > 99999999 then raise exception 'How much was it?' using errcode = 'P0001'; end if;
  insert into public.supply_receipts (trip_id, on_date, amount, currency, note, created_by)
  values (p_trip, least(coalesce((select on_date from public.supply_trips where id = p_trip), v_on), v_on), p_amount, coalesce(nullif(p_currency, ''), (select currency from public.supply_settings where id)), nullif(btrim(p_note), ''), p_by) returning id into v_id;
  update public.supply_items set receipt_id = v_id where status = 'bought' and receipt_id is null and cost is null and (trip_id = p_trip or (p_trip is null and trip_id is null and bought_on = v_on));
  return v_id;
end $$;
revoke all on function private.supply_receipt(uuid, numeric, text, text, uuid) from public, anon, authenticated;

create or replace function private.supply_unbuy(p_ids uuid[])
 returns void language plpgsql security definer set search_path to ''
as $$
declare v_receipts uuid[];
begin
  select array_agg(distinct receipt_id) into v_receipts from public.supply_items where id = any (p_ids) and receipt_id is not null;
  update public.supply_items set status = 'needed', bought_on = null, bought_by = null, bought_name = null, cost = null, currency = null, receipt_id = null, used_up_on = null, trip_id = null, updated_at = now()
   where id = any (p_ids) and status = 'bought';
  -- A receipt nothing is on any more goes too: the money would count twice when they're bought again
  delete from public.supply_receipts r where r.id = any (coalesce(v_receipts, '{}')) and not exists (select 1 from public.supply_items i where i.receipt_id = r.id);
  perform private.supply_place();
end $$;
revoke all on function private.supply_unbuy(uuid[]) from public, anon, authenticated;

create or replace function private.supply_missing(p_ids uuid[])
 returns void language plpgsql security definer set search_path to ''
as $$
begin
  update public.supply_items i set missed = i.missed + 1, pinned = false, updated_at = now(),
         -- Not on the date they were looked for on; tomorrow at the earliest
         not_before = greatest(coalesce((select t.on_date from public.supply_trips t where t.id = i.trip_id and t.on_date <= private.community_today()), private.community_today()), private.community_today()) + 1
   where i.id = any (p_ids) and i.status = 'needed';
  if not found then raise exception 'That isn''t on the list any more.' using errcode = 'P0001'; end if;
  perform private.supply_place();
end $$;
revoke all on function private.supply_missing(uuid[]) from public, anon, authenticated;

-- ── What the page reads ──────────────────────────────────────────────────────
-- One trip to the database. Members get the list and the dates; the team also what was bought, prices and settings
create or replace function public.supply_board()
 returns jsonb language plpgsql stable security definer set search_path to ''
as $$
declare r text := private.supply_role(); v_today date := private.community_today(); v_out jsonb; v_heads jsonb := '[]';
begin
  if r is null then return null; end if;
  v_out := jsonb_build_object('role', r, 'today', v_today, 'me', (select auth.uid()),
    'days', coalesce((select jsonb_agg(jsonb_build_object('id', d.id, 'name', d.name, 'kind', d.kind, 'weekdays', d.weekdays, 'from_time', to_char(d.from_time, 'HH24:MI'), 'to_time', to_char(d.to_time, 'HH24:MI'),
        'closes_hours', d.closes_hours, 'buyer_id', d.buyer_id, 'categories', d.categories, 'note', d.note, 'guess', d.guess) order by d.weekdays[1], d.from_time) from public.supply_days d where d.active), '[]'),
    'trips', coalesce((select jsonb_agg(jsonb_build_object('id', t.id, 'day_id', t.day_id, 'name', t.name, 'kind', t.kind, 'on_date', t.on_date, 'from_time', to_char(t.from_time, 'HH24:MI'), 'to_time', to_char(t.to_time, 'HH24:MI'),
        'closes_at', t.closes_at, 'buyer_id', t.buyer_id, 'buyer', (select b.name from public.supply_buyers b where b.id = t.buyer_id), 'categories', t.categories, 'note', t.note, 'status', t.status, 'sent_at', t.sent_at,
        'guess', coalesce((select d.guess from public.supply_days d where d.id = t.day_id), false)) order by t.on_date, t.from_time)
        from public.supply_trips t where t.on_date >= v_today - case when r = 'team' then 180 else 0 end), '[]'),
    'needed', coalesce((select jsonb_agg(jsonb_build_object('id', i.id, 'name', i.name, 'qty', i.qty, 'category', i.category, 'note', i.note, 'urgent', i.urgent, 'initiative_id', i.initiative_id,
        'asked_by', i.asked_by, 'asked_name', i.asked_name, 'via', i.via, 'trip_id', i.trip_id, 'pinned', i.pinned, 'missed', i.missed, 'created_at', i.created_at) order by i.created_at)
        from public.supply_items i where i.status = 'needed'), '[]'),
    -- Names people already used, to pick from
    'known', coalesce((select jsonb_agg(k.name order by k.n desc, k.name) from (select (array_agg(i.name order by i.created_at desc))[1] as name, count(*) as n from public.supply_items i where i.status <> 'dropped' group by i.item_key order by 2 desc limit 300) k), '[]'),
    'projects', coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'name', p.title) order by p.title) from public.initiatives p where p.status is distinct from 'done'), '[]'));
  if r <> 'team' then return v_out; end if;
  begin
    -- Who is fed each day: spend per person
    select coalesce(jsonb_agg(jsonb_build_object('day', h.day, 'people', h.adults + h.children) order by h.day), '[]') into v_heads from public.schedule_headcount(v_today - 55, v_today + 13) h;
  exception when others then v_heads := '[]';
  end;
  return v_out || jsonb_build_object(
    'admin', coalesce((select public.is_admin()), false),
    'heads', v_heads,
    'settings', (select jsonb_build_object('currency', s.currency, 'crc_per_usd', s.crc_per_usd, 'send_lists', s.send_lists) from public.supply_settings s where s.id),
    'buyers', coalesce((select jsonb_agg(jsonb_build_object('id', b.id, 'name', b.name, 'phone', b.phone, 'language', b.language, 'user_id', b.user_id) order by b.name) from public.supply_buyers b where b.active), '[]'),
    'bought', coalesce((select jsonb_agg(jsonb_build_object('id', i.id, 'name', i.name, 'qty', i.qty, 'category', i.category, 'note', i.note, 'initiative_id', i.initiative_id, 'asked_name', i.asked_name, 'trip_id', i.trip_id,
        'bought_on', i.bought_on, 'bought_name', i.bought_name, 'cost', i.cost, 'currency', i.currency, 'receipt_id', i.receipt_id, 'used_up_on', i.used_up_on) order by i.bought_on desc, i.updated_at desc)
        from (select * from public.supply_items x where x.status = 'bought' and x.bought_on >= v_today - 365 order by x.bought_on desc limit 4000) i), '[]'),
    'receipts', coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'trip_id', c.trip_id, 'on_date', c.on_date, 'amount', c.amount, 'currency', c.currency, 'note', c.note) order by c.on_date desc, c.created_at desc)
        from public.supply_receipts c where c.on_date >= v_today - 365), '[]'));
end $$;
revoke all on function public.supply_board() from public, anon;
grant execute on function public.supply_board() to authenticated;

-- The calendar's deliveries: no prices, no list
create or replace function public.supply_calendar(p_from date, p_to date)
 returns table (id uuid, name text, kind text, starts_at timestamptz, ends_at timestamptz, buyer text, things int)
 language sql stable security definer set search_path to ''
as $$
  select t.id, t.name, t.kind, (t.on_date + t.from_time) at time zone private.supply_tz(), (t.on_date + t.to_time) at time zone private.supply_tz(),
         (select b.name from public.supply_buyers b where b.id = t.buyer_id), (select count(*) from public.supply_items i where i.trip_id = t.id)::int
    from public.supply_trips t where t.status <> 'skipped' and t.on_date between p_from and p_to and private.supply_role() is not null
   order by 4
$$;
revoke all on function public.supply_calendar(date, date) from public, anon;
grant execute on function public.supply_calendar(date, date) to authenticated;

-- ── What the page writes ─────────────────────────────────────────────────────
-- b.action and its fields; a wrong value raises with words for people
create or replace function public.supply_act(b jsonb)
 returns jsonb language plpgsql security definer set search_path to ''
as $$
declare
  a text := b->>'action'; me uuid := (select auth.uid()); r text := private.supply_role();
  v_id uuid := nullif(b->>'id', '')::uuid; v_ids uuid[]; i public.supply_items; t public.supply_trips; v_date date; v_amount numeric := nullif(b->>'amount', '')::numeric; v_phone text; v_new uuid; v_cats text[];
begin
  perform private.supply_need('member');
  if b ? 'ids' then select array_agg(x::uuid) into v_ids from jsonb_array_elements_text(b->'ids') x; else v_ids := array[v_id]; end if;

  if a = 'add' then
    return jsonb_build_object('id', private.supply_add(b->>'name', b->>'qty', b->>'category', b->>'note', (b->>'urgent')::boolean, nullif(b->>'initiative_id', '')::uuid, me, null, 'portal'));
  end if;

  if a in ('edit', 'drop') then
    select * into i from public.supply_items where id = v_id for update;
    if i.id is null or i.status = 'dropped' then raise exception 'That isn''t on the list any more.' using errcode = 'P0001'; end if;
    -- Whoever asked for it may change it until it's bought; the team always
    if r <> 'team' and (i.asked_by is distinct from me or i.status <> 'needed') then perform private.supply_need('team'); end if;
    if a = 'drop' then
      if i.status <> 'needed' then raise exception 'It''s bought: put it back on the list first.' using errcode = 'P0001'; end if;
      update public.supply_items set status = 'dropped', trip_id = null, updated_at = now() where id = i.id;
    else
      if b ? 'trip_id' then
        perform private.supply_need('team');
        if nullif(b->>'trip_id', '') is not null and not exists (select 1 from public.supply_trips x where x.id = (b->>'trip_id')::uuid and x.status = 'planned') then raise exception 'That date isn''t planned any more.' using errcode = 'P0001'; end if;
      end if;
      update public.supply_items set
        name = case when b ? 'name' then left(regexp_replace(btrim(b->>'name'), '\s+', ' ', 'g'), 120) else name end,
        qty = case when b ? 'qty' then nullif(left(btrim(b->>'qty'), 60), '') else qty end,
        category = coalesce(nullif(b->>'category', ''), category),
        note = case when b ? 'note' then nullif(left(btrim(b->>'note'), 500), '') else note end,
        urgent = coalesce((b->>'urgent')::boolean, urgent),
        initiative_id = case when b ? 'initiative_id' then nullif(b->>'initiative_id', '')::uuid else initiative_id end,
        trip_id = case when b ? 'trip_id' and status = 'needed' then nullif(b->>'trip_id', '')::uuid else trip_id end,
        pinned = case when b ? 'trip_id' then nullif(b->>'trip_id', '') is not null else pinned end,
        not_before = case when b ? 'trip_id' then null else not_before end,
        updated_at = now()
       where id = i.id;
      perform private.supply_place();
    end if;
    return '{"ok": true}';
  end if;

  perform private.supply_need('team');
  if a = 'bought' then
    return private.supply_buy(v_ids, v_amount, b->>'currency', nullif(b->>'trip_id', '')::uuid, me, null, null, false);
  elsif a = 'bought_new' then
    -- Bought without being on the list
    v_new := private.supply_add(b->>'name', b->>'qty', b->>'category', b->>'note', false, nullif(b->>'initiative_id', '')::uuid, me, null, 'portal');
    return private.supply_buy(array[v_new], v_amount, b->>'currency', nullif(b->>'trip_id', '')::uuid, me, null, null, false);
  elsif a = 'not_bought' then perform private.supply_unbuy(v_ids);
  elsif a = 'missing' then perform private.supply_missing(v_ids);
  elsif a = 'price' then
    if v_amount < 0 or v_amount > 99999999 then raise exception 'That price doesn''t look right.' using errcode = 'P0001'; end if;
    update public.supply_items set cost = v_amount, currency = case when v_amount is not null then coalesce(nullif(b->>'currency', ''), currency, (select currency from public.supply_settings where id)) end, updated_at = now()
     where id = v_id and status = 'bought';
  elsif a = 'used_up' then
    update public.supply_items set used_up_on = case when coalesce((b->>'yes')::boolean, true) then greatest(private.community_today(), bought_on) end, updated_at = now() where id = any (v_ids) and status = 'bought';
  elsif a = 'receipt' then
    -- One amount for what was bought on a date and has no price yet (v_id: the receipt, to correct it)
    if v_id is not null then
      if v_amount is null then
        update public.supply_items set receipt_id = null where receipt_id = v_id;
        delete from public.supply_receipts where id = v_id;
      else update public.supply_receipts set amount = v_amount, currency = coalesce(nullif(b->>'currency', ''), currency) where id = v_id;
      end if;
    else
      if not exists (select 1 from public.supply_trips where id = nullif(b->>'trip_id', '')::uuid) then raise exception 'Which date is it for?' using errcode = 'P0001'; end if;
      perform private.supply_receipt((b->>'trip_id')::uuid, v_amount, b->>'currency', b->>'note', me);
    end if;
  elsif a in ('trip', 'trip_new') then
    select * into t from public.supply_trips where id = v_id for update;
    if a = 'trip' and t.id is null then raise exception 'That date is gone.' using errcode = 'P0001'; end if;
    if a = 'trip' and b ? 'status' then
      update public.supply_trips set status = b->>'status', done_at = case when b->>'status' = 'done' then now() end where id = t.id;
      -- What's still needed moves on to the next date
      update public.supply_items set trip_id = null, pinned = false where trip_id = t.id and status = 'needed' and b->>'status' <> 'planned';
    else
      v_date := coalesce(nullif(b->>'on_date', '')::date, t.on_date);
      if v_date is null or v_date < private.community_today() then raise exception 'Pick a day from today on.' using errcode = 'P0001'; end if;
      if t.day_id is not null and v_date <> t.on_date and exists (select 1 from public.supply_trips x where x.day_id = t.day_id and x.on_date = v_date) then raise exception 'There''s already one on that day.' using errcode = 'P0001'; end if;
      select coalesce(array_agg(x), '{}') into v_cats from jsonb_array_elements_text(case when jsonb_typeof(b->'categories') = 'array' then b->'categories' else '[]' end) x;
      if a = 'trip_new' then
        insert into public.supply_trips (name, kind, on_date, from_time, to_time, closes_at, buyer_id, categories, note, by_hand)
        values (btrim(b->>'name'), coalesce(b->>'kind', 'run'), v_date, (b->>'from_time')::time, (b->>'to_time')::time,
                (v_date + (b->>'from_time')::time) at time zone private.supply_tz() - make_interval(hours => coalesce((b->>'closes_hours')::int, 12)), nullif(b->>'buyer_id', '')::uuid, v_cats, nullif(btrim(b->>'note'), ''), true);
      else
        -- Moved off its weekly day: a skipped one stays in its place, so it isn't booked again
        if t.day_id is not null and v_date <> t.on_date then
          update public.supply_trips set day_id = null where id = t.id;
          insert into public.supply_trips (day_id, name, kind, on_date, from_time, to_time, closes_at, status, by_hand) values (t.day_id, t.name, t.kind, t.on_date, t.from_time, t.to_time, t.closes_at, 'skipped', true);
        end if;
        update public.supply_trips set on_date = v_date, from_time = coalesce((b->>'from_time')::time, from_time), to_time = coalesce((b->>'to_time')::time, to_time),
               closes_at = (v_date + coalesce((b->>'from_time')::time, from_time)) at time zone private.supply_tz() - ((t.on_date + t.from_time) at time zone private.supply_tz() - t.closes_at),
               buyer_id = case when b ? 'buyer_id' then nullif(b->>'buyer_id', '')::uuid else buyer_id end, by_hand = true where id = t.id;
      end if;
    end if;
    perform private.supply_place();
  elsif a = 'day' then
    -- A weekly day, new or changed. Saving it means someone looked at it: no longer a guess
    select coalesce(array_agg(x), '{}') into v_cats from jsonb_array_elements_text(case when jsonb_typeof(b->'categories') = 'array' then b->'categories' else '[]' end) x;
    if jsonb_array_length(coalesce(b->'weekdays', '[]')) = 0 then raise exception 'Pick at least one day of the week.' using errcode = 'P0001'; end if;
    if (b->>'to_time')::time <= (b->>'from_time')::time then raise exception 'The end time must be after the start.' using errcode = 'P0001'; end if;
    if v_id is null then
      insert into public.supply_days (name, kind, weekdays, from_time, to_time, closes_hours, buyer_id, categories, note)
      values (btrim(b->>'name'), b->>'kind', array(select x::smallint from jsonb_array_elements_text(b->'weekdays') x order by 1), (b->>'from_time')::time, (b->>'to_time')::time, coalesce((b->>'closes_hours')::smallint, 12), nullif(b->>'buyer_id', '')::uuid, v_cats, nullif(btrim(b->>'note'), ''));
    else
      update public.supply_days set name = btrim(b->>'name'), kind = b->>'kind', weekdays = array(select x::smallint from jsonb_array_elements_text(b->'weekdays') x order by 1), from_time = (b->>'from_time')::time, to_time = (b->>'to_time')::time,
             closes_hours = coalesce((b->>'closes_hours')::smallint, closes_hours), buyer_id = nullif(b->>'buyer_id', '')::uuid, categories = v_cats, note = nullif(btrim(b->>'note'), ''), guess = false where id = v_id;
    end if;
    perform private.supply_daily();
  elsif a = 'day_stop' then
    update public.supply_days set active = false where id = v_id;
    perform private.supply_daily();
  elsif a = 'buyer' then
    if not coalesce((select public.is_admin()), false) then raise exception 'Only admins change who shops.' using errcode = '42501'; end if;
    v_phone := nullif(regexp_replace(coalesce(b->>'phone', ''), '\D', '', 'g'), '');
    if v_phone is not null and v_phone !~ '^[1-9][0-9]{6,15}$' then raise exception 'Write the number with its country code, like +506 8888 7777.' using errcode = 'P0001'; end if;
    if coalesce((b->>'stop')::boolean, false) then
      -- The number goes with them, so it's an ordinary guest's again
      update public.supply_buyers set active = false, phone = null where id = v_id;
      update public.supply_days set buyer_id = null where buyer_id = v_id;
      update public.supply_trips set buyer_id = null where buyer_id = v_id and status = 'planned';
    elsif v_id is null then insert into public.supply_buyers (name, phone, language) values (btrim(b->>'name'), v_phone, coalesce(b->>'language', 'es'));
    else update public.supply_buyers set name = btrim(b->>'name'), phone = v_phone, language = coalesce(b->>'language', language) where id = v_id;
    end if;
  elsif a = 'settings' then
    if not coalesce((select public.is_admin()), false) then raise exception 'Only admins change the settings.' using errcode = '42501'; end if;
    update public.supply_settings set currency = coalesce(nullif(b->>'currency', ''), currency), crc_per_usd = case when b ? 'crc_per_usd' then nullif(b->>'crc_per_usd', '')::numeric else crc_per_usd end,
           send_lists = coalesce((b->>'send_lists')::boolean, send_lists), updated_at = now() where id;
  else raise exception 'Unknown action.' using errcode = 'P0001';
  end if;
  return '{"ok": true}';
end $$;
revoke all on function public.supply_act(jsonb) from public, anon;
grant execute on function public.supply_act(jsonb) to authenticated;

-- ── WhatsApp ─────────────────────────────────────────────────────────────────
-- A buyer's number only reaches the shopping list. Numbers on the team's list with "say anything" have it beside the rest
alter table public.whatsapp_captures add column if not exists buyer_id uuid references public.supply_buyers(id) on delete set null;

create or replace function private.supply_money(p numeric, p_cur text)
 returns text language sql immutable set search_path to ''
as $$ select case when p is null then null when p_cur = 'USD' then '$' || to_char(p, 'FM999,999,990.00') else '₡' || to_char(p, 'FM999,999,990') end $$;
revoke all on function private.supply_money(numeric, text) from public, anon, authenticated;

create or replace function private.supply_date_text(p date, p_lang text)
 returns text language sql immutable set search_path to ''
as $$
  select case when p_lang = 'es'
    then (array['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'])[extract(dow from p)::int + 1] || ' ' || extract(day from p)::int || ' de '
      || (array['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'])[extract(month from p)::int]
    else to_char(p, 'FMDay FMDD FMMonth') end
$$;
revoke all on function private.supply_date_text(date, text) from public, anon, authenticated;

-- What is still needed, numbered the same way everywhere: by date, kind, then first asked
create or replace function private.supply_order()
 returns table (id uuid, trip_id uuid, n bigint) language sql stable security definer set search_path to ''
as $$
  select i.id, i.trip_id, row_number() over (order by t.on_date nulls last, t.from_time, t.id, i.category, i.created_at, i.id)
    from public.supply_items i left join public.supply_trips t on t.id = i.trip_id where i.status = 'needed'
$$;
revoke all on function private.supply_order() from public, anon, authenticated;

create or replace function private.supply_line(i public.supply_items)
 returns text language sql immutable set search_path to ''
as $$ select i.name || coalesce(' (' || i.qty || ')', '') || coalesce(': ' || i.note, '') $$;
revoke all on function private.supply_line(public.supply_items) from public, anon, authenticated;

create or replace function private.supply_list(p_buyer uuid)
 returns jsonb language sql stable security definer set search_path to ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', i.id, 'text', left(private.supply_line(i), 200)) order by o.n), '[]')
    from private.supply_order() o join public.supply_items i on i.id = o.id left join public.supply_trips t on t.id = o.trip_id
   where o.n <= 150
$$;
revoke all on function private.supply_list(uuid) from public, anon, authenticated;

-- What the website gets for a buyer's number: only the shopping list and their recent messages. Null for anyone else
create or replace function private.supply_open_asks(p_phone text)
 returns jsonb language plpgsql stable security definer set search_path to ''
as $$
declare b public.supply_buyers;
begin
  select * into b from public.supply_buyers where phone = p_phone and active;
  if b.id is null or private.whatsapp_guest_test(p_phone) then return null; end if;
  return jsonb_build_object('person', b.name, 'language', b.language, 'tasks_ask_id', null, 'tasks', '[]'::jsonb, 'questions', '[]'::jsonb, 'team_number', true,
    'anything', true, 'shopping_only', true, 'gaps', '[]'::jsonb, 'people', '[]'::jsonb, 'open_tasks', '[]'::jsonb, 'waiting', '[]'::jsonb,
    'shopping', private.supply_list(b.id),
    'history', coalesce((select jsonb_agg(jsonb_build_object('at', h.created_at, 'from', case when h.direction = 'inbound' then 'them' else 'us' end, 'text', left(h.text, 1500)) order by h.created_at)
      from (select m.created_at, m.direction, coalesce(nullif(btrim(m.body), ''), '[' || coalesce(m.message_type, 'message') || ']') as text from public.whatsapp_messages m
             where regexp_replace(coalesce(m.contact_phone, ''), '\D', '', 'g') = p_phone and m.created_at > now() - interval '24 hours'
               and coalesce(m.message_type, 'text') <> 'reaction' and coalesce(m.status, '') <> 'failed' order by m.created_at desc limit 12) h), '[]'::jsonb),
    'last', coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'text', c.label) order by c.created_at, c.id) from public.whatsapp_captures c
      where c.status = 'saved' and c.message_id = (select x.message_id from public.whatsapp_captures x where x.buyer_id = b.id and x.status = 'saved' and x.created_at > now() - interval '2 days' order by x.created_at desc limit 1)), '[]'::jsonb));
end $$;
revoke all on function private.supply_open_asks(text) from public, anon, authenticated;

-- The four functions of 20270228900000, with the shopping parts added
create or replace function public.whatsapp_team_open_asks(p_phone text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_phone text := regexp_replace(coalesce(p_phone, ''), '[^0-9]', '', 'g');
  p public.whatsapp_team_people;
  v_hours int := coalesce((select open_hours from public.whatsapp_team_settings where id), 36);
  v_list public.whatsapp_team_asks;
  v_out jsonb;
begin
  select * into p from public.whatsapp_team_people where phone = v_phone;
  if not found then return private.supply_open_asks(v_phone); end if;
  if (p.anything or p.only_gaps) and private.whatsapp_guest_test(v_phone) then return null; end if;
  if p.only_gaps and not p.anything
     and not exists (select 1 from public.whatsapp_team_asks a where a.phone = v_phone and a.kind = 'question' and a.topic = 'data_gap' and a.status = 'sent') then return null; end if;
  if p.anything or not p.only_gaps then
    select * into v_list from public.whatsapp_team_asks a
     where a.phone = v_phone and a.kind in ('daily_tasks', 'on_demand') and a.status <> 'closed' and a.created_at > now() - make_interval(hours => v_hours)
     order by a.created_at desc limit 1;
    -- No list open: they wrote on their own. Note their current open tasks as an on-demand list, so a reply like
    -- "4 is done, and we need to buy nails" can update or add tasks any time (Roux, 15 Dec)
    if v_list.id is null then
      insert into public.whatsapp_team_asks (kind, user_id, phone, language, body, task_ids)
      values ('on_demand', p.user_id, v_phone, p.language, '(They wrote first: no list was sent)',
              array(select t.id from private.whatsapp_team_top_tasks(p.user_id, 10) t))
      returning * into v_list;
    end if;
  end if;
  v_out := jsonb_build_object(
    'person', coalesce((select nullif(trim(first_name), '') from public.user_profiles where id = p.user_id), ''),
    'language', p.language,
    'tasks_ask_id', v_list.id,
    'tasks', coalesce((
      select jsonb_agg(jsonb_build_object('id', d.id, 'title', d.title, 'status', d.status, 'due_date', d.due_date, 'priority', d.priority) order by t.n)
      from unnest(v_list.task_ids) with ordinality t(id, n)
      join public.deliverables d on d.id = t.id), '[]'::jsonb),
    'questions', coalesce((
      select jsonb_agg(jsonb_build_object('ask_id', q.id, 'text', q.body) order by q.created_at)
      from (select * from public.whatsapp_team_asks a
             where a.phone = v_phone and a.kind = 'question' and a.status = 'sent'
               and (a.created_at > now() - make_interval(hours => v_hours) or (p.only_gaps and a.topic = 'data_gap'))
             order by a.created_at desc limit 5) q), '[]'::jsonb),
    -- The recent conversation (Roux, 15 Dec: replies must read the chat, including our own messages), oldest first
    'history', coalesce((
      select jsonb_agg(jsonb_build_object('at', h.created_at, 'from', case when h.direction = 'inbound' then 'them' else 'us' end,
                                          'text', left(h.text, 600)) order by h.created_at)
      from (select m.created_at, m.direction, coalesce(nullif(trim(m.body), ''), '[' || coalesce(m.message_type, 'message') || ']') as text
              from public.whatsapp_messages m
             where regexp_replace(coalesce(m.contact_phone, ''), '[^0-9]', '', 'g') = v_phone
               and m.created_at > now() - interval '24 hours'
               and coalesce(m.message_type, 'text') <> 'reaction'
               and coalesce(m.status, '') <> 'failed'
             order by m.created_at desc limit 12) h), '[]'::jsonb),
    'team_number', true);
  if not p.anything then return v_out; end if;
  return v_out || jsonb_build_object('anything', true,
    'shopping', private.supply_list(null),
    'gaps', coalesce((select jsonb_agg(jsonb_build_object('id', g.id, 'asked', g.status = 'asked' and g.asked_to = p.user_id, 'text', left(private.data_gap_question(g, p.user_id), 300)) order by (g.status = 'asked' and g.asked_to = p.user_id) desc, g.priority, g.about)
                        from (select * from public.data_gaps where status in ('open', 'asked', 'check') order by (status = 'asked' and asked_to = p.user_id) desc, priority limit 120) g), '[]'::jsonb),
    'people', coalesce((select jsonb_agg(jsonb_build_object('id', u.id, 'name', u.name) order by u.name)
                          from (select u.id, btrim(concat_ws(' ', u.first_name, u.last_name)) as name from public.user_profiles u
                                 where coalesce(btrim(u.first_name), '') <> ''
                                   and (u.approved or exists (select 1 from public.presence t where t.profile_id = u.id and t.presence = 'on_site'))
                                   and not exists (select 1 from public.presence t where t.profile_id = u.id and t.presence = 'test')
                                 order by exists (select 1 from public.presence t where t.profile_id = u.id and t.presence = 'on_site') desc, u.created_at desc limit 200) u), '[]'::jsonb),
    'open_tasks', coalesce((select jsonb_agg(jsonb_build_object('id', d.id, 'title', left(d.title, 160), 'status', d.status, 'due_date', d.due_date, 'who', d.who))
                              from (select d.*, (select first_name from public.user_profiles u where u.id = d.assignee_id) as who from public.deliverables d
                                     where d.status in ('backlog', 'in_progress', 'review') and not d.needs_review
                                     order by (d.assignee_id = p.user_id) desc nulls last, d.updated_at desc limit 120) d), '[]'::jsonb),
    -- What the last message saved, to undo; and what waits for their yes
    'last', coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'text', c.label) order by c.created_at, c.id) from public.whatsapp_captures c
                       where c.status = 'saved' and c.message_id = (select x.message_id from public.whatsapp_captures x where x.user_id = p.user_id and x.status = 'saved' and x.created_at > now() - interval '2 days' order by x.created_at desc limit 1)), '[]'::jsonb),
    'waiting', coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'text', c.label) order by c.created_at) from public.whatsapp_captures c
                          where c.user_id = p.user_id and c.status = 'confirm' and c.created_at > now() - interval '3 days'), '[]'::jsonb));
end;
$$;
revoke all on function public.whatsapp_team_open_asks(text) from public, anon, authenticated;
grant execute on function public.whatsapp_team_open_asks(text) to service_role;

create or replace function private.whatsapp_capture_place(p_user uuid, p_message uuid, i jsonb)
 returns uuid language plpgsql security definer set search_path to ''
as $$
declare
  k text := i->>'kind';
  t text := left(btrim(coalesce(i->>'text', '')), 2000);
  v_name text; v_who text; v_stamp text; v_label text; v_place text; v_link text; v_table text; v_id uuid; v_old jsonb; v_new jsonb;
  v_status text := 'saved';
  g public.data_gaps; d public.deliverables; pr public.user_profiles;
  v text; v_date date; v_diet text[]; v_out uuid;
  -- Shopping
  v_es boolean := i->>'lang' = 'es'; v_buyer uuid := nullif(i->>'buyer_id', '')::uuid; v_ids uuid[]; v_made uuid[] := '{}'; v_price numeric := nullif(i->>'price', '')::numeric; v_cur text;
begin
  if t = '' then raise exception 'nothing said'; end if;
  v_name := coalesce((select nullif(btrim(first_name), '') from public.user_profiles where id = p_user), 'Team');
  v_stamp := to_char(private.community_today(), 'FMDD Mon') || ', ' || v_name || ' on WhatsApp: ';
  if nullif(i->>'person_id', '') is not null then
    select * into pr from public.user_profiles where id = (i->>'person_id')::uuid;
    if pr.id is null then raise exception 'no such person'; end if;
    v_who := btrim(coalesce(nullif(btrim(pr.first_name), ''), pr.username));
  end if;

  if k = 'answer' then
    select * into g from public.data_gaps where id = (i->>'gap_id')::uuid for update;
    if g.id is null or g.status not in ('open', 'asked', 'check') then raise exception 'that gap is closed'; end if;
    -- The question that is out on WhatsApp is answered as such, so its own trigger fills it in and the next one follows
    if g.status = 'asked' and exists (select 1 from public.whatsapp_team_asks where id = g.ask_id and status = 'sent') then
      update public.whatsapp_team_asks set status = 'answered', answer = left(t, 4000), answer_summary = left(t, 500), answered_at = now() where id = g.ask_id;
    else
      perform private.data_gap_fill(g.id, t, t, p_user, 'whatsapp');
    end if;
    select * into g from public.data_gaps where id = g.id;
    v_table := 'data_gaps'; v_id := g.id; v_link := '/data-gaps';
    v_label := left(case g.kind when 'email' then g.about || '''s email' when 'phone' then g.about || '''s WhatsApp number' when 'diet' then 'what ' || g.about || ' eats'
                                when 'leaving' then g.about || '''s leaving date' when 'other' then 'answer about ' || g.about
                                when 'event_people' then 'number of people for ' || g.about when 'event_price' then 'price of ' || g.about else 'who leads ' || g.about end, 200);
    if g.status = 'open' then v_status := 'sorted'; v_place := 'asked again tomorrow';
    elsif g.status = 'check' then v_status := 'to_sort'; v_label := left(v_label || ' ("' || t || '")', 300);
    else v_place := 'portal'; end if;

  elsif k = 'task' then
    v := left(btrim(coalesce(nullif(i->>'title', ''), t)), 200);
    if length(v) < 2 then raise exception 'no title'; end if;
    insert into public.deliverables (title, status, assignee_id, due_date, source, needs_review, notes, created_by)
    values (v, 'backlog', pr.id, nullif(i->>'due_date', '')::date, 'agent', false, v_stamp || t, p_user) returning id into v_id;
    v_table := 'deliverables'; v_link := '/operations?task=' || v_id; v_place := 'Operations';
    v_label := left('task' || case when v_who is not null then ' for ' || v_who else '' end || ' "' || v || '"', 300);

  elsif k = 'task_update' then
    select * into d from public.deliverables where id = (i->>'task_id')::uuid for update;
    if d.id is null then raise exception 'no such task'; end if;
    v := nullif(i->>'status', '');
    if v is not null and v not in ('backlog', 'in_progress', 'review', 'done') then v := null; end if;
    v_date := nullif(i->>'due_date', '')::date;
    v_old := jsonb_build_object('status', d.status, 'due_date', d.due_date, 'progress', d.progress, 'assignee_id', d.assignee_id);
    v_new := jsonb_strip_nulls(jsonb_build_object('status', v, 'due_date', v_date, 'assignee_id', pr.id)) || jsonb_build_object('note', v_stamp || t);
    update public.deliverables set status = coalesce(v, status), due_date = coalesce(v_date, due_date), assignee_id = coalesce(pr.id, assignee_id),
           progress = case when v = 'done' then 1 else progress end, notes = concat_ws(chr(10) || chr(10), nullif(notes, ''), v_stamp || t) where id = d.id;
    v_table := 'deliverables'; v_id := d.id; v_link := '/operations?task=' || d.id; v_place := 'Operations';
    v_label := left('"' || d.title || '": ' || concat_ws(', ', case v when 'done' then 'done' when 'in_progress' then 'started' when 'review' then 'to check' when 'backlog' then 'back to do' end,
                    'due ' || to_char(v_date, 'FMDD Mon'), 'for ' || v_who, case when v is null and v_date is null and v_who is null then 'note added' end), 300);

  elsif k = 'brain' then
    v := case when i->>'note_kind' in ('fact', 'decision', 'lesson', 'risk', 'idea', 'question') then i->>'note_kind' else 'idea' end;
    insert into public.brain_notes (body, kind, source, sorted_at, created_by) values (t, v, 'person', now(), p_user) returning id into v_id;
    v_table := 'brain_notes'; v_link := '/brain'; v_place := 'the brain'; v_label := left(v || ' "' || left(t, 90) || case when length(t) > 90 then '…' else '' end || '"', 300);

  elsif k = 'feedback' then
    insert into public.bug_reports (user_id, kind, message, page) values (p_user, case when i->>'feedback_kind' = 'bug' then 'bug' else 'feature' end, t, 'WhatsApp') returning id into v_id;
    v_table := 'bug_reports'; v_link := '/admin/reports'; v_place := 'the hourly build'; v_label := left('portal feedback "' || left(t, 90) || case when length(t) > 90 then '…' else '' end || '"', 300);

  elsif k = 'correction' then
    if pr.id is null then raise exception 'whose details?'; end if;
    v := btrim(coalesce(i->>'value', ''));
    v_table := 'user_profiles'; v_id := pr.id; v_link := '/u/' || pr.username; v_place := 'their record';
    if i->>'field' in ('email', 'phone') then
      v := case i->>'field' when 'email' then private.gap_read_email(v) else private.gap_read_phone(v) end;
      if v is null then raise exception 'not a clear %', i->>'field'; end if;
      select jsonb_build_object('value', case i->>'field' when 'email' then c.email else c.phone end) into v_old from public.profile_contacts c where c.profile_id = pr.id;
      insert into public.profile_contacts as c (profile_id, email, phone, updated_by)
      values (pr.id, case when i->>'field' = 'email' then v end, case when i->>'field' = 'phone' then v end, p_user)
      on conflict (profile_id) do update set email = coalesce(excluded.email, c.email), phone = coalesce(excluded.phone, c.phone), updated_at = now(), updated_by = excluded.updated_by;
      v_new := jsonb_build_object('field', i->>'field', 'value', v);
    elsif i->>'field' = 'diet' then
      v_diet := private.gap_read_diet(v);
      if v_diet is null then raise exception 'not a clear diet'; end if;
      select jsonb_build_object('value', f.diet) into v_old from public.user_food f where f.user_id = pr.id;
      insert into public.user_food as f (user_id, diet) values (pr.id, v_diet) on conflict (user_id) do update set diet = excluded.diet, updated_at = now();
      v_new := jsonb_build_object('field', 'diet', 'value', v_diet);
    elsif i->>'field' = 'leaving' then
      v_date := coalesce(case when v ~ '^\d{4}-\d{2}-\d{2}$' then v::date end, private.gap_read_date(v, private.community_today()));
      -- With a stay, the date is part of a booking: for a person
      if v_date is null or v_date <= private.community_today() or exists (select 1 from public.stay_people sp join public.stays s on s.id = sp.stay_id where sp.profile_id = pr.id and s.check_out >= private.community_today()
           and s.stage in ('confirmed', 'deposit_paid', 'fully_paid', 'arriving', 'on_site')) then raise exception 'their stay has its own date'; end if;
      select jsonb_build_object('value', t2.ends_on) into v_old from public.presence t2 where t2.profile_id = pr.id and t2.presence = 'on_site';
      update public.presence set ends_on = v_date where profile_id = pr.id and presence = 'on_site';
      if not found then raise exception 'not marked on site'; end if;
      v_new := jsonb_build_object('field', 'leaving', 'value', v_date);
    elsif i->>'field' = 'name' and length(v) between 1 and 60 then
      v_old := jsonb_build_object('value', pr.first_name);
      update public.user_profiles set first_name = v where id = pr.id;
      v_new := jsonb_build_object('field', 'name', 'value', v);
    else raise exception 'nowhere to put %', i->>'field';
    end if;
    v_label := left(v_who || '''s ' || case i->>'field' when 'phone' then 'WhatsApp number' when 'leaving' then 'leaving date' else i->>'field' end || ': ' || case when i->>'field' = 'leaving' then to_char(v_date, 'FMDD Mon') else btrim(i->>'value') end, 300);

  elsif k in ('shop_add', 'shop_bought', 'shop_missing') then
    v_place := case when v_es then 'lista de compras' else 'Shopping' end; v_link := '/shopping'; v_table := 'supply_items';
    v_who := coalesce((select name from public.supply_buyers where id = v_buyer), v_name);
    perform set_config('supply.by', v_who, true);
    v := left(btrim(coalesce(i->>'title', '')), 120);
    v_cur := coalesce(nullif(i->>'currency', ''), (select currency from public.supply_settings where id));
    select coalesce(array_agg(x::uuid), '{}') into v_ids from jsonb_array_elements_text(case when jsonb_typeof(i->'item_ids') = 'array' then i->'item_ids' else '[]' end) x;
    if k = 'shop_add' then
      v_id := private.supply_add(v, i->>'quantity', null, null, (i->>'urgent')::boolean, null, p_user, v_who, 'whatsapp');
      v_label := case when v_es then 'agregado: ' else 'added ' end || v || coalesce(' (' || nullif(btrim(i->>'quantity'), '') || ')', '');
    elsif k = 'shop_missing' then
      perform private.supply_missing(v_ids);
      v_id := v_ids[1]; v_new := jsonb_build_object('items', v_ids);
      v_label := case when v_es then 'no había: ' else 'not available: ' end || (select string_agg(name, ', ' order by name) from public.supply_items where id = any (v_ids));
    elsif cardinality(v_ids) = 0 and v = '' then
      -- Only a total: for what was bought on that date and has no price yet
      if v_price is null then raise exception 'bought what?'; end if;
      v_id := private.supply_receipt(private.supply_current_trip(v_buyer), v_price, v_cur, null, p_user);
      v_table := 'supply_receipts'; v_new := jsonb_build_object('receipt', v_id);
      v_label := case when v_es then 'total de la compra: ' else 'shopping total: ' end || private.supply_money(v_price, v_cur);
    else
      if v <> '' then
        v_made := array[private.supply_add(v, i->>'quantity', null, null, false, null, p_user, v_who, 'whatsapp')]; v_ids := v_ids || v_made;
      end if;
      v_new := private.supply_buy(v_ids, v_price, v_cur, null, p_user, v_who, v_buyer, coalesce((i->>'receipt')::boolean, false)) || jsonb_build_object('made', v_made);
      v_id := (v_new->'items'->>0)::uuid;
      v_label := case when v_es then 'comprado: ' else 'bought ' end || (select string_agg(name, ', ' order by name) from public.supply_items where id::text in (select jsonb_array_elements_text(v_new->'items')))
        || coalesce(', ' || private.supply_money(v_price, v_cur), '');
    end if;
    v_label := left(v_label, 300);

  elsif k = 'needs_ok' then v_status := 'confirm'; v_label := left(t, 300);
  elsif k = 'passed_on' then v_status := 'sorted'; v_label := left(t, 300); v_place := 'guest services';
  else v_status := 'to_sort'; v_label := left(t, 300);
  end if;

  insert into public.whatsapp_captures (message_id, user_id, kind, said, label, place, link, status, made_table, made_id, old, new)
  values (p_message, p_user, k, t, v_label, v_place, v_link, v_status, v_table, v_id, v_old, v_new) returning id into v_out;
  return v_out;
end $$;
revoke all on function private.whatsapp_capture_place(uuid, uuid, jsonb) from public, anon, authenticated;

create or replace function private.whatsapp_capture_undo(p_id uuid, p_by uuid)
 returns void language plpgsql security definer set search_path to ''
as $$
declare c public.whatsapp_captures; o jsonb; n jsonb;
begin
  select * into c from public.whatsapp_captures where id = p_id and status = 'saved' for update;
  if c.id is null then raise exception 'Nothing to undo.' using errcode = 'P0001'; end if;
  o := c.old; n := c.new;
  if c.kind = 'answer' then perform public.data_gap_act(c.made_id, 'undo');
  elsif c.kind = 'task' then
    delete from public.deliverables where id = c.made_id and status = 'backlog';
    if not found and exists (select 1 from public.deliverables where id = c.made_id) then raise exception 'Someone already started that task, so it stays.' using errcode = 'P0001'; end if;
  elsif c.kind = 'task_update' then
    update public.deliverables d set
      status = case when n ? 'status' and d.status = n->>'status' then o->>'status' else d.status end,
      progress = case when n->>'status' = 'done' and d.status = 'done' then (o->>'progress')::numeric else d.progress end,
      due_date = case when n ? 'due_date' and d.due_date = (n->>'due_date')::date then (o->>'due_date')::date else d.due_date end,
      assignee_id = case when n ? 'assignee_id' and d.assignee_id = (n->>'assignee_id')::uuid then (o->>'assignee_id')::uuid else d.assignee_id end,
      notes = nullif(btrim(replace(coalesce(d.notes, ''), n->>'note', ''), E' \n'), '') where d.id = c.made_id;
  elsif c.kind = 'shop_add' then
    delete from public.supply_items where id = c.made_id and status = 'needed';
    if not found and exists (select 1 from public.supply_items where id = c.made_id and status = 'bought') then raise exception 'It''s already bought, so it stays.' using errcode = 'P0001'; end if;
  elsif c.kind = 'shop_missing' then
    update public.supply_items set missed = greatest(missed - 1, 0), not_before = null where id::text in (select jsonb_array_elements_text(n->'items')) and status = 'needed';
    perform private.supply_place();
  elsif c.kind = 'shop_bought' and n ? 'items' then
    perform private.supply_unbuy(array(select x::uuid from jsonb_array_elements_text(n->'items') x));
    delete from public.supply_items where status = 'needed' and id::text in (select jsonb_array_elements_text(n->'made'));
  elsif c.kind = 'shop_bought' then
    delete from public.supply_receipts where id = c.made_id;
  elsif c.kind = 'brain' then delete from public.brain_notes where id = c.made_id;
  elsif c.kind = 'feedback' then delete from public.bug_reports where id = c.made_id and status = 'new';
  elsif c.kind = 'correction' then
    case n->>'field'
      when 'email' then update public.profile_contacts set email = o->>'value', updated_at = now(), updated_by = p_by where profile_id = c.made_id and email = n->>'value';
      when 'phone' then update public.profile_contacts set phone = o->>'value', updated_at = now(), updated_by = p_by where profile_id = c.made_id and phone = n->>'value';
      when 'diet' then update public.user_food set diet = coalesce(array(select jsonb_array_elements_text(nullif(o->'value', 'null'::jsonb))), '{}'), updated_at = now() where user_id = c.made_id and to_jsonb(diet) = n->'value';
      when 'leaving' then update public.presence set ends_on = (o->>'value')::date where profile_id = c.made_id and ends_on = (n->>'value')::date;
      when 'name' then update public.user_profiles set first_name = o->>'value' where id = c.made_id and first_name = n->>'value';
    end case;
  end if;
  update public.whatsapp_captures set status = 'undone', decided_at = now(), decided_by = p_by where id = c.id;
end $$;
revoke all on function private.whatsapp_capture_undo(uuid, uuid) from public, anon, authenticated;

create or replace function public.whatsapp_anything_apply(p_phone text, p_message uuid, p_text text, p_items jsonb)
 returns jsonb language plpgsql security definer set search_path to ''
as $$
declare
  p public.whatsapp_team_people;
  b public.supply_buyers;
  es boolean := false;
  i jsonb; c public.whatsapp_captures; v_id uuid; v_why text;
  v_saved text[] := '{}'; v_sort text[] := '{}'; v_ask text[] := '{}'; v_undone text[] := '{}'; v_other text[] := '{}';
  v_can_undo boolean := false; v_reply text;
begin
  select * into p from public.whatsapp_team_people where phone = regexp_replace(coalesce(p_phone, ''), '\D', '', 'g') and anything;
  if p.user_id is null then
    -- Someone who shops: only the shopping list
    select * into b from public.supply_buyers where phone = regexp_replace(coalesce(p_phone, ''), '\D', '', 'g') and active;
    if b.id is null then raise exception 'Not a number that may say anything'; end if;
    es := b.language = 'es';
  end if;
  -- The website may hand the same message over twice
  if p_message is not null then
    perform pg_advisory_xact_lock(hashtext(p_message::text));
    if exists (select 1 from public.whatsapp_captures where message_id = p_message and kind <> 'missed') then return jsonb_build_object('reply', null, 'already', true); end if;
    delete from public.whatsapp_captures where message_id = p_message and kind = 'missed' and status = 'to_sort';
  end if;
  -- From here on it is this person acting: who made what, and what they may undo
  perform set_config('request.jwt.claim.sub', coalesce(p.user_id::text, b.user_id::text, ''), true);

  for i in select * from jsonb_array_elements(coalesce(p_items, '[]')) limit 20 loop
    -- Who is buying comes from the number, never from the message
    i := (i - 'buyer_id' - 'lang') || jsonb_strip_nulls(jsonb_build_object('buyer_id', b.id, 'lang', case when es then 'es' end));
    if b.id is not null and i->>'kind' not in ('undo', 'shop_add', 'shop_bought', 'shop_missing', 'passed_on') then i := jsonb_build_object('kind', 'unsorted', 'text', i->>'text'); end if;
    if i->>'kind' = 'undo' then
      begin
        select * into c from public.whatsapp_captures where id = (i->>'capture_id')::uuid and (user_id = p.user_id or buyer_id = b.id);
        perform private.whatsapp_capture_undo(c.id, p.user_id);
        v_undone := v_undone || c.label;
      exception when others then v_other := v_other || case when es then 'No se pudo deshacer.' else coalesce('Couldn''t undo ' || c.label || '.', 'Nothing to undo.') end;
      end;
    elsif i->>'kind' = 'confirm' then
      update public.whatsapp_captures set status = case when (i->>'yes')::boolean then 'to_sort' else 'dropped' end, label = case when (i->>'yes')::boolean then left('OK''d: ' || label, 300) else label end,
             decided_at = now(), decided_by = p.user_id where id = (i->>'capture_id')::uuid and user_id = p.user_id and status = 'confirm' returning * into c;
      if found then v_other := v_other || case when c.status = 'to_sort' then 'Noted your OK, it''s on the list to be done: ' || regexp_replace(c.label, '^OK''d: ', '') || '.' else 'Dropped: ' || c.label || '.' end; end if;
    else
      begin
        v_id := private.whatsapp_capture_place(p.user_id, p_message, i);
      exception when others then
        v_why := sqlerrm;
        raise warning 'whatsapp capture: %', v_why;
        insert into public.whatsapp_captures (message_id, user_id, kind, said, label, status)
        values (p_message, p.user_id, left(coalesce(nullif(i->>'kind', ''), 'unsorted'), 30), left(coalesce(nullif(btrim(i->>'text'), ''), nullif(btrim(p_text), ''), '(empty)'), 4000),
                left(coalesce(nullif(btrim(i->>'text'), ''), nullif(btrim(p_text), ''), '(empty)'), 300), 'to_sort') returning id into v_id;
      end;
      if b.id is not null then update public.whatsapp_captures set buyer_id = b.id where id = v_id; end if;
      select * into c from public.whatsapp_captures where id = v_id;
      if c.status = 'saved' then v_saved := v_saved || (c.label || ' (' || c.place || ')'); v_can_undo := true;
      elsif c.status = 'to_sort' then v_sort := v_sort || left(c.label, 100);
      elsif c.status = 'confirm' then v_ask := v_ask || c.label;
      elsif c.kind = 'answer' then v_other := v_other || (upper(left(c.label, 1)) || substr(c.label, 2) || ': I''ll ask again tomorrow.');
      end if;
    end if;
  end loop;

  v_reply := concat_ws(' ',
    'Saved: ' || nullif(array_to_string(v_saved, '; '), '') || '.',
    'Undone: ' || nullif(array_to_string(v_undone, '; '), '') || '.',
    nullif(array_to_string(v_other, ' '), ''),
    'Kept to sort by hand: ' || nullif(array_to_string(v_sort, '; '), '') || '.',
    'Not done yet. Reply yes to go ahead: ' || nullif(array_to_string(v_ask, '; '), '') || '.',
    case when v_can_undo then 'Say "undo" to take it back.' end);
  if es then
    v_reply := concat_ws(' ',
      'Listo: ' || nullif(array_to_string(v_saved, '; '), '') || '.',
      'Deshecho: ' || nullif(array_to_string(v_undone, '; '), '') || '.',
      nullif(array_to_string(v_other, ' '), ''),
      'Alguien del equipo lo revisa: ' || nullif(array_to_string(v_sort, '; '), '') || '.',
      case when v_can_undo then 'Escribe "deshacer" para corregirlo.' end);
  end if;
  return jsonb_build_object('reply', nullif(v_reply, ''));
end $$;
revoke all on function public.whatsapp_anything_apply(text, uuid, text, jsonb) from public, anon, authenticated;
grant execute on function public.whatsapp_anything_apply(text, uuid, text, jsonb) to service_role;

create or replace function private.whatsapp_captures_missed()
 returns integer language plpgsql security definer set search_path to ''
as $$
declare n int;
begin
  insert into public.whatsapp_captures (message_id, user_id, buyer_id, kind, said, label, status, created_at)
  select m.id, p.user_id, p.buyer_id, 'missed', left(x.t, 4000), left(x.t, 300), 'to_sort', m.created_at
    from (select t.phone, t.user_id, null::uuid as buyer_id, t.anything_since from public.whatsapp_team_people t where t.anything
          union all select y.phone, null, y.id, y.created_at from public.supply_buyers y
           where y.active and y.phone is not null and not exists (select 1 from public.whatsapp_team_people t where t.phone = y.phone)) p
    join public.whatsapp_messages m on regexp_replace(coalesce(m.contact_phone, ''), '\D', '', 'g') = p.phone
    cross join lateral (select coalesce(nullif(btrim(m.body), ''), '[' || coalesce(m.message_type, 'message') || ']') as t) x
   where m.direction = 'inbound' and coalesce(m.message_type, 'text') <> 'reaction'
     and m.created_at > greatest(coalesce(p.anything_since, now()), now() - interval '3 days') and m.created_at < now() - interval '3 minutes'
     and x.t !~* '^\W*(guest|end) test\M' and not private.whatsapp_guest_test(p.phone, m.created_at)
     and not exists (select 1 from public.whatsapp_captures c where c.message_id = m.id)
     -- A short, plain answer to the open question needs nothing more
     and not (length(x.t) <= 60 and exists (select 1 from public.whatsapp_team_asks a where a.phone = p.phone and a.topic = 'data_gap' and a.status = 'answered'
                and regexp_replace(a.answer, '^\W+', '') = regexp_replace(x.t, '^\W+', '') and a.answered_at between m.created_at and m.created_at + interval '10 minutes'));
  get diagnostics n = row_count;
  return n;
end $$;
revoke all on function private.whatsapp_captures_missed() from public, anon, authenticated;

-- ── The list, sent to the buyer ──────────────────────────────────────────────
create or replace function private.supply_send(p_trip uuid)
 returns void language plpgsql security definer set search_path to ''
as $$
declare t public.supply_trips; b public.supply_buyers; es boolean; v_list text; v_text text; v_lines text[];
begin
  select * into t from public.supply_trips where id = p_trip and status = 'planned' for update;
  select * into b from public.supply_buyers where id = t.buyer_id and active;
  if b.phone is null then raise exception 'Nobody with a WhatsApp number shops on that date yet.' using errcode = 'P0001'; end if;
  es := b.language = 'es';
  -- Numbered from 1 for this date
  select array_agg(x.k || '. ' || case when x.urgent then case when es then 'URGENTE: ' else 'URGENT: ' end else '' end || x.line order by x.k) into v_lines
    from (select row_number() over (order by o.n) as k, i.urgent, private.supply_line(i) as line from private.supply_order() o join public.supply_items i on i.id = o.id where o.trip_id = t.id) x;
  if v_lines is null then raise exception 'There''s nothing on the list for that date.' using errcode = 'P0001'; end if;
  v_text := case when es then 'Hola ' || b.name || '. Compras para el ' else 'Hi ' || b.name || '. Shopping for ' end || private.supply_date_text(t.on_date, b.language)
    || ', ' || to_char(t.from_time, 'HH24:MI') || '–' || to_char(t.to_time, 'HH24:MI') || ':';
  v_list := case when es then 'Responde con lo que compraste y cuánto costó, por ejemplo "1, 2 y 4, 12500". Si algo no había, dilo también.'
                         else 'Reply with what you bought and what it cost, for example "1, 2 and 4, 12500". Say so if something wasn''t there.' end;
  update public.supply_trips set sent_at = now() where id = t.id;
  perform private.whatsapp_team_queue(gen_random_uuid(), b.phone, left(v_text || chr(10) || array_to_string(v_lines, chr(10)) || chr(10) || v_list, 4000),
    -- Outside WhatsApp's 24 hours only the approved one-line template goes through: a long list is cut there
    'protopia_team_alert', 'en',
    array[case when length(array_to_string(v_lines, '; ')) > 700
               then v_text || ' ' || left(array_to_string(v_lines, '; '), 690) || case when es then '… (responde "lista" y te mandamos todo)' else '… (reply "list" for all of it)' end
               else v_text || ' ' || array_to_string(v_lines, '; ') || '. ' || v_list end]);
end $$;
revoke all on function private.supply_send(uuid) from public, anon, authenticated;

create or replace function public.supply_send_list(p_trip uuid)
 returns void language plpgsql security definer set search_path to ''
as $$ begin perform private.supply_need('team'); perform private.supply_send(p_trip); end $$;
revoke all on function public.supply_send_list(uuid) from public, anon;
grant execute on function public.supply_send_list(uuid) to authenticated;

-- Once the list is closed, between 7:00 and 20:00, once a date, and only when an admin turned it on
create or replace function private.supply_send_lists()
 returns integer language plpgsql security definer set search_path to ''
as $$
declare t record; n int := 0; tz text := private.supply_tz();
begin
  if not (select send_lists from public.supply_settings where id) or (now() at time zone tz)::time not between '07:00' and '20:00' then return 0; end if;
  for t in select x.id from public.supply_trips x join public.supply_buyers b on b.id = x.buyer_id and b.active and b.phone is not null
            where x.status = 'planned' and x.sent_at is null and x.closes_at <= now() and (x.on_date + x.to_time) at time zone tz > now()
              and exists (select 1 from public.supply_items i where i.trip_id = x.id and i.status = 'needed') loop
    begin perform private.supply_send(t.id); n := n + 1;
    exception when others then raise warning 'supply list: %', sqlerrm; end;
  end loop;
  return n;
end $$;
revoke all on function private.supply_send_lists() from public, anon, authenticated;

-- ── For the living brain, live pages and the clock ───────────────────────────
create or replace function private.brain_measure_shopping_priced()
 returns numeric language sql stable security definer set search_path to ''
as $$ select round(100.0 * count(*) filter (where cost is not null or receipt_id is not null) / nullif(count(*), 0)) from public.supply_items where status = 'bought' and bought_on > private.community_today() - 30 $$;
revoke all on function private.brain_measure_shopping_priced() from public, anon, authenticated;

do $$ declare t text; begin
  if to_regclass('public.brain_measures') is not null then
    insert into public.brain_measures (key, label, unit, better, admin_only, link, sort, hint)
    values ('shopping_priced', 'Shopping with a known price', '%', 'up', false, '/shopping', 210, 'Of everything bought in the last 30 days. Without prices the cost of a person a day is a guess.')
    on conflict (key) do update set label = excluded.label, unit = excluded.unit, better = excluded.better, link = excluded.link, sort = excluded.sort, hint = excluded.hint;
  end if;
  if to_regprocedure('private.watch_for_portal(text)') is not null then
    foreach t in array array['supply_items', 'supply_trips', 'supply_days', 'supply_receipts', 'supply_buyers', 'supply_settings'] loop perform private.watch_for_portal(t); end loop;
  end if;
end $$;

-- A first guess to change on the page: the playbook says one or two food runs a week
insert into public.supply_days (name, kind, weekdays, from_time, to_time, closes_hours, guess)
select 'Food run', 'run', '{2,5}', '09:00', '12:00', 15, true where not exists (select 1 from public.supply_days);
select private.supply_daily();

select cron.unschedule('protopia-supply-daily') where exists (select 1 from cron.job where jobname = 'protopia-supply-daily');
select cron.schedule('protopia-supply-daily', '5 6 * * *', 'select private.supply_daily()');
select cron.unschedule('protopia-supply-lists') where exists (select 1 from cron.job where jobname = 'protopia-supply-lists');
select cron.schedule('protopia-supply-lists', '*/10 * * * *', 'select private.supply_send_lists(); select private.supply_place()');

commit;
