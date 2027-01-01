-- Here only on some weekdays, and away (instance/migrations/20270523900000_protopia_here_days.sql and 20270524900000_protopia_here_and_weekly_jobs.sql), proven on a local Postgres
-- with every core and Protopia migration and made-up people. In one transaction that is rolled back.
\set ON_ERROR_STOP 1
begin;
create schema if not exists tests; grant usage on schema tests to anon, authenticated;
create table tests.results (n serial, label text, pass boolean); grant all on tests.results to anon, authenticated; grant usage on sequence tests.results_n_seq to anon, authenticated;
create function tests.ok(label text, pass boolean) returns void language sql as $$ insert into tests.results (label, pass) values (label, coalesce(pass, false)) $$;
create function tests.id(p text) returns uuid language sql immutable as $$ select ('00000000-0000-0000-0000-0000000000' || p)::uuid $$;
create function tests.d() returns date language sql stable security definer as $$ select private.community_today() $$;
create function tests.here(p text, d date) returns boolean language sql stable security definer as $$ select exists (select 1 from private.schedule_here(d) h where h.profile_id = tests.id(p)) $$;
create function tests.eats(p text, d date) returns boolean language sql stable security definer as $$ select exists (select 1 from private.schedule_eaters(d) h where h.profile_id = tests.id(p)) $$;
-- The Monday after next week, so nothing here depends on the day it runs
create function tests.mon() returns date language sql stable security definer as $$ select tests.d() + 15 - extract(isodow from tests.d())::int $$;
grant execute on all functions in schema tests to anon, authenticated;

insert into auth.users (id, email, raw_user_meta_data) select tests.id(x), x || '@example.test', jsonb_build_object('first_name', n) from (values ('0a', 'Ada'), ('01', 'Cook'), ('02', 'Mia')) v(x, n);
update public.user_profiles set role = 'admin', approved = true where id = tests.id('0a');
insert into public.presence (profile_id, presence, starts_on, note) select tests.id(x), 'on_site', tests.d() - 30, 'made up' from unnest(array['0a', '01', '02']) x;
insert into public.schedule_people (profile_id, here_days) values (tests.id('01'), '{1,2,3,4,5}') on conflict (profile_id) do update set here_days = excluded.here_days;
insert into public.schedule_days_off (profile_id, name, kind, starts_on, ends_on) values
  (tests.id('02'), 'Mia', 'away', tests.mon(), tests.mon() + 1), (tests.id('01'), 'Cook', 'off', tests.mon() + 2, tests.mon() + 2), (tests.id('02'), 'Mia', 'off', tests.mon() + 2, tests.mon() + 2);

select tests.ok('weekdays: here on Friday, not on Saturday and Sunday, back on Monday', tests.here('01', tests.mon() + 4) and not tests.here('01', tests.mon() + 5) and not tests.here('01', tests.mon() + 6) and tests.here('01', tests.mon() + 7));
select tests.ok('the kitchen counts the same', tests.eats('01', tests.mon() + 4) and not tests.eats('01', tests.mon() + 5));
select tests.ok('Monday isn''t a first day', (select not h.arriving from private.schedule_here(tests.mon() + 7) h where h.profile_id = tests.id('01')));
select tests.ok('no set days: here at the weekend too', tests.here('02', tests.mon() + 5) and tests.eats('02', tests.mon() + 5));
select tests.ok('away: not here, back the day after', not tests.here('02', tests.mon()) and not tests.eats('02', tests.mon() + 1) and tests.here('02', tests.mon() + 2));
select tests.ok('a day off: not here for someone with set days, here for someone who lives here', not tests.here('01', tests.mon() + 2) and tests.here('02', tests.mon() + 2));

update public.community_settings set member_tiers = true where id;
-- On site now: today is one of their days, or not
select set_config('request.jwt.claim.sub', tests.id('0a')::text, true), set_config('request.jwt.claims', json_build_object('sub', tests.id('0a'), 'role', 'authenticated')::text, true);
update public.schedule_people set here_days = array[extract(isodow from tests.d())::smallint] where profile_id = tests.id('01');
set local role authenticated;
select tests.ok('on site now: on their day', (select count(*) from public.people_on_site() where id = tests.id('01')) = 1 and (select on_site from public.tier_counts()) = 3);
reset role;
update public.schedule_people set here_days = array[extract(isodow from tests.d() + 1)::smallint] where profile_id = tests.id('01');
insert into public.schedule_days_off (profile_id, name, kind, starts_on, ends_on) values (tests.id('02'), 'Mia', 'away', tests.d(), tests.d());
set local role authenticated;
select tests.ok('on site now: not on another day, nor while away', (select count(*) from public.people_on_site() where id in (tests.id('01'), tests.id('02'))) = 0 and (select on_site from public.tier_counts()) = 1);
-- Everyone with a stay, also who is away, for the team's settings and the People page; the brain counts like the kitchen
select tests.ok('people on: without all, only who is here', (select count(*) from public.schedule_people_on(tests.d())) = 1);
select tests.ok('people on, all: away with their next day here and their weekdays', (select count(*) from public.schedule_people_on(tests.d(), true)) = 3
  and (select not p.here and p.back = tests.d() + 1 and p.here_days is not null from public.schedule_people_on(tests.d(), true) p where p.profile_id = tests.id('01'))
  and (select not p.here and p.back = tests.d() + 1 and p.here_days is null from public.schedule_people_on(tests.d(), true) p where p.profile_id = tests.id('02'))
  and (select p.here and p.back is null from public.schedule_people_on(tests.d(), true) p where p.profile_id = tests.id('0a')));
reset role;
select tests.ok('the brain counts one person on site', private.brain_value('people_on_site') = 1);
select tests.ok('what they may open stays', (select count(*) from private.on_site_now() where profile_id in (tests.id('01'), tests.id('02'))) = 2);

select case when pass then 'ok   ' else 'FAIL ' end || label from tests.results order by n;
select count(*) filter (where pass) || ' of ' || count(*) || ' passed' from tests.results;
rollback;
