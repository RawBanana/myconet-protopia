-- Protopia: the bulk list and the monthly stock count (Roux, 28 Dec 2026). Someone drives to the big shops about once a
-- month for the dry goods. Counting them shows how much gets used, and that makes the next list.
--
--   supply_staples   the dry goods we keep: unit and shop
--   supply_counts    how much was left of one on a day. One count a thing a day: counting again corrects it
--   supply_items     gets staple_id and qty_number ("10 kg" -> 10), so what was bought adds up, wherever it was bought; and
--                    bulk: it is on the bulk list and waits for a trip of kind 'bulk', not for the next food run
--
-- Used between two counts = left then + bought since - left now. The sums are in web/src/modules/shopping/bulk.ts.
-- Counting and filling in the list is for everyone in the community, like adding to the shopping list.
-- Nothing is sent to anyone. No real names or prices in here: the repo is public. Safe to run again.

begin;
set local lock_timeout = '5s';

create table if not exists public.supply_staples (
  id         uuid primary key default gen_random_uuid(),
  name       text not null check (length(btrim(name)) between 1 and 120),
  item_key   text generated always as (lower(regexp_replace(btrim(name), '\s+', ' ', 'g'))) stored,
  -- kg, L, jars. Empty: nobody said yet
  unit       text check (length(btrim(unit)) between 1 and 20),
  category   text not null default 'food' check (category in ('food', 'cleaning', 'house', 'building', 'garden', 'other')),
  store      text check (length(btrim(store)) between 1 and 60),
  active     boolean not null default true,
  created_by uuid references public.user_profiles(id) on delete set null,
  created_at timestamptz not null default now()
);
create unique index if not exists supply_staples_key on public.supply_staples (item_key) where active;

create table if not exists public.supply_counts (
  staple_id  uuid not null references public.supply_staples(id) on delete cascade,
  on_date    date not null,
  left_over  numeric(10, 2) not null check (left_over >= 0),
  by_user    uuid references public.user_profiles(id) on delete set null,
  updated_at timestamptz not null default now(),
  primary key (staple_id, on_date)
);

alter table public.supply_items add column if not exists staple_id uuid references public.supply_staples(id) on delete set null;
alter table public.supply_items add column if not exists qty_number numeric(12, 3);
alter table public.supply_items add column if not exists bulk boolean not null default false;
create index if not exists supply_items_staple on public.supply_items (staple_id) where staple_id is not null;

alter table public.supply_trips drop constraint if exists supply_trips_kind_check;
alter table public.supply_trips add constraint supply_trips_kind_check check (kind in ('delivery', 'run', 'bulk'));

do $$ declare t text; begin
  foreach t in array array['supply_staples', 'supply_counts'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant all on public.%I to service_role', t);
  end loop;
end $$;

-- ── "10 kg" as a number ──────────────────────────────────────────────────────
-- In the thing's own unit. Null when it can't be told ("two sacks")
create or replace function private.supply_unit(p text)
 returns text language sql immutable set search_path to ''
as $$
  select case when u in ('kg', 'kgs', 'kilo', 'kilos', 'kilogram', 'kilograms') then 'kg' when u in ('g', 'gr', 'gram', 'grams', 'gramos') then 'g'
              when u in ('l', 'lt', 'liter', 'liters', 'litre', 'litres', 'litro', 'litros') then 'l' when u = 'ml' then 'ml'
              -- jar and jars, box and boxes
              else regexp_replace(u, '(?<=(x|ch|sh|s))es$|s$', '') end
    from (select lower(btrim(coalesce(p, ''), ' .')) as u) x
$$;
create or replace function private.supply_number(p_qty text, p_unit text)
 returns numeric language sql immutable set search_path to ''
as $$
  select case when m is null then null when u in ('', own) then n when u = 'g' and own = 'kg' or u = 'ml' and own = 'l' then n / 1000 end
    from (select m, replace(m[1], ',', '.')::numeric as n, private.supply_unit(m[2]) as u, private.supply_unit(p_unit) as own
            from (select regexp_match(btrim(p_qty), '^(\d{1,6}(?:[.,]\d{1,3})?)\s*(\D*)$') as m) x) y
$$;
revoke all on function private.supply_unit(text), private.supply_number(text, text) from public, anon, authenticated;

-- Anything on the list or bought under a dry good's name belongs to it
create or replace function private.supply_item_staple()
 returns trigger language plpgsql security definer set search_path to ''
as $$
begin
  if not new.bulk then
    new.staple_id := (select s.id from public.supply_staples s where s.active and s.item_key = lower(regexp_replace(btrim(new.name), '\s+', ' ', 'g')));
  end if;
  new.qty_number := case when new.staple_id is not null then private.supply_number(new.qty, (select unit from public.supply_staples where id = new.staple_id)) end;
  return new;
end $$;
revoke all on function private.supply_item_staple() from public, anon, authenticated;
drop trigger if exists supply_item_staple on public.supply_items;
create trigger supply_item_staple before insert or update of name, qty on public.supply_items for each row execute function private.supply_item_staple();

-- ── Which date a thing goes on, and which date a purchase belongs to ─────────
create or replace function private.supply_place()
 returns void language sql security definer set search_path to ''
as $$
  update public.supply_items i set trip_id = n.id, pinned = i.pinned and n.id is not distinct from i.trip_id
    from public.supply_items j
    left join lateral (
      select t.id from public.supply_trips t
       where t.status = 'planned' and (t.on_date + t.to_time) at time zone private.supply_tz() > now()
         and t.on_date >= coalesce(j.not_before, t.on_date)
         -- What is on the bulk list waits for a bulk trip, the rest never goes on one (unless put there by hand)
         and ((t.kind = 'bulk') = j.bulk or (j.pinned and t.id = j.trip_id))
         and (cardinality(t.categories) = 0 or j.category = any (t.categories) or (j.pinned and t.id = j.trip_id))
         and (t.closes_at > now() or j.urgent or t.id = j.trip_id)
       order by (j.pinned and t.id = j.trip_id) desc, t.on_date, t.from_time, t.id limit 1) n on true
   where i.id = j.id and j.status = 'needed' and n.id is distinct from i.trip_id
$$;

create or replace function private.supply_current_trip(p_buyer uuid default null)
 returns uuid language sql stable security definer set search_path to ''
as $$
  select t.id from public.supply_trips t
   where t.status <> 'skipped' and t.kind <> 'bulk' and t.on_date between private.community_today() - 2 and private.community_today()
   order by (t.buyer_id is not distinct from p_buyer and p_buyer is not null) desc, t.on_date desc,
            abs(extract(epoch from ((t.on_date + t.from_time) at time zone private.supply_tz() - now()))) limit 1
$$;

create or replace function private.supply_buy(p_ids uuid[], p_amount numeric, p_currency text, p_trip uuid, p_by uuid, p_by_name text, p_buyer uuid default null, p_receipt boolean default false)
 returns jsonb language plpgsql security definer set search_path to ''
as $$
declare v_today date := private.community_today(); v_cur text; v_trip uuid; v_on date; v_receipt uuid; v_ids uuid[];
begin
  select array_agg(id) into v_ids from (select id from public.supply_items where id = any (p_ids) and status = 'needed' for update) x;
  if v_ids is null then raise exception 'Someone already marked that.' using errcode = 'P0001'; end if;
  if p_amount is not null and (p_amount <= 0 or p_amount > 99999999) then raise exception 'That price doesn''t look right.' using errcode = 'P0001'; end if;
  v_cur := coalesce(nullif(p_currency, ''), (select currency from public.supply_settings where id));
  v_trip := p_trip;
  if v_trip is null and not exists (select 1 from public.supply_items where id = any (v_ids) and not bulk) then
    -- All from the bulk list: the bulk trip of the last week, else the one ahead
    select t.id into v_trip from public.supply_trips t where t.kind = 'bulk' and t.status <> 'skipped' and t.on_date >= v_today - 6
     order by (t.on_date <= v_today) desc, abs(t.on_date - v_today) limit 1;
  end if;
  v_trip := coalesce(v_trip, private.supply_current_trip(p_buyer));
  v_on := least(coalesce((select on_date from public.supply_trips where id = v_trip), v_today), v_today);
  if p_amount is not null and (cardinality(v_ids) > 1 or p_receipt) then
    insert into public.supply_receipts (trip_id, on_date, amount, currency, created_by) values (v_trip, v_on, p_amount, v_cur, p_by) returning id into v_receipt;
  end if;
  update public.supply_items set status = 'bought', bought_on = v_on, bought_by = p_by, bought_name = coalesce(p_by_name, private.supply_name(p_by)), trip_id = v_trip, pinned = false,
         receipt_id = v_receipt, cost = case when v_receipt is null then p_amount end, currency = case when v_receipt is null and p_amount is not null then v_cur end, updated_at = now()
   where id = any (v_ids);
  return jsonb_build_object('items', to_jsonb(v_ids), 'receipt', v_receipt);
end $$;

-- ── The monthly task ─────────────────────────────────────────────────────────
-- Four weeks after the last count the kitchen gets one task; it closes itself once most things are counted
create or replace function private.supply_count_task()
 returns void language plpgsql security definer set search_path to ''
as $$
declare v_today date := private.community_today(); v_last date; v_first date;
begin
  select min(s.created_at)::date, (select max(c.on_date) from public.supply_counts c join public.supply_staples a on a.id = c.staple_id and a.active) into v_first, v_last
    from public.supply_staples s where s.active;
  if v_first is null or coalesce(v_last + 28, v_first + 28) > v_today
     or exists (select 1 from public.deliverables d where d.source_item = 'supply:count' and (d.status <> 'done' or d.created_at > now() - interval '21 days')) then return; end if;
  insert into public.deliverables (title, notes, circle, status, priority, due_date, source, source_item, created_by)
  values ('Count the dry goods', 'Shopping, then Bulk: write down what''s left of each thing, before new shopping is put away. The portal works out how much gets used and suggests what to buy. This task closes itself once most of it is counted.',
          (select slug from public.circles where slug = 'kitchen'), 'backlog', 'medium', v_today + 3, 'agent', 'supply:count', null);
end $$;
revoke all on function private.supply_count_task() from public, anon, authenticated;

create or replace function private.supply_daily()
 returns void language sql security definer set search_path to ''
as $$ select private.supply_book_ahead(); select private.supply_place(); select private.supply_count_task(); $$;
revoke all on function private.supply_daily() from public, anon, authenticated;

-- ── What the page reads ──────────────────────────────────────────────────────
-- The last 12 counts of each thing and what was bought since the first of them. No prices: everyone here may read it
create or replace function public.supply_bulk()
 returns jsonb language plpgsql stable security definer set search_path to ''
as $$
begin
  if private.supply_role() is null then return null; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', s.id, 'name', s.name, 'unit', s.unit, 'category', s.category, 'store', s.store, 'mine', s.created_by is not distinct from (select auth.uid()),
      'counts', coalesce(c.list, '[]'),
      'got', coalesce((select jsonb_agg(jsonb_build_object('on', i.bought_on, 'n', i.qty_number, 'qty', i.qty) order by i.bought_on) from public.supply_items i
                        where i.staple_id = s.id and i.status = 'bought' and i.bought_on >= c.since), '[]'),
      'buy', (select jsonb_build_object('id', i.id, 'n', i.qty_number, 'qty', i.qty) from public.supply_items i where i.staple_id = s.id and i.bulk and i.status = 'needed' order by i.created_at limit 1),
      'also', (select string_agg(coalesce(i.qty, 'some'), ', ' order by i.created_at) from public.supply_items i where i.staple_id = s.id and not i.bulk and i.status = 'needed')
    ) order by s.item_key)
    from public.supply_staples s left join lateral (
      select jsonb_agg(jsonb_build_object('on', x.on_date, 'left', x.left_over, 'by', private.supply_name(x.by_user)) order by x.on_date desc) as list, min(x.on_date) as since
        from (select * from public.supply_counts k where k.staple_id = s.id order by k.on_date desc limit 12) x) c on true
    where s.active), '[]');
end $$;
revoke all on function public.supply_bulk() from public, anon;
grant execute on function public.supply_bulk() to authenticated;

-- ── What the page writes ─────────────────────────────────────────────────────
-- { action: 'names', names: [], store }          new dry goods; ones already there only get the shop, if they have none
-- { action: 'save', rows: [{ id, left, buy, unit, store }] }   only what a row holds changes; null empties it
-- { action: 'rename', id, name } and { action: 'stop', id }    the team, or whoever added it
create or replace function public.supply_bulk_act(b jsonb)
 returns jsonb language plpgsql security definer set search_path to ''
as $$
declare a text := b->>'action'; me uuid := (select auth.uid()); v_today date := private.community_today(); x jsonb; s public.supply_staples; v_name text; v_n numeric; v_qty text;
begin
  perform private.supply_need('member');
  if a = 'names' then
    for v_name in select distinct on (lower(n)) n from (select left(regexp_replace(btrim(e), '\s+', ' ', 'g'), 120) as n from jsonb_array_elements_text(b->'names') e limit 100) q where n <> '' loop
      insert into public.supply_staples (name, category, store, created_by) values (v_name, private.supply_guess_category(v_name), nullif(left(btrim(coalesce(b->>'store', '')), 60), ''), me)
      on conflict (item_key) where active do update set store = coalesce(supply_staples.store, excluded.store) returning * into s;
      -- What was bought under that name before counts too
      update public.supply_items set qty = qty where item_key = s.item_key and not bulk and staple_id is distinct from s.id;
    end loop;
  elsif a = 'save' then
    for x in select e from jsonb_array_elements(b->'rows') e limit 300 loop
      select * into s from public.supply_staples where id = (x->>'id')::uuid and active for update;
      if s.id is null then continue; end if;
      if x ? 'store' then update public.supply_staples set store = nullif(left(btrim(coalesce(x->>'store', '')), 60), '') where id = s.id; end if;
      if x ? 'unit' then
        update public.supply_staples set unit = nullif(left(btrim(coalesce(x->>'unit', '')), 20), '') where id = s.id returning * into s;
        update public.supply_items set qty = case when bulk and status = 'needed' and qty_number is not null then trim_scale(qty_number) || coalesce(' ' || s.unit, '') else qty end where staple_id = s.id;
      end if;
      if x ? 'left' then
        v_n := (x->>'left')::numeric;
        if v_n is null then delete from public.supply_counts where staple_id = s.id and on_date = v_today;
        elsif v_n < 0 or v_n > 99999 then raise exception 'How much % is left?', s.name using errcode = 'P0001';
        else insert into public.supply_counts (staple_id, on_date, left_over, by_user) values (s.id, v_today, v_n, me)
             on conflict (staple_id, on_date) do update set left_over = excluded.left_over, by_user = excluded.by_user, updated_at = now();
        end if;
      end if;
      if x ? 'buy' then
        v_n := coalesce((x->>'buy')::numeric, 0);
        if v_n < 0 or v_n > 99999 then raise exception 'How much % should we buy?', s.name using errcode = 'P0001'; end if;
        v_qty := trim_scale(round(v_n, 2)) || coalesce(' ' || s.unit, '');
        if v_n = 0 then update public.supply_items set status = 'dropped', trip_id = null, updated_at = now() where staple_id = s.id and bulk and status = 'needed';
        else
          update public.supply_items set qty = v_qty, updated_at = now() where staple_id = s.id and bulk and status = 'needed';
          if not found then insert into public.supply_items (name, qty, category, asked_by, asked_name, staple_id, bulk) values (s.name, v_qty, s.category, me, private.supply_name(me), s.id, true); end if;
        end if;
      end if;
    end loop;
    perform private.supply_place();
    -- Most of it counted: the monthly task is done
    if (select count(distinct c.staple_id) >= 0.8 * (select count(*) from public.supply_staples where active)
          from public.supply_counts c join public.supply_staples k on k.id = c.staple_id and k.active where c.on_date >= v_today - 3) then
      update public.deliverables set status = 'done' where source_item = 'supply:count' and status <> 'done';
    end if;
  elsif a in ('rename', 'stop') then
    select * into s from public.supply_staples where id = (b->>'id')::uuid and active for update;
    if s.id is null then raise exception 'That isn''t on the bulk list any more.' using errcode = 'P0001'; end if;
    if s.created_by is distinct from me then perform private.supply_need('team'); end if;
    if a = 'stop' then
      update public.supply_items set status = 'dropped', trip_id = null, updated_at = now() where staple_id = s.id and bulk and status = 'needed';
      update public.supply_staples set active = false where id = s.id;
    else
      v_name := left(regexp_replace(btrim(coalesce(b->>'name', '')), '\s+', ' ', 'g'), 120);
      if v_name = '' then raise exception 'What is it called?' using errcode = 'P0001'; end if;
      if exists (select 1 from public.supply_staples o where o.active and o.id <> s.id and o.item_key = lower(v_name)) then raise exception '% is already on the bulk list.', v_name using errcode = 'P0001'; end if;
      update public.supply_staples set name = v_name where id = s.id;
      -- Everything of it so far goes along, or its use would be lost
      update public.supply_items set name = v_name where staple_id = s.id;
    end if;
  else raise exception 'Unknown action.' using errcode = 'P0001';
  end if;
  return '{"ok": true}';
end $$;
revoke all on function public.supply_bulk_act(jsonb) from public, anon;
grant execute on function public.supply_bulk_act(jsonb) to authenticated;

do $$ declare t text; begin
  if to_regprocedure('private.watch_for_portal(text)') is not null then
    foreach t in array array['supply_staples', 'supply_counts'] loop perform private.watch_for_portal(t); end loop;
  end if;
end $$;

-- To start with, the ones Roux named. Amounts and shops are for whoever knows the kitchen
insert into public.supply_staples (name) select n from unnest(array['Peanut butter', 'Oil', 'Sugar']) n where not exists (select 1 from public.supply_staples);
update public.supply_items set qty = qty where not bulk and staple_id is null and exists (select 1 from public.supply_staples s where s.active and s.item_key = supply_items.item_key);

commit;
