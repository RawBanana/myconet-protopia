-- Birthdays (instance/migrations/20270521900000_protopia_birthdays.sql), proven on a local Postgres with every core and
-- Protopia migration and made-up people. In one transaction that is rolled back.
\set ON_ERROR_STOP 1
\o /dev/null
begin;
create schema if not exists tests; grant usage on schema tests to anon, authenticated;
create table tests.r (n serial, label text, pass boolean, got text); grant all on tests.r to public; grant usage on sequence tests.r_n_seq to public;
create function tests.ok(label text, pass boolean, got text default null) returns void language sql as $$ insert into tests.r (label, pass, got) values (label, coalesce(pass, false), left(got, 900)) $$;
create function tests.is(label text, got text, want text) returns void language sql as $$ select tests.ok(label, got is not distinct from want, got) $$;
create function tests.err(q text) returns text language plpgsql as $$ begin execute q; return 'ok'; exception when others then return sqlstate; end $$;
create function tests.id(p text) returns uuid language sql immutable as $$ select ('00000000-0000-0000-0000-0000000000' || p)::uuid $$;
create function tests.d() returns date language sql stable security definer as $$ select private.community_today() $$;
create function tests.me(p text) returns void language sql as $$ select set_config('request.jwt.claim.sub', coalesce(tests.id(p)::text, ''), true), set_config('request.jwt.claims', json_build_object('sub', tests.id(p), 'role', 'authenticated')::text, true) $$;
create function tests.now(q text) returns text language plpgsql volatile security definer as $$ declare r text; begin execute q into r; return r; end $$;
create function tests.soon() returns text language sql as $$ select coalesce(string_agg(q->>'name' || case when (q->>'here')::boolean then '' else ' leaves' end, ', ' order by q->>'name'), '') from jsonb_array_elements(public.birthdays_soon()) q $$;
create function tests.put(p text, n int) returns text language sql as $$ select tests.err(format('select public.birthday_set(%L, null, %s, %s)', tests.id(p), extract(month from tests.d() + n), extract(day from tests.d() + n))) $$;
create function tests.gap(p text) returns text language sql volatile security definer as $$ select status || ' ' || priority from public.data_gaps where key = 'birthday:' || tests.id(p) $$;
create function tests.gid(p text) returns uuid language sql volatile security definer as $$ select id from public.data_gaps where key = 'birthday:' || tests.id(p) $$;
grant execute on all functions in schema tests to anon, authenticated;

insert into auth.users (id, email, raw_user_meta_data) select tests.id(x), x || '@example.test', jsonb_build_object('first_name', n)
  from (values ('0a', 'Ada'), ('0b', 'Bo'), ('01', 'Mia'), ('02', 'Oli'), ('03', 'Gus'), ('04', 'Zoe'), ('05', 'Kai'), ('06', 'Lou'), ('07', 'Tess'), ('08', 'New')) v(x, n);
update public.user_profiles set role = 'admin', approved = true where id = tests.id('0a');
update public.user_profiles set role = 'member', approved = true where id = tests.id('0b');
insert into public.presence (profile_id, presence, note) values (tests.id('07'), 'test', 'made up'), (tests.id('0b'), 'on_site', 'lives here');
-- 01 here for long, 02 leaves in 2 days, 03 arrives in 3 days, 04 arrives in 40, 05 changes rooms in 2 days, 06 only asked, 07 test, c0 guest with no profile
insert into public.stays (id, booker_id, check_in, check_out, stage, arrived_at) values
  (tests.id('b1'), tests.id('01'), tests.d() - 5, tests.d() + 30, 'on_site', now()), (tests.id('b2'), tests.id('02'), tests.d() - 5, tests.d() + 2, 'on_site', now()),
  (tests.id('b3'), tests.id('03'), tests.d() + 3, tests.d() + 20, 'confirmed', null), (tests.id('b4'), tests.id('04'), tests.d() + 40, tests.d() + 60, 'confirmed', null),
  (tests.id('b5'), tests.id('05'), tests.d() - 5, tests.d() + 2, 'on_site', now()), (tests.id('b6'), tests.id('05'), tests.d() + 2, tests.d() + 20, 'confirmed', null),
  (tests.id('b7'), tests.id('06'), tests.d() + 2, tests.d() + 20, 'talking', null), (tests.id('b8'), tests.id('07'), tests.d() - 1, tests.d() + 20, 'on_site', now()),
  (tests.id('c0'), null, tests.d() - 1, tests.d() + 20, 'on_site', now());
insert into public.stay_people (id, stay_id, profile_id, is_booker, first_name) select tests.id(i), tests.id(s), tests.id(p), true, n
  from (values ('d1', 'b1', '01', 'Mia'), ('d2', 'b2', '02', 'Oli'), ('d3', 'b3', '03', 'Gus'), ('d4', 'b4', '04', 'Zoe'), ('d5', 'b5', '05', 'Kai'), ('d6', 'b6', '05', 'Kai'), ('d7', 'b7', '06', 'Lou'), ('d8', 'b8', '07', 'Tess'), ('d9', 'c0', null, 'Ned')) v(i, s, p, n);
insert into public.stay_people (id, stay_id, first_name, is_child, age, sort_order) values (tests.id('e1'), tests.id('b1'), 'Kid', true, 6, 1);

-- ── What's missing ──
select private.data_gaps_refresh();
select tests.is('here now', tests.gap('01'), 'open 1');
select tests.is('a guest with no profile', tests.gap('d9'), 'open 1');
select tests.is('arriving soon', tests.gap('03'), 'open 2');
select tests.is('a confirmed stay further ahead', tests.gap('04'), 'open 6');
select tests.is('not for a stay that isn''t confirmed', tests.gap('06'), null);
select tests.is('not for a test account', tests.gap('07'), null);
select tests.is('not for a child', tests.gap('e1'), null);
select tests.is('once for two stays', (select count(*)::text from public.data_gaps where kind = 'birthday' and profile_id = tests.id('05')), '1');
select tests.is('the light leaves them out', private.brain_measure_data_gaps()::text, (select count(*)::text from public.data_gaps where kind <> 'birthday' and status in ('open', 'asked', 'check')));

-- ── Who may ──
set local role anon;
select tests.ok('visitor: refused', tests.err('select public.birthdays_soon()') = '42501' and tests.err('select public.birthday_get()') = '42501' and tests.err('select public.birthday_set()') = '42501');
set local role authenticated;
select tests.me('08');
select tests.is('not accepted: an empty list', public.birthdays_soon()::text, '[]');
select tests.me('01');
select tests.is('nobody reads the table', tests.err('select * from public.birthdays'), '42501');
select tests.is('your own', tests.put('01', 3), 'ok');
select tests.is('not someone else''s', tests.put('02', 3), '42501');
select tests.is('nor read it', tests.err(format('select public.birthday_get(%L)', tests.id('02'))), '42501');
select tests.is('nor through a guest', tests.err(format('select public.birthday_get(%L, %L)', tests.id('01'), tests.id('d9'))), '42501');
select tests.is('its gap is closed at once', tests.gap('01'), 'gone 1');
select tests.is('hidden from everyone until you say so', public.birthday_get(tests.id('01'))->>'shown', 'false');
select tests.is('you don''t see your own', tests.soon(), '');
select tests.me('0b');
select tests.is('others don''t see it', tests.soon(), '');
select tests.me('0a');
select tests.is('the team does', tests.soon(), 'Mia');
select tests.is('the team can''t show it for them', tests.err(format('select public.birthday_set(%L, null, 1, 1, true)', tests.id('01'))), '42501');
select tests.me('01');
select public.birthday_set(tests.id('01'), null, extract(month from tests.d() + 3)::int, extract(day from tests.d() + 3)::int, true);
select tests.me('0b');
select tests.is('shown: everyone here sees it', tests.soon(), 'Mia');
select tests.ok('without the day they leave', public.birthdays_soon()->0->>'until' is null);
select tests.me('08');
select tests.is('someone not accepted still doesn''t', tests.soon(), '');

-- ── When ──
select tests.me('0a');
select tests.is('a day that doesn''t exist', tests.err(format('select public.birthday_set(%L, null, 2, 30)', tests.id('02'))), '22023');
select tests.is('half a date', tests.err(format('select public.birthday_set(%L, null, 2)', tests.id('02'))), '22023');
select tests.put('02', 4), tests.put('05', 4), tests.put('03', 1), tests.put('04', 1);
select tests.is('leaves before it, changes rooms, not here yet, much later', tests.soon(), 'Kai, Mia, Oli leaves');
select tests.put('03', 5), tests.put('01', 8);
select tests.is('arrives before it; eight days is too early', tests.soon(), 'Gus, Kai, Oli leaves');
select tests.put('01', 7);
select tests.is('seven days and today', tests.soon() || (select tests.put('01', 0)) || tests.soon(), 'Gus, Kai, Mia, Oli leavesokGus, Kai, Mia, Oli leaves');
select tests.put('01', -1);
select tests.is('yesterday is over', tests.soon(), 'Gus, Kai, Oli leaves');
reset role;
select tests.is('29 February', private.birthday_next(2, 29, '2027-01-01')::text || private.birthday_next(2, 29, '2028-01-01') || private.birthday_next(1, 2, '2026-12-30'), '2027-02-282028-02-292027-01-02');
set local role authenticated;

-- ── Answering a gap ──
select tests.now('select private.data_gaps_refresh()');
select tests.is('answered on the page', public.data_gap_answer(tests.gid('d9'), '12 March 1990'), 'answered');
select tests.is('no year anywhere', public.birthday_get(null, tests.id('d9'))::text, '{"day": 12, "month": 3, "shown": false}');
select tests.is('changed', public.data_gap_change(tests.gid('d9'), '13 March'), 'answered');
select tests.is('to the new day', public.birthday_get(null, tests.id('d9'))->>'day', '13');
select public.data_gap_act(tests.gid('d9'), 'undo');
select tests.ok('undone', public.birthday_get(null, tests.id('d9')) is null and tests.gap('d9') = 'open 1', tests.gap('d9'));
select tests.is('unclear: to read', public.data_gap_answer(tests.gid('d9'), '3/4'), 'check');
select tests.is('rather not say', public.data_gap_answer(tests.gid('d9'), 'Rather not say'), 'skipped');
select tests.now('select private.data_gaps_refresh()');
select tests.is('and stays that way', tests.gap('d9'), 'skipped 1');
select public.birthday_set(null, tests.id('d9'), 5, 6);
select tests.now(format('update public.stay_people set profile_id = %L where id = %L returning 1', tests.id('08'), tests.id('d9')));
select tests.is('a guest who makes a profile keeps it', public.birthday_get(tests.id('08'))->>'day', '6');
select public.birthday_set(tests.id('08'), null, 5, 7);
select tests.is('once, on the profile', tests.now(format('select concat(count(*), max(day), count(profile_id)) from public.birthdays where month = 5')), '171');
select tests.me('08');
select public.birthday_set(tests.id('08'));
select tests.now('select private.data_gaps_refresh()');
select tests.ok('taken out by themselves', public.birthday_get(tests.id('08')) is null);

-- ── On WhatsApp ──
reset role;
delete from public.birthdays;
update public.data_gap_settings set whatsapp_on = true, ask_from = '00:00', ask_until = '23:59:59', ask_people = array[tests.id('0a')], ask_plans = array[tests.id('0a')];
update public.whatsapp_auto_settings set test_mode = false;
insert into public.whatsapp_team_people (user_id, phone, language, only_gaps, anything) values (tests.id('0a'), '15550000001', 'en', true, true);
insert into public.whatsapp_messages (direction, contact_phone, status, body) values ('inbound', '15550000001', 'received', 'hi');
update public.data_gaps set status = 'skipped' where kind not in ('birthday', 'diet');
update public.data_gaps set status = 'skipped' where kind = 'diet' and profile_id <> tests.id('01');
select private.data_gaps_refresh();
select tests.is('they can be asked', private.data_gap_cannot_ask(tests.id('0a')), null);
select tests.ok('set up', (select count(*) > 0 from public.data_gap_settings where whatsapp_on) and (select count(*) > 0 from public.data_gaps where status = 'open' and priority < 3), (select string_agg(kind || status || tries || coalesce(ask_after::text, ''), ' ') from public.data_gaps));
select private.data_gaps_sweep();
select tests.ok('what else is missing is asked, a birthday never along with it', (select body from public.whatsapp_team_asks order by created_at desc limit 1) !~* 'birthday', (select string_agg(body, '|') from public.whatsapp_team_asks));
select tests.ok('and no birthday is asked', not exists (select 1 from public.data_gaps where kind = 'birthday' and (status = 'asked' or tries > 0)));
update public.whatsapp_team_asks set status = 'answered', answered_at = now() - interval '1 hour';
update public.data_gaps set status = 'skipped' where kind = 'diet';
select private.data_gaps_sweep();
select tests.ok('also when only birthdays are left', not exists (select 1 from public.whatsapp_team_asks where status = 'sent') and exists (select 1 from public.data_gaps where kind = 'birthday' and status = 'open'));
select tests.is('nobody is asked for someone else''s', (select count(*)::text from public.data_gaps g, private.data_gap_askers(g) where g.kind = 'birthday'), '0');
create temp table said as select private.whatsapp_capture_place(tests.id('0a'), null, jsonb_build_object('kind', 'answer', 'gap_id', (select id from public.data_gaps where kind = 'birthday' and status = 'open' order by priority, key limit 1), 'text', '9 August')) as id;
select tests.ok('said on WhatsApp: in words', (select label like '%''s birthday' and status = 'saved' from public.whatsapp_captures where id = (select id from said)), (select string_agg(label || ' ' || status, '|') from public.whatsapp_captures));
select tests.is('no message to a guest', (select count(*)::text from public.whatsapp_messages where direction = 'outbound' and contact_phone <> '15550000001'), '0');

\o
\pset format unaligned
\pset tuples_only on
select case when pass then 'ok   ' else 'FAIL ' end || label || case when pass then '' else ' -> ' || coalesce(got, 'null') end from tests.r order by n;
select count(*) filter (where pass) || ' of ' || count(*) || ' passed' from tests.r;
rollback;
