-- Protopia: several prices for one trip (Roux, 30 Dec 2026): one way, there and back, and other options such as more people or
-- at night. Each price is a row of its own under the same trip. What a return saves against two single trips is worked out
-- only when both prices are known, in one currency, for the same option.
-- No real names or prices in here: the repo is public. Safe to run again. Needs 20270506900000.
begin;
set local lock_timeout = '5s';

-- In a few words what makes this price different: "more than 4 people", "at night"
alter table public.driver_prices add column if not exists option text check (length(btrim(option)) between 1 and 80);
drop index if exists public.driver_prices_key;
create unique index if not exists driver_prices_option_key on public.driver_prices (what_key, lower(coalesce(driver, '')), coalesce(per, ''), lower(coalesce(option, '')));

create or replace function public.driver_prices_list()
 returns jsonb language plpgsql stable security definer set search_path to ''
as $$
begin
  if private.supply_role() is null then return null; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'what', p.what, 'kind', p.kind, 'driver', p.driver, 'amount', p.amount, 'currency', p.currency, 'per', p.per, 'option', p.option,
      'saves', case when p.per = 'return' then (select nullif(greatest(2 * o.amount - p.amount, 0), 0) from public.driver_prices o where o.what_key = p.what_key and o.per = 'one_way' and o.currency = p.currency
        and lower(coalesce(o.driver, '')) = lower(coalesce(p.driver, '')) and lower(coalesce(o.option, '')) = lower(coalesce(p.option, ''))) end,
      'note', p.note, 'asked_name', private.supply_name(p.asked_by), 'mine', p.asked_by is not distinct from (select auth.uid()), 'priced_on', p.priced_on) order by p.what_key)
    from public.driver_prices p), '[]');
end $$;

-- As before, and save takes option
create or replace function public.driver_prices_act(b jsonb)
 returns jsonb language plpgsql security definer set search_path to ''
as $$
declare a text := b->>'action'; me uuid := (select auth.uid()); p public.driver_prices; v_id uuid := nullif(b->>'id', '')::uuid; v_amount numeric := nullif(b->>'amount', '')::numeric;
  v_what text := left(regexp_replace(btrim(coalesce(b->>'what', '')), '\s+', ' ', 'g'), 120); v_driver text := nullif(left(btrim(coalesce(b->>'driver', '')), 60), ''); v_option text := nullif(left(regexp_replace(btrim(coalesce(b->>'option', '')), '\s+', ' ', 'g'), 80), '');
  v_note text := nullif(left(btrim(coalesce(b->>'note', '')), 500), '');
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
    if exists (select 1 from public.driver_prices o where o.what_key = lower(v_what) and lower(coalesce(o.driver, '')) = lower(coalesce(v_driver, '')) 
                 and coalesce(o.per, '') = coalesce(b->>'per', '') and lower(coalesce(o.option, '')) = lower(coalesce(v_option, '')) and o.id is distinct from v_id) then
      raise exception '% already has that price. Change that one, or say what is different about this one.', v_what using errcode = 'P0001';
    end if;
    if v_id is null then
      insert into public.driver_prices (what, kind, driver, amount, currency, per, option, note, asked_by, priced_by, priced_on)
      values (v_what, coalesce(nullif(b->>'kind', ''), 'trip'), v_driver, v_amount, case when v_amount is not null then b->>'currency' end, nullif(b->>'per', ''), v_option, v_note, me,
              case when v_amount is not null then me end, case when v_amount is not null then private.community_today() end) returning * into p;
    else
      update public.driver_prices set what = v_what, kind = coalesce(nullif(b->>'kind', ''), kind), driver = v_driver, amount = v_amount, currency = case when v_amount is not null then b->>'currency' end,
             per = nullif(b->>'per', ''), option = case when b ? 'option' then v_option else option end, note = v_note, priced_by = case when v_amount is not null then me end, priced_on = case when v_amount is not null then private.community_today() end, updated_at = now()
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

-- One price from WhatsApp or an AI app: changes the one that is meant, fills in an open one, or adds an option to the trip
drop function if exists private.hub_driver_set(text, numeric, text, text, text, text, text);
create or replace function private.hub_driver_set(p_what text, p_amount numeric, p_currency text, p_per text default null, p_option text default null, p_note text default null, p_kind text default null, p_driver text default null)
 returns text language plpgsql set search_path = '' as $$
declare v jsonb; m jsonb; r jsonb; t jsonb; v_option text := lower(nullif(regexp_replace(btrim(p_option), '\s+', ' ', 'g'), ''));
begin
  select coalesce(jsonb_agg(e), '[]') into v from jsonb_array_elements(coalesce(public.driver_prices_list(), '[]')) e
   where lower(e->>'what') = lower(regexp_replace(btrim(p_what), '\s+', ' ', 'g')) and (p_driver is null or e->>'driver' is null or lower(e->>'driver') = lower(btrim(p_driver)));
  if (select count(distinct lower(e->>'driver')) from jsonb_array_elements(v) e) > 1 then raise exception 'More than one driver has a price for that. Whose is it?'; end if;
  t := v->0;
  -- The ones that fit what was said; what wasn't said fits any
  select coalesce(jsonb_agg(e), '[]') into m from jsonb_array_elements(v) e
   where e->>'amount' is not null and (p_per is null or e->>'per' = p_per) and (lower(coalesce(e->>'option', '')) = coalesce(v_option, '') or v_option is null and p_per is null);
  if jsonb_array_length(m) > 1 then raise exception 'There are several prices for that. Which one: %?', (select string_agg(concat_ws(', ', replace(e->>'per', '_', ' '), e->>'option', case when e->>'per' is null and e->>'option' is null then 'the plain one' end), '; ') from jsonb_array_elements(m) e); end if;
  r := coalesce(m->0, (select e from jsonb_array_elements(v) e where e->>'amount' is null limit 1));
  perform public.driver_prices_act(jsonb_build_object('action', 'save', 'id', r->>'id', 'what', coalesce(t->>'what', p_what), 'kind', coalesce(p_kind, t->>'kind', 'trip'), 'driver', coalesce(p_driver, r->>'driver', t->>'driver'),
    'amount', p_amount, 'currency', p_currency, 'per', coalesce(p_per, r->>'per'), 'option', coalesce(p_option, r->>'option'), 'note', coalesce(p_note, r->>'note')));
  return 'saved';
end $$;
revoke all on function private.hub_driver_set(text, numeric, text, text, text, text, text, text) from public, anon;
grant execute on function private.hub_driver_set(text, numeric, text, text, text, text, text, text) to authenticated, service_role;

update private.hub_actions set about = 'what our driver charges: trips (airport, bus station, towns), going to the shop, fetching things. One trip can have several prices: per says what the amount pays for (one_way, return = there and back, person, hour, errand), option what is different about it. Name every one that fits the question. saves is what a return costs less than two single trips; mention it. No amount means nobody knows the price yet: say that. Never guess a price, double a single one or make up a deal' where name = 'driver_prices';
update private.hub_actions set about = 'fill in or change one price of the driver, exactly as told; call it once for each price. p_currency CRC or USD; p_per one_way, return (there and back), person, hour or errand, only if they said it; p_option in a few words what is different about this price (more than 4 people, at night); p_note for anything else, such as a deal in words' where name = 'driver_price_set';

commit;
