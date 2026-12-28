-- Who reads a stay (instance/migrations/20270408900000_protopia_stay_booker_reads.sql), on a local Postgres with every
-- migration and made-up people. In one transaction that is rolled back. Prints only test names and counts.

\set ON_ERROR_STOP 1
begin;
create schema if not exists tests;
grant usage on schema tests to anon, authenticated;
create table tests.results (n serial, label text, pass boolean);
grant all on tests.results to anon, authenticated;
grant usage on sequence tests.results_n_seq to anon, authenticated;
create function tests.err(q text) returns text language plpgsql as $$ begin execute q; return 'ok'; exception when others then return sqlstate; end $$;
create function tests.ok(label text, pass boolean) returns void language sql as $$ insert into tests.results (label, pass) values (label, coalesce(pass, false)) $$;
create function tests.id(p text) returns uuid language sql immutable as $$ select ('00000000-0000-0000-0000-0000000000' || p)::uuid $$;
create function tests.as(p text) returns void language sql as $$
  select set_config('request.jwt.claim.sub', tests.id(p)::text, true), set_config('request.jwt.claims', json_build_object('sub', tests.id(p), 'role', 'authenticated')::text, true) $$;
grant execute on all functions in schema tests to anon, authenticated;

insert into auth.users (id, email, raw_user_meta_data) values
  (tests.id('0a'), 'a@example.test', '{"first_name":"Ada"}'), (tests.id('0b'), 'h@example.test', '{"first_name":"Hal"}'),
  (tests.id('0d'), 'm@example.test', '{"first_name":"Mia"}'), (tests.id('0e'), 'c@example.test', '{"first_name":"Cam"}'),
  (tests.id('0f'), 'o@example.test', '{"first_name":"Oli"}'), (tests.id('10'), 'x@example.test', '{"first_name":"Xan"}');
update public.user_profiles set role = 'admin', approved = true where id = tests.id('0a');
update public.user_profiles set role = 'member', approved = true where id in (tests.id('0d'), tests.id('0e'), tests.id('0f'));
insert into public.booking_items (id, name, code, capacity, category, requires_approval) values (tests.id('a1'), 'Test room', 'T1', 2, 'accommodation', false);
-- b1: Mia booked, Cam travels along. b2: Cam booked, Mia travels along. b3: the team booked for Mia (no booker_id)
insert into public.stays (id, booker_id, item_id, check_in, check_out, stage, answers) values
  (tests.id('b1'), tests.id('0d'), tests.id('a1'), '2027-03-01', '2027-03-20', 'new', '{"typical_week":"Test answer"}'),
  (tests.id('b2'), tests.id('0e'), null, '2027-05-01', '2027-05-20', 'new', '{"typical_week":"Test answer"}'),
  (tests.id('b3'), null, null, '2027-07-01', '2027-07-20', 'new', '{"typical_week":"Test answer"}');
insert into public.stay_people (stay_id, profile_id, is_booker, first_name) values
  (tests.id('b1'), tests.id('0d'), true, 'Mia'), (tests.id('b1'), tests.id('0e'), false, 'Cam'),
  (tests.id('b2'), tests.id('0e'), true, 'Cam'), (tests.id('b2'), tests.id('0d'), false, 'Mia'),
  (tests.id('b3'), tests.id('0d'), true, 'Mia');

set local role authenticated;
select tests.as('0d');
select tests.ok('booker: reads the stay they booked, with their answers', (select answers->>'typical_week' = 'Test answer' from public.stays where id = tests.id('b1')));
select tests.ok('booker: reads the one the team made for them', (select count(*) = 1 from public.stays where id = tests.id('b3')));
select tests.ok('booker: sees everyone on it', (select count(*) = 2 from public.stay_people where stay_id = tests.id('b1')));
select tests.ok('booker: not the row of a stay they only travel on', (select count(*) = 0 from public.stays where id = tests.id('b2')));
select tests.as('0e');
select tests.ok('companion: the row is the booker''s', (select count(*) = 0 from public.stays where id = tests.id('b1')));
select tests.ok('companion: still gets its dates, place and stage', (select check_in = '2027-03-01' and check_out = '2027-03-20' and item_id = tests.id('a1') and stage = 'new' from public.stays_with_me() where id = tests.id('b1')));
select tests.ok('companion: and nothing else of it', (select count(*) = 0 from (select jsonb_object_keys(to_jsonb(s)) k from public.stays_with_me() s) x
  where k not in ('id', 'stage', 'check_in', 'check_out', 'item_id', 'hold_until', 'booker_id', 'booked_before', 'currency')));
select tests.ok('companion: still sees everyone on it', (select count(*) = 2 from public.stay_people where stay_id = tests.id('b1')));
select tests.ok('companion: reads the stay they booked themselves', (select count(*) = 1 from public.stays where id = tests.id('b2')));
select tests.ok('companion: can''t make themselves the booker', tests.err(format('update public.stay_people set is_booker = true where stay_id = %L and profile_id = %L', tests.id('b1'), tests.id('0e'))) <> 'ok'
  or (select not is_booker from public.stay_people where stay_id = tests.id('b1') and profile_id = tests.id('0e')));
select tests.as('0f');
select tests.ok('another member: no stay, either way', (select count(*) = 0 from public.stays) and (select count(*) = 0 from public.stays_with_me()));
select tests.as('10');
select tests.ok('someone new: no stay, either way', (select count(*) = 0 from public.stays) and (select count(*) = 0 from public.stays_with_me()));
select tests.as('0a');
select tests.ok('team: reads every stay with its answers', (select count(*) = 3 from public.stays where answers ? 'typical_week' and id in (tests.id('b1'), tests.id('b2'), tests.id('b3'))));
reset role;
select set_config('request.jwt.claim.sub', '', true), set_config('request.jwt.claims', '{"role":"anon"}', true);
set local role anon;
select tests.ok('visitor: can''t ask', tests.err('select * from public.stays_with_me()') = '42501');
select tests.ok('visitor: reads no stay', tests.err('select 1/count(*) from public.stays') <> 'ok');
reset role;

select (case when pass then 'pass  ' else 'FAIL  ' end) || label as result from tests.results order by n;
select count(*) filter (where pass) as passed, count(*) filter (where not pass) as failed from tests.results;
rollback;
