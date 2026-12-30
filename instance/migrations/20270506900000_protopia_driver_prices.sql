-- Protopia: what our driver charges (Roux, 30 Dec 2026): trips, going to the shop, fetching things.
--
--   driver_prices   one row for each trip or errand. No amount yet = someone asked and nobody filled it in
--
-- Everyone here reads it and may ask for a price that is missing; the team that shops fills in and changes prices.
-- Read and changed only through driver_prices_list() and driver_prices_act(). The same three things are on WhatsApp and in
-- the AI chat through the central tools. Nothing is sent to the driver.
-- No real names or prices in here: the repo is public. Safe to run again. Needs 20270304900000 and 20270422900000.
begin;
set local lock_timeout = '5s';

create table if not exists public.driver_prices (
  id           uuid primary key default gen_random_uuid(),
  what         text not null check (length(btrim(what)) between 1 and 120),
  what_key     text generated always as (lower(regexp_replace(btrim(what), '\s+', ' ', 'g'))) stored,
  kind         text not null default 'trip' check (kind in ('trip', 'shop', 'fetch')),
  driver       text check (length(btrim(driver)) between 1 and 60),
  amount       numeric(12, 2) check (amount > 0),
  currency     text check (currency in ('CRC', 'USD')),
  -- What the amount pays for. Empty: nobody said
  per          text check (per in ('one_way', 'return', 'person', 'hour', 'errand')),
  note         text check (length(note) <= 500),
  asked_by     uuid references public.user_profiles(id) on delete set null,
  priced_by    uuid references public.user_profiles(id) on delete set null,
  priced_on    date,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  check ((amount is null) = (currency is null))
);
create unique index if not exists driver_prices_key on public.driver_prices (what_key, lower(coalesce(driver, '')));
alter table public.driver_prices enable row level security;
revoke all on public.driver_prices from anon, authenticated;
grant all on public.driver_prices to service_role;

-- ── What the page reads ──────────────────────────────────────────────────────
create or replace function public.driver_prices_list()
 returns jsonb language plpgsql stable security definer set search_path to ''
as $$
begin
  if private.supply_role() is null then return null; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'what', p.what, 'kind', p.kind, 'driver', p.driver, 'amount', p.amount, 'currency', p.currency, 'per', p.per,
      'note', p.note, 'asked_name', private.supply_name(p.asked_by), 'mine', p.asked_by is not distinct from (select auth.uid()), 'priced_on', p.priced_on) order by p.what_key)
    from public.driver_prices p), '[]');
end $$;
revoke all on function public.driver_prices_list() from public, anon;
grant execute on function public.driver_prices_list() to authenticated;

-- ── What the page writes ─────────────────────────────────────────────────────
-- { action: 'ask', what, kind, note }                                       anyone here
-- { action: 'save', id?, what, kind, driver, amount, currency, per, note }  the team; without amount it is open again
-- { action: 'remove', id }                                                  the team, or who asked while it has no price
create or replace function public.driver_prices_act(b jsonb)
 returns jsonb language plpgsql security definer set search_path to ''
as $$
declare a text := b->>'action'; me uuid := (select auth.uid()); p public.driver_prices; v_id uuid := nullif(b->>'id', '')::uuid; v_amount numeric := nullif(b->>'amount', '')::numeric;
  v_what text := left(regexp_replace(btrim(coalesce(b->>'what', '')), '\s+', ' ', 'g'), 120); v_driver text := nullif(left(btrim(coalesce(b->>'driver', '')), 60), ''); v_note text := nullif(left(btrim(coalesce(b->>'note', '')), 500), '');
begin
  perform private.supply_need('member');
  if a in ('ask', 'save') and v_what = '' then raise exception 'Which trip or errand?' using errcode = 'P0001'; end if;
  if a = 'ask' then
    select * into p from public.driver_prices where what_key = lower(v_what) order by amount is null limit 1;
    if p.amount is not null then raise exception 'There is already a price for that.' using errcode = 'P0001'; end if;
    if p.id is null then
      if (select count(*) from public.driver_prices where asked_by = me and amount is null and created_at > now() - interval '1 day') >= 20 then raise exception 'That is a lot for one day. Please ask the team in person.' using errcode = 'P0001'; end if;
      insert into public.driver_prices (what, kind, note, asked_by) values (v_what, coalesce(nullif(b->>'kind', ''), 'trip'), v_note, me) returning * into p;
    end if;
  elsif a = 'save' then
    perform private.supply_need('team');
    if v_amount is not null and (v_amount <= 0 or v_amount > 99999999) then raise exception 'That price doesn''t look right.' using errcode = 'P0001'; end if;
    if v_amount is not null and coalesce(b->>'currency', '') not in ('CRC', 'USD') then raise exception 'Colones or dollars?' using errcode = 'P0001'; end if;
    if exists (select 1 from public.driver_prices o where o.what_key = lower(v_what) and lower(coalesce(o.driver, '')) = lower(coalesce(v_driver, '')) and o.id is distinct from v_id) then
      raise exception '% is already on the list. Change that one.', v_what using errcode = 'P0001';
    end if;
    if v_id is null then
      insert into public.driver_prices (what, kind, driver, amount, currency, per, note, asked_by, priced_by, priced_on)
      values (v_what, coalesce(nullif(b->>'kind', ''), 'trip'), v_driver, v_amount, case when v_amount is not null then b->>'currency' end, nullif(b->>'per', ''), v_note, me,
              case when v_amount is not null then me end, case when v_amount is not null then private.community_today() end) returning * into p;
    else
      update public.driver_prices set what = v_what, kind = coalesce(nullif(b->>'kind', ''), kind), driver = v_driver, amount = v_amount, currency = case when v_amount is not null then b->>'currency' end,
             per = nullif(b->>'per', ''), note = v_note, priced_by = case when v_amount is not null then me end, priced_on = case when v_amount is not null then private.community_today() end, updated_at = now()
       where id = v_id returning * into p;
      if p.id is null then raise exception 'That isn''t on the list any more.' using errcode = 'P0001'; end if;
    end if;
  elsif a = 'remove' then
    select * into p from public.driver_prices where id = v_id for update;
    if p.id is null then raise exception 'That isn''t on the list any more.' using errcode = 'P0001'; end if;
    if p.amount is not null or p.asked_by is distinct from me then perform private.supply_need('team'); end if;
    delete from public.driver_prices where id = v_id;
  else raise exception 'Unknown action.' using errcode = 'P0001';
  end if;
  return jsonb_build_object('ok', true, 'id', p.id);
end $$;
revoke all on function public.driver_prices_act(jsonb) from public, anon;
grant execute on function public.driver_prices_act(jsonb) to authenticated;

-- ── The same on WhatsApp and in AI apps ──────────────────────────────────────
-- Named arguments, so that what was done reads as a sentence. Each checks who is asking
create or replace function private.hub_driver_ask(p_what text, p_kind text default 'trip', p_note text default null) returns text language plpgsql set search_path = '' as $$
begin perform public.driver_prices_act(jsonb_build_object('action', 'ask', 'what', p_what, 'kind', p_kind, 'note', p_note)); return 'on the list, for the team to find out'; end $$;
-- Fills in or changes one price; what is left out stays as it was
create or replace function private.hub_driver_set(p_what text, p_amount numeric, p_currency text, p_per text default null, p_note text default null, p_kind text default null, p_driver text default null)
 returns text language plpgsql set search_path = '' as $$
declare r jsonb; n int;
begin
  select count(*), (jsonb_agg(e))->0 into n, r from jsonb_array_elements(coalesce(public.driver_prices_list(), '[]')) e
   where lower(e->>'what') = lower(regexp_replace(btrim(p_what), '\s+', ' ', 'g')) and (p_driver is null or e->>'driver' is null or lower(e->>'driver') = lower(btrim(p_driver)));
  if n > 1 then raise exception 'More than one driver has a price for that. Whose is it?'; end if;
  perform public.driver_prices_act(jsonb_build_object('action', 'save', 'id', r->>'id', 'what', coalesce(r->>'what', p_what), 'kind', coalesce(p_kind, r->>'kind', 'trip'), 'driver', coalesce(p_driver, r->>'driver'),
    'amount', p_amount, 'currency', p_currency, 'per', coalesce(p_per, r->>'per'), 'note', coalesce(p_note, r->>'note')));
  return 'saved';
end $$;
revoke all on function private.hub_driver_ask(text, text, text), private.hub_driver_set(text, numeric, text, text, text, text, text) from public, anon;
grant execute on function private.hub_driver_ask(text, text, text), private.hub_driver_set(text, numeric, text, text, text, text, text) to authenticated, service_role;

insert into private.hub_actions (name, fn, about, looks, ask, after) values
 ('driver_prices', 'public.driver_prices_list', 'what our driver charges: trips (airport, bus station, towns), going to the shop, fetching things. per says what the amount pays for. No amount means nobody knows the price yet: say that, never guess one', true, false, null),
 ('driver_price_ask', 'private.hub_driver_ask', 'put a trip or errand without a known price on the list, for the team to find out. p_kind trip, shop or fetch. Only when it isn''t in driver_prices yet', false, false, 'The team sees it in Shopping, Driver.'),
 ('driver_price_set', 'private.hub_driver_set', 'fill in or change what the driver charges, exactly as told. p_currency CRC or USD; p_per one_way, return, person, hour or errand, only if they said it', false, false, null)
on conflict (name) do update set fn = excluded.fn, about = excluded.about, looks = excluded.looks, ask = excluded.ask, after = excluded.after;
update private.hub_actions set who = 'member' where name in ('driver_prices', 'driver_price_ask', 'driver_price_set');

do $$ begin
  if to_regprocedure('private.watch_for_portal(text)') is not null then perform private.watch_for_portal('driver_prices'); end if;
end $$;

commit;
