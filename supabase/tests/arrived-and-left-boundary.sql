-- Has someone arrived, has someone left (instance/migrations/20270518900000_protopia_arrived_and_left.sql), proven on a
-- local Postgres with every core and Protopia migration and made-up people. In one transaction that is rolled back.
\set ON_ERROR_STOP 1
begin;
set constraints all immediate;
create schema if not exists tests; grant usage on schema tests to anon, authenticated;
create table tests.results (n serial, label text, pass boolean); grant all on tests.results to anon, authenticated; grant usage on sequence tests.results_n_seq to anon, authenticated;
create function tests.ok(label text, pass boolean) returns void language sql as $$ insert into tests.results (label, pass) values (label, coalesce(pass, false)) $$;
create function tests.err(q text) returns text language plpgsql as $$ begin execute q; return 'ok'; exception when others then return sqlstate; end $$;
create function tests.id(p text) returns uuid language sql immutable as $$ select ('00000000-0000-0000-0000-0000000000' || p)::uuid $$;
create function tests.d() returns date language sql stable security definer as $$ select private.community_today() $$;
create function tests.me(p text) returns void language sql as $$ select set_config('request.jwt.claim.sub', tests.id(p)::text, true), set_config('request.jwt.claims', json_build_object('sub', tests.id(p), 'role', 'authenticated')::text, true) $$;
create function tests.say(p text, a text) returns text language sql as $$ select tests.err(format('select public.day_answer(%L, %L)', tests.id(p), a)) $$;
-- "in b1 Mia", and with ! what was just answered
create function tests.list() returns text language sql as $$ select coalesce(string_agg(q->>'kind' || ' ' || right(q->>'stay', 2) || coalesce(' ' || (q->>'done') || '!', ''), ', ' order by right(q->>'stay', 2)), '') from jsonb_array_elements(public.day_questions()) q $$;
create function tests.stay(p text) returns public.stays language sql volatile security definer as $$ select * from public.stays where id = tests.id(p) $$;
create function tests.beds(p text) returns text language sql volatile security definer as $$ select status || ' ' || (ends_at at time zone 'UTC')::date - tests.d() from public.bookings where id = tests.id(p) $$;
create function tests.here(p text) returns boolean language sql volatile security definer as $$ select exists (select 1 from private.on_site_now() where profile_id = tests.id(p)) $$;
grant execute on all functions in schema tests to anon, authenticated;

insert into auth.users (id, email, raw_user_meta_data) select tests.id(x), x || '@example.test', jsonb_build_object('first_name', n)
  from (values ('0a', 'Ada'), ('0b', 'Bo'), ('01', 'Mia'), ('02', 'Oli'), ('03', 'Gus'), ('04', 'Zoe'), ('05', 'Kai'), ('06', 'Lou'), ('07', 'Tess')) v(x, n);
update public.user_profiles set role = 'admin', approved = true where id = tests.id('0a');
update public.user_profiles set role = 'member', approved = true where id = tests.id('0b');
insert into public.presence (profile_id, presence, note) values (tests.id('07'), 'test', 'made up');
insert into public.booking_items (id, name, code, capacity, category) values (tests.id('a1'), 'Test room', 'T1', 9, 'accommodation');
insert into public.bookings (id, item_id, user_id, starts_at, ends_at, status) values
  (tests.id('e1'), tests.id('a1'), tests.id('01'), tests.d()::timestamp at time zone 'UTC', (tests.d() + 9)::timestamp at time zone 'UTC', 'confirmed');
-- b1 came today (moved by the daily job), b2 leaves today, b3 has nothing due, b4 due yesterday and still Ready to arrive, b5 left
-- yesterday by the daily job, b6 + b7 change rooms today, b8 a test account, b9 has no fixed end, c0 leaves today and was never confirmed
insert into public.stays (id, booker_id, item_id, booking_id, check_in, check_out, stage, arrived_at, total_amount, ongoing) values
  (tests.id('b1'), tests.id('01'), tests.id('a1'), tests.id('e1'), tests.d(), tests.d() + 9, 'on_site', null, 500, false),
  (tests.id('b2'), tests.id('02'), null, null, tests.d() - 9, tests.d(), 'on_site', now() - interval '9 days', 300, false),
  (tests.id('b3'), tests.id('03'), null, null, tests.d() - 5, tests.d() + 5, 'on_site', now(), null, false),
  (tests.id('b4'), tests.id('04'), null, null, tests.d() - 1, tests.d() + 5, 'arriving', null, null, false),
  (tests.id('b5'), tests.id('05'), null, null, tests.d() - 9, tests.d() - 1, 'left', now() - interval '9 days', null, false),
  (tests.id('b6'), tests.id('06'), null, null, tests.d() - 9, tests.d(), 'on_site', now(), null, false),
  (tests.id('b7'), tests.id('06'), null, null, tests.d(), tests.d() + 9, 'arriving', null, null, false),
  (tests.id('b8'), tests.id('07'), null, null, tests.d(), tests.d() + 9, 'on_site', null, null, false),
  (tests.id('b9'), null, null, null, tests.d() - 90, tests.d(), 'on_site', now(), null, true),
  (tests.id('c0'), null, null, null, tests.d() - 2, tests.d(), 'on_site', null, null, false),
  (tests.id('c1'), null, null, null, tests.d() + 1, tests.d() + 9, 'arriving', null, null, false),
  (tests.id('c2'), null, null, null, tests.d(), tests.d() + 9, 'talking', null, null, false);
insert into public.stay_people (stay_id, profile_id, is_booker, first_name, sort_order) select tests.id(s), case when p is not null then tests.id(p) end, true, n, 0
  from (values ('b1', '01', 'Mia'), ('b2', '02', 'Oli'), ('b3', '03', 'Gus'), ('b4', '04', 'Zoe'), ('b5', '05', 'Kai'), ('b6', '06', 'Lou'), ('b7', '06', 'Lou'), ('b8', '07', 'Tess'), ('b9', null, 'Max'), ('c0', null, 'Ned'), ('c1', null, 'Pia'), ('c2', null, 'Ray')) v(s, p, n);
insert into public.stay_people (stay_id, first_name, is_child, age, sort_order) values (tests.id('b2'), 'Ivy', false, null, 1), (tests.id('b1'), 'Kid', true, 6, 1);
update public.stays set left_at = null where id = tests.id('b5');

set local role anon;
select tests.ok('visitor: refused', tests.err('select public.day_questions()') = '42501' and tests.say('b1', 'arrived') = '42501');
set local role authenticated; select tests.me('0b');
select tests.ok('member: no questions, can''t answer', public.day_questions() = '[]' and tests.say('b1', 'arrived') = '42501');
select tests.me('01');
select tests.ok('guest: can''t answer for themselves', tests.say('b1', 'arrived') = '42501');

select tests.me('0a');
select tests.ok('asks who came and who left; not about room changes, tests, no fixed end, tomorrow or requests', tests.list() = 'in b1, in b4, out b2, out b5, out c0' or tests.list() = 'in b1, out b2, in b4, out b5, out c0');
select tests.ok('two people, and children aren''t named', public.day_questions() @> '[{"names":"Oli and Ivy","many":true}]' and public.day_questions() @> '[{"names":"Mia","many":false,"place":"T1"}]');
select tests.ok('someone never confirmed may never have come', public.day_questions() @> '[{"names":"Ned","came":false},{"names":"Kai","came":true}]');

-- Arrived
select tests.ok('not the other question''s answer', tests.say('b1', 'left') = 'P0001' and tests.say('b2', 'arrived') = 'P0001' and tests.say('b2', 'not_coming') = 'P0001' and tests.say('b3', 'left') = 'P0001' and tests.say('b1', 'x') = '22023');
select tests.ok('arrived', tests.say('b1', 'arrived') = 'ok' and (tests.stay('b1')).arrived_by = tests.id('0a') and (tests.stay('b1')).stage = 'on_site');
select tests.ok('it says so, with Undo, and isn''t asked again', public.day_questions() @> jsonb_build_array(jsonb_build_object('stay', tests.id('b1'), 'done', 'arrived')) and tests.say('b1', 'arrived') = 'P0001');
select tests.ok('undo: not confirmed again', tests.say('b1', 'undo') = 'ok' and (tests.stay('b1')).arrived_at is null and (tests.stay('b1')).stage = 'on_site');
select tests.ok('undo once', tests.say('b1', 'undo') = 'P0001');
select tests.ok('arrived a day late: On site, back to Ready to arrive', tests.say('b4', 'arrived') = 'ok' and (tests.stay('b4')).stage = 'on_site' and tests.say('b4', 'undo') = 'ok' and (tests.stay('b4')).stage = 'arriving' and (tests.stay('b4')).arrived_at is null);

-- Left
select tests.ok('left: Departed, dates and price as agreed', tests.say('b2', 'left') = 'ok' and (tests.stay('b2')).stage = 'left' and (tests.stay('b2')).left_by = tests.id('0a')
  and (tests.stay('b2')).check_out = tests.d() and (tests.stay('b2')).total_amount = 300);
select tests.ok('undo: On site, still arrived when they did', tests.say('b2', 'undo') = 'ok' and (tests.stay('b2')).stage = 'on_site' and (tests.stay('b2')).left_at is null and (tests.stay('b2')).arrived_at < now() - interval '8 days');
select tests.ok('the daily job was first: only confirmed, and back', tests.say('b5', 'left') = 'ok' and (tests.stay('b5')).left_at is not null and tests.say('b5', 'undo') = 'ok' and (tests.stay('b5')).stage = 'left' and (tests.stay('b5')).left_at is null);
select tests.ok('left, never confirmed arrived: both, and both back', tests.say('c0', 'left') = 'ok' and (tests.stay('c0')).arrived_at is not null and tests.say('c0', 'undo') = 'ok' and (tests.stay('c0')).stage = 'on_site' and (tests.stay('c0')).arrived_at is null);

-- Never came
select tests.ok('their bed is theirs until then', tests.beds('e1') = 'confirmed 9' and tests.here('01'));
select tests.ok('never came: Cancelled, the bed is free, not here any more', tests.say('b1', 'not_coming') = 'ok' and (tests.stay('b1')).stage = 'not_coming' and tests.beds('e1') like 'cancelled%' and not tests.here('01'));
select tests.ok('that one asks first, so no undo', tests.say('b1', 'undo') = 'P0001' and not public.day_questions() @> jsonb_build_array(jsonb_build_object('stay', tests.id('b1'))));

-- Somebody else's answer, an old one, and the stay page
select tests.say('b2', 'left');
reset role; update public.user_profiles set role = 'admin' where id = tests.id('0b');
set local role authenticated; select tests.me('0b');
select tests.ok('another admin: not asked again, not theirs to undo', position('b2' in tests.list()) = 0 and tests.say('b2', 'undo') = 'P0001');
reset role; update public.stay_events set at = at - interval '2 hours' where stay_id = tests.id('b2');
set local role authenticated; select tests.me('0a');
select tests.ok('after an hour: no Undo on Today', tests.say('b2', 'undo') = 'P0001');
update public.stays set stage = 'on_site' where id = tests.id('b2');
select tests.ok('on their stay it goes back, and is asked again', (tests.stay('b2')).left_at is null and tests.list() like '%out b2%');
update public.stays set stage = 'left' where id = tests.id('b2');
select tests.ok('Departed by a person counts as confirmed', (tests.stay('b2')).left_by = tests.id('0a') and position('b2' in tests.list()) = 0);

-- Coming and going
select tests.say('b4', 'arrived');
select tests.ok('Coming and going knows who is here', public.ties_now()->'comings' @> jsonb_build_array(jsonb_build_object('stay', tests.id('b4'), 'here', true), jsonb_build_object('stay', tests.id('c1'), 'way', 'in', 'here', false)));
reset role;
select tests.ok('WhatsApp: leads may', (select count(*) = 2 from private.hub_actions where name like 'arrived_or_left%' and who = 'lead'));

select case when pass then 'ok   ' else 'FAIL ' end || label from tests.results order by n;
do $$ begin if exists (select 1 from tests.results where not pass) then raise exception 'some tests failed'; end if; end $$;
rollback;
