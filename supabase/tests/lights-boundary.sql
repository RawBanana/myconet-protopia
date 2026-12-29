-- Traffic lights (instance/migrations/20270420900000_protopia_traffic_lights.sql): who reads and changes them, what is behind a
-- number, whose limits they are. Needs the community's migrations too, so it isn't part of run.sh's core set. Made-up people only.
\set ON_ERROR_STOP 1
begin;
create schema tests; create table tests.r (n serial, label text, pass boolean, got text); grant usage on schema tests to public; grant all on tests.r to public; grant usage on sequence tests.r_n_seq to public;
create function tests.ok(label text, pass boolean, got text default null) returns void language sql as $$ insert into tests.r (label, pass, got) values (label, coalesce(pass, false), left(got, 300)) $$;
create function tests.try(q text) returns text language plpgsql volatile as $$ declare n int; begin execute q; get diagnostics n = row_count; return n::text; exception when others then return 'ERROR ' || sqlerrm; end $$;
create function tests.be(u text) returns void language sql as $$ select set_config('request.jwt.claims', case when u = '' then '' else json_build_object('sub', '00000000-0000-0000-0000-0000000001a' || u, 'role', 'authenticated')::text end, true), set_config('request.jwt.claim.sub', case when u = '' then '' else '00000000-0000-0000-0000-0000000001a' || u end, true) $$;
create function tests.light(k text) returns jsonb language sql as $$ select x from jsonb_array_elements(public.brain_lights_now()->'lights') x where x->>'key' = k $$;
insert into auth.users (id, email, raw_user_meta_data) select ('00000000-0000-0000-0000-0000000001a' || x)::uuid, 'lights' || x || '@example.test', json_build_object('first_name', n)::jsonb from (values ('a', 'Ada'), ('b', 'Bo'), ('c', 'Cy')) v(x, n);
update public.user_profiles set role = 'admin', approved = true where id::text ~ '1aa$';
update public.user_profiles set role = 'member', approved = true where id::text ~ '1ab$';
update public.user_profiles set role = 'circle_lead', approved = true, lead_circles = '{}' where id::text ~ '1ac$';
insert into public.deliverables (title, circle, status, due_date, created_by) values ('Boundary late task', (select slug from public.circles where archived_at is null limit 1), 'backlog', private.community_today() - 3, null),
  ('Boundary task for later', null, 'later', private.community_today() - 3, null);
insert into public.stays (check_in, check_out, source_channel) values ('2099-06-01', '2099-06-05', 'website');
alter table public.stays disable trigger user;
update public.stays set stage = 'new', stage_changed_at = now() - interval '4 days' where check_in = '2099-06-01';
alter table public.stays enable trigger user;
select private.brain_think();
set local role authenticated;

select tests.be('b');
select tests.ok('a member gets no board', public.brain_lights_now() is null);
select tests.ok('a member reads no light', (select count(*) from public.brain_lights) = 0 and (select count(*) from public.brain_light_marks) = 0);
select tests.ok('a member changes no light', tests.try($q$update public.brain_lights set green = 1$q$) = '0');
select tests.ok('a member ticks nothing', tests.try($q$insert into public.brain_light_marks (light, day) values ('town_hall', '2027-01-01')$q$) ~ 'ERROR');
select tests.be('c');
select tests.ok('a circle lead gets the board', jsonb_array_length(public.brain_lights_now()->'lights') > 20);
select tests.ok('without the admins'' numbers', tests.light('money_in_30') is null and tests.light('jobs_stopped') is null and not exists (select 1 from public.brain_lights where admin_only));
select tests.ok('late tasks are listed, later ones are not', exists (select 1 from public.brain_behind('tasks_late', current_date) where title = 'Boundary late task') and not exists (select 1 from public.brain_behind('tasks_late', current_date) where title = 'Boundary task for later'));
select tests.ok('a lead sees how many requests wait, not who', (tests.light('requests_waiting')->>'value')::int >= 1 and (select count(*) from public.brain_behind('requests_waiting', current_date)) = 0);
select tests.ok('a first guess is marked', (tests.light('beds_filled_30')->>'suggested')::boolean);
select tests.ok('a lead sets a limit', tests.try($q$update public.brain_lights set green = 70 where key = 'beds_filled_30'$q$) = '1');
select tests.ok('then it is ours', not (tests.light('beds_filled_30')->>'suggested')::boolean and (tests.light('beds_filled_30')->>'green')::numeric = 70);
select tests.ok('a lead ticks', tests.try($q$insert into public.brain_light_marks (light, day) values ('town_hall', '2099-01-03')$q$) = '1' and tests.light('town_hall')->>'day' = '2099-01-03');
select tests.ok('the tick says who', (select by_id::text ~ '1ac$' from public.brain_light_marks where light = 'town_hall' and day = '2099-01-03'));
select tests.ok('a counted number can''t be typed in', tests.try($q$insert into public.brain_light_marks (light, day, value) values ('beds_filled_30', '2027-01-01', 99)$q$) ~ 'ERROR');
select tests.ok('no light can be deleted', tests.try($q$delete from public.brain_lights$q$) ~ 'ERROR');
select tests.ok('a lead can''t hide one from the team', tests.try($q$update public.brain_lights set admin_only = true where key = 'town_hall'$q$) ~ 'ERROR');
select tests.be('a');
select tests.ok('an admin sees money', tests.light('money_in_30') is not null and tests.light('money_in_30')->>'green' is null);
select tests.ok('an admin sees which requests', (select count(*) from public.brain_behind('requests_waiting', current_date)) >= 1);
select tests.be('');
select tests.ok('signed out gets nothing', public.brain_lights_now() is null and (select count(*) from public.brain_lights) = 0);
reset role; set local role anon;
select tests.ok('visitors can''t call it', tests.try('select public.brain_lights_now()') ~ 'ERROR' and tests.try('select * from public.brain_behind(''tasks_late'', current_date)') ~ 'ERROR' and tests.try('select * from public.brain_lights') ~ 'ERROR');
reset role;
select case when pass then 'ok   ' else 'FAIL ' end || label || case when pass then '' else coalesce(' -> ' || got, '') end from tests.r order by n;
select count(*) filter (where pass) || ' of ' || count(*) || ' passed' from tests.r;
rollback;
