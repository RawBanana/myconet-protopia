-- A guest asks for other dates and the team answers (20270127000000_stay_asked_dates.sql), proven on a local Postgres
-- with made-up people. Run it with supabase/tests/run.sh stay-asked-dates-boundary.sql (it refuses any host but 127.0.0.1 /
-- localhost). Everything happens in one transaction that is rolled back. Prints only test names and counts.

\set ON_ERROR_STOP 1
begin;
-- The bookings → stays trigger is deferred to commit; here it fires after each statement, as it would at commit
set constraints all immediate;
-- "Today" as the community has it (no time zone set: UTC), whatever the machine running this says
set local timezone = 'UTC';

create schema if not exists tests;
grant usage on schema tests to anon, authenticated, service_role;
create table tests.results (n serial, label text, pass boolean);
grant insert, select on tests.results to anon, authenticated, service_role;
grant usage on sequence tests.results_n_seq to anon, authenticated, service_role;
create function tests.err(q text) returns text language plpgsql as $$
begin execute q; return 'ok'; exception when others then return sqlstate; end $$;
create function tests.ok(label text, pass boolean) returns void language sql as $$
  insert into tests.results (label, pass) values (label, coalesce(pass, false)) $$;
grant execute on all functions in schema tests to anon, authenticated, service_role;

-- ── Made-up people, rooms, stays and their room bookings ──────────────────────
insert into auth.users (id, email, raw_user_meta_data) values
  ('00000000-0000-0000-0000-00000000000a', 'a@example.test', '{"first_name":"Ada"}'),
  ('00000000-0000-0000-0000-00000000000b', 'h@example.test', '{"first_name":"Hal"}'),
  ('00000000-0000-0000-0000-00000000000d', 'm@example.test', '{"first_name":"Mia"}'),
  ('00000000-0000-0000-0000-00000000000f', 'o@example.test', '{"first_name":"Oli"}'),
  ('00000000-0000-0000-0000-000000000010', 'g@example.test', '{"first_name":"Gus"}');
insert into public.circles (slug, name) values ('hospitality', 'Hospitality') on conflict do nothing;
update public.circles set duties = '{hosting}' where slug = 'hospitality';
update public.user_profiles set role = 'admin' where id = '00000000-0000-0000-0000-00000000000a';
update public.user_profiles set role = 'circle_lead', lead_circles = '{hospitality}' where id = '00000000-0000-0000-0000-00000000000b';
update public.user_profiles set role = 'member' where id in ('00000000-0000-0000-0000-00000000000d', '00000000-0000-0000-0000-00000000000f',
  '00000000-0000-0000-0000-000000000010');

-- The seed runs as the admin (bookings_guard lets an admin move a booking)
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000a', true);
insert into public.booking_items (id, name, category, requires_approval) values
  ('00000000-0000-0000-0000-0000000000a1', 'Room one', 'accommodation', false),
  ('00000000-0000-0000-0000-0000000000a2', 'Shared room', 'accommodation', false),
  ('00000000-0000-0000-0000-0000000000a3', 'Room three', 'accommodation', false);
insert into public.bookings (id, item_id, user_id, starts_at, ends_at, note) values
  ('00000000-0000-0000-0000-0000000000e1', '00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-00000000000d', '2027-03-01 00:00Z', '2027-03-20 00:00Z', 'Stay 1'),
  ('00000000-0000-0000-0000-0000000000e2', '00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-00000000000f', '2027-03-20 00:00Z', '2027-03-30 00:00Z', 'Stay 2'),
  ('00000000-0000-0000-0000-0000000000e3', '00000000-0000-0000-0000-0000000000a2', '00000000-0000-0000-0000-00000000000d', '2027-04-01 00:00Z', '2027-04-10 00:00Z', 'Stays 3 and 4'),
  ('00000000-0000-0000-0000-0000000000e5', '00000000-0000-0000-0000-0000000000a3', '00000000-0000-0000-0000-000000000010',
     ((current_date - 10)::timestamp at time zone 'UTC'), ((current_date + 5)::timestamp at time zone 'UTC'), 'Stay 5');
-- s1 and s2 back to back in Room one; s3 and s4 share a room; s5 is on site now; s6 is still a request
insert into public.stays (id, booker_id, item_id, booking_id, check_in, check_out, stage, source_channel) values
  ('00000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-00000000000d', '00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000e1', '2027-03-01', '2027-03-20', 'fully_paid', 'website'),
  ('00000000-0000-0000-0000-0000000000b2', '00000000-0000-0000-0000-00000000000f', '00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000e2', '2027-03-20', '2027-03-30', 'deposit_paid', 'website'),
  ('00000000-0000-0000-0000-0000000000b3', '00000000-0000-0000-0000-00000000000d', '00000000-0000-0000-0000-0000000000a2', '00000000-0000-0000-0000-0000000000e3', '2027-04-01', '2027-04-10', 'fully_paid', 'website'),
  ('00000000-0000-0000-0000-0000000000b4', '00000000-0000-0000-0000-000000000010', '00000000-0000-0000-0000-0000000000a2', '00000000-0000-0000-0000-0000000000e3', '2027-04-01', '2027-04-10', 'fully_paid', 'website'),
  ('00000000-0000-0000-0000-0000000000b5', '00000000-0000-0000-0000-000000000010', '00000000-0000-0000-0000-0000000000a3', '00000000-0000-0000-0000-0000000000e5', current_date - 10, current_date + 5, 'on_site', 'website'),
  ('00000000-0000-0000-0000-0000000000b6', '00000000-0000-0000-0000-00000000000f', null, null, '2027-05-01', '2027-05-05', 'new', 'website');

create function tests.stay(p uuid) returns text language sql as $$ select check_in || '/' || check_out || '/' || stage from public.stays where id = p $$;
create function tests.room(p uuid) returns text language sql as $$ select (starts_at at time zone 'UTC')::date || '/' || (ends_at at time zone 'UTC')::date from public.bookings where id = p $$;

create function tests.asked(p uuid) returns text language sql security definer as $$ select coalesce(asked_check_in::text, '-') || '/' || coalesce(asked_check_out::text, '-') from public.stays where id = p $$;

-- ── The guest asks (the private link's route writes with the service role, after checking the token) ─────────────
set local role service_role;
select tests.ok('service role: records what s1''s booker asked for', tests.err($q$update public.stays set asked_check_in = '2027-03-01', asked_check_out = '2027-03-25', asked_at = now(), asked_note = 'My flight changed' where id = '00000000-0000-0000-0000-0000000000b1'$q$) = 'ok');
select tests.ok('  leaving before arriving can''t be asked', tests.err($q$update public.stays set asked_check_in = '2027-03-10', asked_check_out = '2027-03-09' where id = '00000000-0000-0000-0000-0000000000b2'$q$) = '23514');
select tests.ok('  half an ask (one day only) can''t be kept', tests.err($q$update public.stays set asked_check_in = '2027-03-10' where id = '00000000-0000-0000-0000-0000000000b2'$q$) = '23514');

-- ── Who may write it from the portal ──────────────────────────────────────────
set local role anon;
select tests.ok('visitor: cannot ask', tests.err($q$update public.stays set asked_check_in = '2027-03-20', asked_check_out = '2027-03-29' where id = '00000000-0000-0000-0000-0000000000b2'$q$) in ('42501', 'ok')
  and tests.asked('00000000-0000-0000-0000-0000000000b2') = '-/-');
set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000f', true);
-- Refused (42501) or not theirs to update (row security: 0 rows); either way nothing is written
select tests.ok('the guest, signed in: cannot write it on the stay directly', tests.err($q$update public.stays set asked_check_in = '2027-03-20', asked_check_out = '2027-03-29' where id = '00000000-0000-0000-0000-0000000000b2'$q$) in ('42501', 'ok')
  and tests.asked('00000000-0000-0000-0000-0000000000b2') = '-/-');
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000b', true);
select tests.ok('hospitality lead: cannot clear it (Decline is an admin''s)', tests.err($q$update public.stays set asked_check_in = null, asked_check_out = null where id = '00000000-0000-0000-0000-0000000000b1'$q$) in ('42501', 'ok')
  and tests.asked('00000000-0000-0000-0000-0000000000b1') = '2027-03-01/2027-03-25');

-- ── An admin answers ──────────────────────────────────────────────────────────
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000a', true);
select tests.ok('approve into the next guest''s nights is refused', tests.err($q$select public.stay_change_dates('00000000-0000-0000-0000-0000000000b1', '2027-03-01', '2027-03-25')$q$) = '23P01');
select tests.ok('  the ask is still there to answer', tests.asked('00000000-0000-0000-0000-0000000000b1') = '2027-03-01/2027-03-25'
  and tests.stay('00000000-0000-0000-0000-0000000000b1') = '2027-03-01/2027-03-20/fully_paid');
select tests.ok('admin: Decline clears it', tests.err($q$update public.stays set asked_check_in = null, asked_check_out = null, asked_at = null, asked_note = null where id = '00000000-0000-0000-0000-0000000000b1'$q$) = 'ok'
  and tests.asked('00000000-0000-0000-0000-0000000000b1') = '-/-'
  and tests.stay('00000000-0000-0000-0000-0000000000b1') = '2027-03-01/2027-03-20/fully_paid');

-- Asked again, for dates that fit: Approve moves the stay and its room, and the ask is answered
reset role;
update public.stays set asked_check_in = '2027-02-25', asked_check_out = '2027-03-20', asked_at = now() where id = '00000000-0000-0000-0000-0000000000b1';
set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000a', true);
select tests.ok('admin: approves the asked dates', tests.err($q$select public.stay_change_dates('00000000-0000-0000-0000-0000000000b1', '2027-02-25', '2027-03-20')$q$) = 'ok');
select tests.ok('  the stay and its room have them', tests.stay('00000000-0000-0000-0000-0000000000b1') = '2027-02-25/2027-03-20/fully_paid'
  and tests.room('00000000-0000-0000-0000-0000000000e1') = '2027-02-25/2027-03-20');
select tests.ok('  the ask is cleared', tests.asked('00000000-0000-0000-0000-0000000000b1') = '-/-'
  and (select asked_at is null and asked_note is null from public.stays where id = '00000000-0000-0000-0000-0000000000b1'));

-- Any change of dates answers it (Change dates, dragging on the calendar both call stay_change_dates)
reset role;
update public.stays set asked_check_in = current_date - 10, asked_check_out = current_date + 9, asked_at = now() where id = '00000000-0000-0000-0000-0000000000b5';
set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000a', true);
select tests.ok('admin: on site, other dates than asked also clear it', tests.err(format($q$select public.stay_change_dates('00000000-0000-0000-0000-0000000000b5', %L, %L)$q$, current_date - 10, current_date + 7)) = 'ok'
  and tests.asked('00000000-0000-0000-0000-0000000000b5') = '-/-'
  and tests.stay('00000000-0000-0000-0000-0000000000b5') = (current_date - 10) || '/' || (current_date + 7) || '/on_site');
select tests.ok('the guest still cannot call stay_change_dates', (select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000d', true)) is not null
  and tests.err($q$select public.stay_change_dates('00000000-0000-0000-0000-0000000000b3', '2027-04-01', '2027-04-12')$q$) = '42501');

-- Asking and answering write a line in the stay's history (instance/migrations/20270428900000_protopia_stay_date_lines.sql)
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000a', true);
select tests.ok('admin: the answer is kept in the history', tests.err($q$insert into public.stay_events (stay_id, kind, body) values ('00000000-0000-0000-0000-0000000000b1', 'dates_answered', 'Approved')$q$) = 'ok');
reset role;
set local role service_role;
select tests.ok('the server: the question is kept in the history', tests.err($q$insert into public.stay_events (stay_id, kind, body) values ('00000000-0000-0000-0000-0000000000b1', 'dates_asked', 'Asked')$q$) = 'ok');
select tests.ok('  a kind nobody knows is still refused', tests.err($q$insert into public.stay_events (stay_id, kind) values ('00000000-0000-0000-0000-0000000000b1', 'something')$q$) = '23514');

-- Safe to run again
reset role;
\i supabase/migrations/20270127000000_stay_asked_dates.sql
select tests.ok('the migration runs again', true);

-- ── Results ───────────────────────────────────────────────────────────────────
select (case when pass then 'pass  ' else 'FAIL  ' end) || label as result from tests.results order by n;
select count(*) filter (where pass) as passed, count(*) filter (where not pass) as failed from tests.results;
rollback;
