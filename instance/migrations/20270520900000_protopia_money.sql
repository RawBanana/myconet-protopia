-- Money in and out, month by month, with the months ahead.
-- * public.money_now(): every amount the Money page adds up, and what it can't know. Admins only.
-- * public.money_act(): what an admin enters: money in or out that no other page has, a monthly target, the colones for a dollar,
--   and the day a payment for a stay really came in.
-- Read from where it already is, never copied: payments for stays, paid laundry, what shopping cost, what accounts cost.
-- Nothing is worked out: a stay with no agreed total is counted as unknown, never given a price.
-- No real names or amounts in this file: the repo is public. Needs 20270304900000, 20270331900000 and 20270407900000.
-- Safe to run again.
begin;
set local lock_timeout = '5s';

create table if not exists public.money_entries (
  id         uuid primary key default gen_random_uuid(),
  dir        text not null check (dir in ('in', 'out')),
  what       text not null check (length(btrim(what)) between 1 and 120),
  category   text not null check (category in ('stays', 'events', 'food', 'wages', 'land', 'utilities', 'building', 'transport', 'marketing', 'software', 'fees', 'refund', 'grant', 'sales', 'other')),
  amount     numeric(12, 2) not null check (amount > 0),
  currency   text not null default 'USD' check (currency in ('USD', 'CRC')),
  -- The day it came in or went out, or is expected to. Every month: the first time
  on_date    date not null check (on_date between '2020-01-01' and '2100-01-01'),
  monthly    boolean not null default false,
  -- The last day it may still come, for one that stopped
  until      date check (until >= on_date),
  note       text check (length(note) <= 500),
  created_by uuid references public.user_profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  -- Taken out: kept, and never counted
  removed_at timestamptz,
  check (until is null or monthly)
);
create index if not exists money_entries_on on public.money_entries (on_date) where removed_at is null;
create index if not exists money_entries_created_by on public.money_entries (created_by);

-- A target counts from its month until the next one. Empty: no target from then on
create table if not exists public.money_targets (
  month      date primary key check (extract(day from month) = 1),
  amount     numeric(12, 2) check (amount > 0),
  updated_by uuid references public.user_profiles(id) on delete set null,
  updated_at timestamptz not null default now()
);
create index if not exists money_targets_updated_by on public.money_targets (updated_by);

alter table public.money_entries enable row level security;
alter table public.money_targets enable row level security;
-- Nobody reads or writes them directly: the two functions below decide
revoke all on public.money_entries, public.money_targets from public, anon, authenticated;
grant all on public.money_entries, public.money_targets to service_role;

-- When a payment was put in the portal isn't always when the money came
alter table public.stay_payments add column if not exists paid_on date;
comment on column public.stay_payments.paid_on is 'The day the money came in, when someone said so. Empty: the day it was claimed, seen in Wise or recorded';

create or replace function private.money_admin() returns void language plpgsql stable security definer set search_path = '' as $$
begin
  if not coalesce((select private.stays_admin()), false) then raise exception 'Only admins see the money.' using errcode = '42501'; end if;
end $$;
revoke all on function private.money_admin() from public, anon, authenticated;

create or replace function public.money_now() returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_today date := private.community_today(); v_from date := (date_trunc('month', v_today) - interval '12 months')::date;
  v_tz text := coalesce((select time_zone from public.community_settings where id), 'UTC');
  v_lines jsonb; v_repeats jsonb; v_stays jsonb; v_check jsonb; v_shop jsonb;
begin
  perform private.money_admin();

  -- What came in and went out, once each
  with lines as (
    select 'stay' as kind, y.id::text as id, 'in' as dir, 'stays' as category, y.amount, y.currency,
           coalesce(y.paid_on, (coalesce(y.wise_seen_at, y.claimed_at, y.checked_at) at time zone v_tz)::date) as on_date,
           -- Only the day it was written down is known
           y.paid_on is null and y.wise_seen_at is null and y.claimed_at is null as day_unsure,
           left(coalesce(nullif(btrim(concat_ws(' ', p.first_name, p.last_name)), ''), s.ref), 160) as what, null::text as note, y.stay_id::text as ref
      from public.stay_payments y join public.stays s on s.id = y.stay_id
      left join lateral (select b.* from public.stay_people b where b.stay_id = s.id order by b.is_booker desc, b.sort_order limit 1) p on true
     where y.checked_at is not null and y.amount > 0
       and not exists (select 1 from public.presence t where t.profile_id = p.profile_id and t.presence = 'test')
    union all
    select 'laundry', to_char(l.d, 'YYYY-MM-DD'), 'in', 'laundry', l.amount, l.currency, l.d, false, '', null, null
      from (select (coalesce(r.paid_at, r.updated_at) at time zone v_tz)::date as d, r.currency, sum(r.amount) as amount
              from public.laundry_requests r where r.status = 'paid' and r.amount > 0 group by 1, 2) l
    union all
    -- A receipt covers the things on it; a thing bought without one has its own price
    select 'shopping', to_char(x.d, 'YYYY-MM-DD'), 'out', 'shopping', sum(x.amount), x.currency, x.d, false, '', null, null
      from (select c.on_date as d, c.amount, c.currency from public.supply_receipts c
            union all select i.bought_on, i.cost, i.currency from public.supply_items i where i.status = 'bought' and i.cost > 0 and i.receipt_id is null) x
     group by x.d, x.currency
    union all
    select 'account', a.id::text, 'out', 'software', a.cost, a.currency, coalesce(a.renews_on, (a.created_at at time zone v_tz)::date), false, a.name, null, null
      from public.shared_accounts a where a.cost > 0 and a.cost_every = 'once' and a.status <> 'planned'
    union all
    select 'entry', e.id::text, e.dir, e.category, e.amount, e.currency, e.on_date, false, e.what, e.note, null
      from public.money_entries e where e.removed_at is null and not e.monthly
  )
  select coalesce(jsonb_agg(to_jsonb(l) order by l.on_date desc, l.amount desc), '[]') into v_lines from lines l where l.on_date >= v_from;

  -- What comes back every month or year: the page counts each time
  select coalesce(jsonb_agg(to_jsonb(r) order by r.amount desc), '[]') into v_repeats from (
    select 'entry' as kind, e.id::text as id, e.dir, e.category, e.what, e.amount, e.currency, e.on_date, e.until, 'month' as every, e.note
      from public.money_entries e where e.removed_at is null and e.monthly and coalesce(e.until, v_today) >= v_from
    union all
    select 'account', a.id::text, 'out', 'software', a.name, a.cost, a.currency,
           case when a.cost_every = 'year' then a.renews_on else coalesce(a.renews_on, (a.created_at at time zone v_tz)::date) end, null, a.cost_every, null
      from public.shared_accounts a where a.cost > 0 and a.status = 'active' and (a.cost_every = 'month' or a.cost_every = 'year' and a.renews_on is not null)) r;

  -- Each stay that was or will be paid for: what was agreed and is still open, or why that isn't known
  with s as (
    select st.id, st.stage, st.check_in, st.check_out, st.currency, st.total_amount, left(coalesce(nullif(btrim(concat_ws(' ', p.first_name, p.last_name)), ''), st.ref), 160) as who,
           o.owed,
           case when st.booked_before then 'elsewhere'
                when st.total_amount is null then 'no_price'
                when st.price_unsure is not null then 'unsure'
                when st.dates_pending_since is not null or st.check_in is null then 'no_dates'
                -- Part was paid in another currency: what is left can't be added up
                when exists (select 1 from public.stay_payments y where y.stay_id = st.id and y.checked_at is not null and y.currency <> st.currency)
                  or exists (select 1 from public.stay_charges h where h.stay_id = st.id and h.currency <> st.currency) then 'mixed'
                else 'agreed' end as state
      from public.stays st cross join lateral private.stay_owed(st.id) o
      left join lateral (select b.* from public.stay_people b where b.stay_id = st.id order by b.is_booker desc, b.sort_order limit 1) p on true
     where st.stage in ('confirmed', 'deposit_paid', 'fully_paid', 'arriving', 'on_site', 'left')
       and (st.check_out is null or st.check_out >= v_from) and not st.ongoing
       and not exists (select 1 from public.presence t where t.profile_id = p.profile_id and t.presence = 'test')
       -- The core team and staff don't pay to be here
       and not exists (select 1 from public.stay_staff f join public.stays x on x.id = f.stay_id left join public.stay_people xp on xp.stay_id = x.id
                        where f.guest_type in ('team', 'staff') and (x.id = st.id or xp.profile_id = p.profile_id) and x.stage <> 'not_coming')
       and coalesce((select h.stay_type from public.schedule_people h where h.profile_id = p.profile_id), '') not in ('team', 'staff')
  )
  select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'who', s.who, 'stage', s.stage, 'check_in', s.check_in, 'currency', s.currency, 'state', s.state,
           'owed', case when s.state = 'agreed' then s.owed end) order by s.check_in nulls last, s.who), '[]')
    into v_stays from s where s.state <> 'agreed' or s.owed > 0;

  -- Said to be paid, or come in with no stay found: not counted until someone looks
  select jsonb_build_object(
    'claimed', (select count(*) from public.stay_payments y join public.stays s on s.id = y.stay_id where y.checked_at is null and y.amount > 0),
    'unmatched', (select count(*) from public.stay_incoming_payments i where i.stay_id is null and i.set_aside_at is null)) into v_check;
  select jsonb_build_object(
    'bought', count(*), 'unpriced', count(*) filter (where i.cost is null and i.receipt_id is null)) into v_shop
    from public.supply_items i where i.status = 'bought' and i.bought_on >= v_today - 30;

  return jsonb_build_object('today', v_today, 'lines', v_lines, 'repeats', v_repeats, 'stays', v_stays, 'to_check', v_check, 'shopping', v_shop,
    'rate', (select crc_per_usd from public.supply_settings where id),
    'accounts_unpriced', (select count(*) from public.shared_accounts a where a.status = 'active' and a.cost is null and a.cost_every <> 'free'),
    'targets', (select coalesce(jsonb_agg(jsonb_build_object('month', t.month, 'amount', t.amount) order by t.month), '[]') from public.money_targets t));
end $$;
revoke all on function public.money_now() from public, anon;
grant execute on function public.money_now() to authenticated;

-- p.action: save (new, or p.id) · remove · restore · target · rate · paid_on
create or replace function public.money_act(p jsonb) returns jsonb language plpgsql security definer set search_path = '' as $$
declare a text := p->>'action'; me uuid := (select auth.uid()); v_id uuid := nullif(p->>'id', '')::uuid; v_monthly boolean := coalesce((p->>'monthly')::boolean, false); v_month date; v_amount numeric := nullif(p->>'amount', '')::numeric;
begin
  perform private.money_admin();
  if a = 'save' then
    if v_id is null then
      insert into public.money_entries (dir, what, category, amount, currency, on_date, monthly, until, note, created_by)
      values (p->>'dir', btrim(p->>'what'), p->>'category', v_amount, coalesce(nullif(p->>'currency', ''), 'USD'), (p->>'on_date')::date, v_monthly,
        case when v_monthly then nullif(p->>'until', '')::date end, nullif(btrim(p->>'note'), ''), me) returning id into v_id;
    else
      update public.money_entries set dir = p->>'dir', what = btrim(p->>'what'), category = p->>'category', amount = v_amount, currency = coalesce(nullif(p->>'currency', ''), currency), on_date = (p->>'on_date')::date,
        monthly = v_monthly, until = case when v_monthly then nullif(p->>'until', '')::date end, note = nullif(btrim(p->>'note'), ''), updated_at = now() where id = v_id and removed_at is null;
      if not found then raise exception 'That was taken out in the meantime.' using errcode = 'P0001'; end if;
    end if;
    return jsonb_build_object('id', v_id);
  elsif a in ('remove', 'restore') then
    update public.money_entries set removed_at = case when a = 'remove' then now() end, updated_at = now() where id = v_id;
    if not found then raise exception 'That isn''t here any more.' using errcode = 'P0001'; end if;
  elsif a = 'target' then
    v_month := date_trunc('month', (p->>'month')::date)::date;
    if v_month is null then raise exception 'Say from which month.' using errcode = 'P0001'; end if;
    insert into public.money_targets (month, amount, updated_by) values (v_month, v_amount, me)
      on conflict (month) do update set amount = excluded.amount, updated_by = excluded.updated_by, updated_at = now();
  elsif a = 'rate' then
    if v_amount is not null and v_amount not between 50 and 5000 then raise exception 'Colones for one dollar: a number like 500.' using errcode = 'P0001'; end if;
    update public.supply_settings set crc_per_usd = v_amount, updated_at = now() where id;
  elsif a = 'paid_on' then
    if nullif(p->>'on', '')::date > private.community_today() then raise exception 'That day is still to come.' using errcode = 'P0001'; end if;
    update public.stay_payments set paid_on = nullif(p->>'on', '')::date where id = v_id and checked_at is not null;
    if not found then raise exception 'That payment isn''t here any more.' using errcode = 'P0001'; end if;
  else raise exception 'Unknown action.' using errcode = 'P0001';
  end if;
  return '{"ok": true}';
end $$;
revoke all on function public.money_act(jsonb) from public, anon;
grant execute on function public.money_act(jsonb) to authenticated;

select private.watch_for_portal('money_entries'), private.watch_for_portal('money_targets');
commit;
