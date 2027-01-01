-- Money (instance/migrations/20270520900000_protopia_money.sql): every amount once, what isn't known is said and never priced, and
-- only admins see or change it. Needs the community's migrations. Made-up people and amounts only.
\set ON_ERROR_STOP 1
begin;
create schema tests; create table tests.r (n serial, label text, pass boolean, got text); grant usage, create on schema tests to public; grant all on tests.r to public; grant usage on sequence tests.r_n_seq to public;
create function tests.ok(label text, pass boolean, got text default null) returns void language sql as $$ insert into tests.r (label, pass, got) values (label, coalesce(pass, false), left(got, 600)) $$;
create function tests.try(q text) returns text language plpgsql volatile as $$ declare r text; begin execute q into r; return coalesce(r, 'null'); exception when others then return 'ERROR ' || sqlerrm; end $$;
create function tests.be(u text) returns void language sql as $$ select set_config('request.jwt.claims', json_build_object('sub', '00000000-0000-0000-0000-00000000000' || u, 'role', 'authenticated')::text, true), set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000' || u, true) $$;
create function tests.id(n int) returns uuid language sql immutable as $$ select ('00000000-0000-0000-0001-' || lpad(n::text, 12, '0'))::uuid $$;
create function tests.stay(p_n int, p_name text, p_in int, p_out int, p_stage text, p_total numeric, p_before boolean default false) returns void language plpgsql security definer as $$
declare t date := private.community_today();
begin
  insert into public.stays (id, ref, stage, entered_via, check_in, check_out, total_amount, booked_before) values (tests.id(p_n), '', p_stage, 'hand', t + p_in, t + p_out, p_total, p_before);
  insert into public.stay_people (stay_id, is_booker, first_name) values (tests.id(p_n), true, p_name);
end $$;
insert into auth.users (id, email, raw_user_meta_data) select ('00000000-0000-0000-0000-00000000000' || x)::uuid, x || '@example.test', json_build_object('first_name', n)::jsonb from (values ('1', 'Apple'), ('2', 'Beet'), ('3', 'Chive')) v(x, n);
update public.user_profiles set role = 'admin', approved = true where id::text ~ '01$';
update public.user_profiles set role = 'member', approved = true where id::text ~ '02$';
update public.user_profiles set role = 'circle_lead', approved = true where id::text ~ '03$';
delete from public.shared_accounts; delete from public.supply_items; delete from public.supply_receipts; delete from public.presence;
create function tests.today() returns date language sql security definer as $$ select private.community_today() $$;
create function tests.now() returns jsonb language sql as $$ select public.money_now() $$;
create function tests.line(p_kind text) returns jsonb language sql as $$ select coalesce(jsonb_agg(x), '[]') from jsonb_array_elements(public.money_now()->'lines') x where x->>'kind' = p_kind $$;
create function tests.state(p_n int) returns jsonb language sql as $$ select x from jsonb_array_elements(public.money_now()->'stays') x where x->>'id' = tests.id(p_n)::text $$;

-- Who may
set local role authenticated;
select tests.be('2');
select tests.ok('a member sees nothing', tests.try('select public.money_now()') ~ 'ERROR.*Only admins' and tests.try('select public.money_act(''{"action": "rate", "amount": 500}'')') ~ 'ERROR.*Only admins');
select tests.be('3');
select tests.ok('nor does a circle lead', tests.try('select public.money_now()') ~ 'ERROR.*Only admins' and tests.try('select public.money_act(''{"action": "rate", "amount": 500}'')') ~ 'ERROR.*Only admins');
select tests.be('1');
select tests.ok('not the tables, even for an admin', tests.try('select count(*) from public.money_entries') ~ 'ERROR.*denied' and tests.try('select count(*) from public.money_targets') ~ 'ERROR.*denied');
select tests.ok('with nothing yet it still reads', jsonb_array_length(tests.now()->'lines') = 0 and tests.now()->>'rate' is null, tests.now()::text);
reset role; grant usage on schema tests to anon; set local role anon;
select tests.ok('nobody from outside', tests.try('select public.money_now()') ~ 'ERROR.*denied' and tests.try('select public.money_act(''{}'')') ~ 'ERROR.*denied');
reset role;

-- Stays
select tests.stay(1, 'Agreed', 20, 40, 'confirmed', 900), tests.stay(2, 'Noprice', 25, 45, 'confirmed', null), tests.stay(3, 'Sheet', -5, 20, 'on_site', null, true), tests.stay(4, 'Unsure', 30, 50, 'confirmed', 700),
  tests.stay(5, 'Mixed', -3, 20, 'on_site', 800), tests.stay(6, 'Team', -30, 60, 'on_site', null), tests.stay(7, 'Cancelled', 10, 20, 'not_coming', 500), tests.stay(8, 'Paid', -10, 10, 'on_site', 300);
update public.stays set price_unsure = 'worked_out' where id = tests.id(4);
insert into public.stay_staff (stay_id, guest_type) values (tests.id(6), 'team') on conflict (stay_id) do update set guest_type = 'team';
insert into public.stay_payments (id, stay_id, source, amount, currency, checked_at, claimed_at) values
  (tests.id(101), tests.id(1), 'manual', 400, 'USD', now(), null), (tests.id(102), tests.id(1), 'guest', 100, 'USD', null, now()), (tests.id(103), tests.id(5), 'manual', 60000, 'CRC', now(), null),
  (tests.id(104), tests.id(7), 'guest', 250, 'USD', now(), now() - interval '40 days'), (tests.id(105), tests.id(8), 'manual', 300, 'USD', now(), null);
set local role authenticated;
select tests.ok('the rest of an agreed stay, after what was checked', (tests.state(1)->>'owed')::numeric = 500 and tests.state(1)->>'state' = 'agreed', tests.state(1)::text);
select tests.ok('no total, a total to confirm, the sheet and two currencies are not known, and have no amount', (select array_agg(tests.state(n)->>'state' order by n) from unnest(array[2, 3, 4, 5]) n) = array['no_price', 'elsewhere', 'unsure', 'mixed'] and not exists (select 1 from unnest(array[2, 3, 4, 5]) n where tests.state(n)->>'owed' is not null));
select tests.ok('the team, a cancelled stay and a paid one aren''t waited for', tests.state(6) is null and tests.state(7) is null and tests.state(8) is null);
select tests.ok('only checked payments count, each in its own currency', jsonb_array_length(tests.line('stay')) = 4 and tests.now()->'to_check'->>'claimed' = '1' and tests.line('stay') @> '[{"amount": 60000, "currency": "CRC"}]', tests.line('stay')::text);
select tests.ok('a deposit someone said they paid keeps its day, also after they cancelled', (select (x->>'on_date')::date < tests.today() - 35 and not (x->>'day_unsure')::boolean from jsonb_array_elements(tests.line('stay')) x where x->>'id' = tests.id(104)::text));
select public.money_act(jsonb_build_object('action', 'paid_on', 'id', tests.id(101), 'on', tests.today() - 50));
select tests.ok('an admin says when it came in', (select (x->>'on_date')::date = tests.today() - 50 and not (x->>'day_unsure')::boolean from jsonb_array_elements(tests.line('stay')) x where x->>'id' = tests.id(101)::text));
select tests.ok('not in the future, and not for one that isn''t checked', tests.try(format('select public.money_act(%L)', jsonb_build_object('action', 'paid_on', 'id', tests.id(101), 'on', tests.today() + 5))) ~ 'ERROR.*still to come' and tests.try(format('select public.money_act(%L)', jsonb_build_object('action', 'paid_on', 'id', tests.id(102), 'on', tests.today()))) ~ 'ERROR.*isn''t here');
reset role;

-- Shopping: a receipt and the things on it are one amount
insert into public.supply_receipts (id, on_date, amount, currency) values (tests.id(201), tests.today() - 2, 20000, 'CRC');
insert into public.supply_items (name, status, bought_on, cost, currency, receipt_id) values ('Rice', 'bought', tests.today() - 2, 5000, 'CRC', tests.id(201)), ('Beans', 'bought', tests.today() - 2, 3000, 'CRC', null), ('Salt', 'bought', tests.today() - 2, null, null, null);
insert into public.laundry_requests (room, room_key, status, amount, currency, paid_at) values ('1', '1', 'paid', 15, 'USD', now()), ('2', '2', 'paid', 10, 'USD', now()), ('3', '3', 'owed', 20, 'USD', null);
insert into public.shared_accounts (name, cost, cost_every, renews_on) values ('Website', 12, 'month', null), ('Domain', 30, 'year', tests.today() + 60), ('Nobody knows', null, 'unknown', null), ('Nothing', null, 'free', null);
set local role authenticated;
select tests.ok('shopping counts a receipt once', jsonb_array_length(tests.line('shopping')) = 1 and (tests.line('shopping')->0->>'amount')::numeric = 23000 and tests.now()->'shopping'->>'unpriced' = '1', tests.line('shopping')::text);
select tests.ok('only laundry that was paid', (tests.line('laundry')->0->>'amount')::numeric = 25);
select tests.ok('accounts come back each month or year', jsonb_array_length(tests.now()->'repeats') = 2 and tests.now()->>'accounts_unpriced' = '1', (tests.now()->'repeats')::text);

-- What an admin enters
create temp table e as select public.money_act('{"action": "save", "dir": "out", "what": " Rent ", "category": "land", "amount": "400", "currency": "USD", "on_date": "2027-01-05", "monthly": true, "until": "", "note": ""}')->>'id' as id;
select tests.ok('a monthly cost', (select x->>'what' = 'Rent' and x->>'every' = 'month' and x->>'until' is null from e, jsonb_array_elements(tests.now()->'repeats') x where x->>'id' = e.id));
select public.money_act(jsonb_build_object('action', 'save', 'id', e.id, 'dir', 'out', 'what', 'Rent', 'category', 'land', 'amount', 450, 'currency', 'CRC', 'on_date', tests.today(), 'monthly', false)) from e;
select tests.ok('changed into one amount', (tests.line('entry')->0->>'amount')::numeric = 450 and tests.line('entry')->0->>'currency' = 'CRC' and jsonb_array_length(tests.now()->'repeats') = 2);
select public.money_act(jsonb_build_object('action', 'remove', 'id', e.id)) from e;
select tests.ok('taken out, it doesn''t count', tests.line('entry') = '[]');
select tests.ok('and can''t be changed', (select tests.try(format('select public.money_act(%L)', jsonb_build_object('action', 'save', 'id', e.id, 'dir', 'out', 'what', 'x', 'category', 'land', 'amount', 1, 'on_date', '2027-01-01'))) from e) ~ 'ERROR.*taken out');
select public.money_act(jsonb_build_object('action', 'restore', 'id', e.id)) from e;
select tests.ok('put back, it does', jsonb_array_length(tests.line('entry')) = 1);
select tests.ok('no amount below zero, no made-up kind, no last day before the first', tests.try('select public.money_act(''{"action": "save", "dir": "in", "what": "x", "category": "other", "amount": -5, "on_date": "2027-01-01"}'')') ~ 'ERROR' and tests.try('select public.money_act(''{"action": "save", "dir": "in", "what": "x", "category": "nope", "amount": 5, "on_date": "2027-01-01"}'')') ~ 'ERROR' and tests.try('select public.money_act(''{"action": "save", "dir": "in", "what": "x", "category": "other", "amount": 5, "on_date": "2027-02-01", "monthly": true, "until": "2027-01-01"}'')') ~ 'ERROR');
select public.money_act('{"action": "target", "month": "2027-02-14", "amount": 5000}'), public.money_act('{"action": "target", "month": "2027-02-01", "amount": 6000}'), public.money_act('{"action": "target", "month": "2027-06-01", "amount": ""}');
select tests.ok('one target a month, and a month without', tests.now()->'targets' = '[{"month": "2027-02-01", "amount": 6000.00}, {"month": "2027-06-01", "amount": null}]', (tests.now()->'targets')::text);
select public.money_act('{"action": "rate", "amount": 505}');
select tests.ok('the rate, and no silly one', tests.now()->>'rate' = '505.00' and tests.try('select public.money_act(''{"action": "rate", "amount": 5}'')') ~ 'ERROR.*number like 500');
reset role;

select case when pass then 'ok   ' else 'FAIL ' end || label || case when pass then '' else '  → ' || coalesce(got, '') end from tests.r order by n;
select count(*) filter (where pass) || ' of ' || count(*) || ' passed' from tests.r;
do $$ begin if exists (select 1 from tests.r where not pass) then raise exception 'money: something is wrong'; end if; end $$;
rollback;
