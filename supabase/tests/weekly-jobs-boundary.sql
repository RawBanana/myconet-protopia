-- Jobs by the week (instance/migrations/20270524900000_protopia_here_and_weekly_jobs.sql), proven on a local Postgres with
-- every core and Protopia migration and made-up people. In one transaction that is rolled back.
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
create function tests.job(p text) returns uuid language sql stable security definer as $$ select id from public.schedule_duties where name = p $$;
create function tests.on(p text, p_source text default null) returns text language sql stable security definer as $$
  select coalesce(string_agg(extract(isodow from day) || ':' || name, ' ' order by day, name), '') from public.schedule_slots where duty_id = tests.job(p) and week_start = tests.mon() and source = coalesce(p_source, source) $$;
create function tests.says(p text, p_on boolean default true, p_week date default null) returns text language plpgsql as $$
begin return public.schedule_sign_up(tests.job(p), coalesce(p_week, tests.mon()), p_on)::text; exception when others then return sqlerrm; end $$;
create function tests.as_user(p text) returns void language plpgsql as $$ begin
  perform set_config('request.jwt.claim.sub', tests.id(p)::text, true), set_config('request.jwt.claims', json_build_object('sub', tests.id(p), 'role', 'authenticated')::text, true); end $$;
grant execute on all functions in schema tests to anon, authenticated;

delete from public.schedule_regulars;
insert into auth.users (id, email, raw_user_meta_data) select tests.id(x), x || '@example.test', jsonb_build_object('first_name', n) from (values ('01', 'Mia'), ('02', 'Tom'), ('03', 'Nora'), ('04', 'Gone'), ('05', 'Lee')) v(x, n);
update public.user_profiles set approved = true where id in (select tests.id(x) from unnest(array['01', '02', '03', '04', '05']) x);
insert into public.presence (profile_id, presence, starts_on, note) select tests.id(x), 'on_site', tests.d() - 30, 'made up' from unnest(array['01', '02', '03', '05']) x;
insert into public.schedule_people (profile_id, stay_type, sections, in_rota, max_per_week) select tests.id(x), 'volunteer', '{meal,crew,role}', true, case when x = '01' then 2 end from unnest(array['01', '02', '03', '05']) x
 on conflict (profile_id) do update set stay_type = excluded.stay_type, sections = excluded.sections, in_rota = true, max_per_week = excluded.max_per_week;
create function tests.who(p text, p_week date) returns text[] language sql stable security definer as $$
  select coalesce(array_agg(distinct name order by name), '{}') from public.schedule_slots where duty_id = tests.job(p) and week_start = p_week $$;
create function tests.jobs(p_week date) returns table (name text, n bigint) language sql stable security definer as $$
  select s.name, count(distinct s.duty_id) from public.schedule_slots s join public.schedule_duties d on d.id = s.duty_id where d.weekly_from is not null and s.week_start = p_week group by 1 $$;
-- Five jobs for four people; the team put Nora on the chickens, and she's away on Wednesday
update public.schedule_duties set active = name in ('Dinner', 'Lunch', 'Garden gnome: chickens + compost', 'Sweeping overlord', 'Feed the dog and cats', 'Walkway sweeper', 'Yoga shala: bathroom + sweep');
insert into public.schedule_regulars (duty_id, profile_id, name, days) values (tests.job('Garden gnome: chickens + compost'), tests.id('03'), 'Nora', '{1,3,5,7}');
insert into public.schedule_days_off (profile_id, name, kind, starts_on, ends_on) values (tests.id('03'), 'Nora', 'away', tests.mon() + 2, tests.mon() + 2);
select private.schedule_fill(tests.mon()), private.schedule_fill(tests.mon() + 7), private.schedule_fill(tests.mon() + 14) \g /dev/null

select tests.ok('one person has a job all week', cardinality(tests.who('Sweeping overlord', tests.mon())) = 1 and cardinality(tests.who('Feed the dog and cats', tests.mon())) = 1
  and (select count(*) from public.schedule_slots where duty_id = tests.job('Sweeping overlord') and week_start = tests.mon()) = 7);
select tests.ok('someone else each week', not tests.who('Sweeping overlord', tests.mon()) && tests.who('Sweeping overlord', tests.mon() + 7) and not tests.who('Sweeping overlord', tests.mon() + 7) && tests.who('Sweeping overlord', tests.mon() + 14)
  and not tests.who('Feed the dog and cats', tests.mon()) && tests.who('Feed the dog and cats', tests.mon() + 7));
select tests.ok('a regular keeps theirs; only the day they''re away goes to someone else', tests.on('Garden gnome: chickens + compost', 'regular') = '1:Nora 5:Nora 7:Nora'
  and (select count(*) from public.schedule_slots where duty_id = tests.job('Garden gnome: chickens + compost') and week_start = tests.mon()) = 8);
select tests.ok('shared out: nobody without one', (select count(*) from tests.jobs(tests.mon())) = 4 and (select max(n) from tests.jobs(tests.mon())) <= 2);
select tests.ok('most turns a week: a job counts as one', (select count(distinct s.duty_id) filter (where d.section = 'role') + count(*) filter (where d.section <> 'role')
   from public.schedule_slots s join public.schedule_duties d on d.id = s.duty_id where s.week_start = tests.mon() and s.profile_id = tests.id('01')) <= 2);
select tests.ok('meals go by the day as before', (select count(distinct s.name) from public.schedule_slots s where s.duty_id = tests.job('Dinner') and s.week_start = tests.mon()) > 1);
select tests.ok('a week before the change goes by the day', (select count(*) from public.schedule_slots s where s.week_start < '2027-01-04' and s.duty_id = tests.job('Sweeping overlord')) = 0);

-- Set by hand, and away for a day in a week that is published: everyone else keeps their job
create table tests.kept as select id, duty_id, day, name from public.schedule_slots where false;
update public.schedule_weeks set status = 'published' where week_start = tests.mon();
update public.user_profiles set role = 'admin', approved = true where id = tests.id('05');
select tests.as_user('05'); set local role authenticated;
select public.schedule_set_cell(tests.mon() + d, tests.job('Yoga shala: bathroom + sweep'), '{Lee}') from unnest(array[0, 2, 4]) d \g /dev/null
reset role;
insert into tests.kept (id, duty_id, day, name) select id, duty_id, day, name from public.schedule_slots s where week_start = tests.mon() and duty_id in (tests.job('Sweeping overlord'), tests.job('Feed the dog and cats'));
insert into public.schedule_days_off (profile_id, name, kind, starts_on, ends_on)
select profile_id, name, 'away', day, day from public.schedule_slots where duty_id = tests.job('Sweeping overlord') and day = tests.mon() + 1;
select private.schedule_fill(tests.mon()) \g /dev/null
select tests.ok('away for a day: only that day goes to someone else', (select count(*) from tests.kept k where k.duty_id = tests.job('Sweeping overlord') and exists (select 1 from public.schedule_slots s where s.duty_id = k.duty_id and s.day = k.day and s.name = k.name)) = 6
  and (select count(*) from public.schedule_slots where duty_id = tests.job('Sweeping overlord') and week_start = tests.mon()) = 7);
select tests.ok('the animals are fed every day', (select count(distinct day) from public.schedule_slots where duty_id = tests.job('Feed the dog and cats') and week_start = tests.mon()) = 7);
select tests.ok('by hand stays', tests.on('Yoga shala: bathroom + sweep', 'hand') = '1:Lee 3:Lee 5:Lee' and tests.on('Yoga shala: bathroom + sweep') = '1:Lee 3:Lee 5:Lee');

-- Taking an open one, and giving it back
update public.schedule_people set in_rota = false where profile_id in (select tests.id(x) from unnest(array['01', '02', '03', '05']) x);
select private.schedule_fill(tests.mon() + 21) \g /dev/null
select tests.ok('nobody to pick: open', tests.who('Sweeping overlord', tests.mon() + 21) = '{}');
select tests.as_user('02'); set local role authenticated;
select tests.ok('signing up takes the week', tests.says('Sweeping overlord', true, tests.mon() + 21) = '7');
select tests.ok('once is enough', tests.says('Sweeping overlord', true, tests.mon() + 21) like 'Nothing is open%');
select tests.ok('not a meal', tests.says('Dinner') like 'This job isn''t%');
select tests.ok('not a week that is over', tests.says('Sweeping overlord', true, tests.d() - 21) = 'That week is over');
select tests.as_user('01');
select tests.ok('someone has it', tests.says('Sweeping overlord', true, tests.mon() + 21) like 'Nothing is open%');
select tests.ok('nobody gives back someone else''s', tests.says('Sweeping overlord', false, tests.mon() + 21) like 'You didn''t sign up%');
select tests.as_user('04');
select tests.ok('not for someone who isn''t here', tests.says('Walkway sweeper', true, tests.mon() + 21) like 'You''re not here%');
reset role;
select private.schedule_fill(tests.mon() + 21) \g /dev/null
select tests.ok('filling the week again keeps a sign-up', tests.who('Sweeping overlord', tests.mon() + 21) = '{Tom}');
select tests.as_user('02'); set local role authenticated;
select tests.ok('giving it back', tests.says('Sweeping overlord', false, tests.mon() + 21) = '7');
reset role;
select tests.ok('open again', tests.who('Sweeping overlord', tests.mon() + 21) = '{}');
set local role anon;
select tests.ok('signed out: no', tests.says('Sweeping overlord') like 'permission denied%');
reset role;

-- The daily job, a week per run (instance/migrations/20270525900000_protopia_schedule_a_week_at_a_time.sql)
update public.schedule_settings set is_on = true, weeks_ahead = 4;
create function tests.swept() returns bigint language sql stable security definer as $$ select count(*) from public.schedule_weeks where swept_on = tests.d() $$;
create temp table runs as select 0 as n, false as did, 0::bigint as swept where false;
do $$ begin for i in 1..6 loop insert into runs select i, private.schedule_sweep(), 0; update runs set swept = tests.swept() where n = i; end loop; end $$;
select tests.ok('the daily job does one week per run', (select array_agg(swept order by n) from runs) = '{1,2,3,4,5,5}');
select tests.ok('and stops when every week is done', (select array_agg(did order by n) from runs) = '{t,t,t,t,t,f}');
select tests.ok('every week is filled', (select count(distinct week_start) from public.schedule_slots where week_start >= tests.mon() - 14) >= 5);
select tests.ok('this week is published', (select status from public.schedule_weeks where week_start = tests.mon() - 14) = 'published');
select tests.ok('the weeks after next stay a draft', (select count(*) from public.schedule_weeks where week_start > tests.mon() and swept_on = tests.d() and status <> 'draft') = 0);
select tests.ok('a daily job with several runs counts as daily', private.pulse_patience('*/5 12 * * *') = interval '26 hours' and private.pulse_patience('*/5 * * * *') = interval '20 minutes' and private.pulse_patience('0 12 * * 1') = interval '8 days');

select case when pass then 'ok   ' else 'FAIL ' end || label from tests.results order by n;
select count(*) filter (where pass) || ' of ' || count(*) || ' passed' from tests.results;
rollback;
