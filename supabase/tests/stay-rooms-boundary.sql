-- One stay through several rooms, and people added by the team (instance/migrations/20270330900000_protopia_stay_rooms.sql),
-- proven on a local Postgres with every core and Protopia migration and made-up people. In one transaction that is
-- rolled back. Prints only test names and counts.

\set ON_ERROR_STOP 1
begin;
-- The bookings → stays trigger is deferred to commit; here it fires after each statement, as it would at commit
set constraints all immediate;

create schema if not exists tests;
grant usage on schema tests to anon, authenticated, service_role;
create table tests.results (n serial, label text, pass boolean);
create table tests.kept (k text primary key, v jsonb);
grant all on tests.results, tests.kept to anon, authenticated, service_role;
grant usage on sequence tests.results_n_seq to anon, authenticated, service_role;
create function tests.err(q text) returns text language plpgsql as $$ begin execute q; return 'ok'; exception when others then return sqlstate; end $$;
create function tests.msg(q text) returns text language plpgsql as $$ begin execute q; return 'ok'; exception when others then return sqlerrm; end $$;
create function tests.ok(label text, pass boolean) returns void language sql as $$ insert into tests.results (label, pass) values (label, coalesce(pass, false)) $$;
grant execute on all functions in schema tests to anon, authenticated, service_role;
-- Short names: b1 is a stay, a1 a room, d a day of March 2027
create function tests.id(p text) returns uuid language sql immutable as $$ select ('00000000-0000-0000-0000-0000000000' || p)::uuid $$;
create function tests.plan(p uuid) returns text language sql security definer as $$
  select string_agg(coalesce(i.code, 'none') || ' ' || to_char(b.starts_on, 'FMDD') || '-' || to_char(b.ends_on, 'FMDD') || case when k.id is null then '?' else '' end, ', ' order by b.starts_on)
    from private.stay_beds b left join public.booking_items i on i.id = b.item_id left join public.bookings k on k.id = b.booking_id and k.status in ('pending', 'confirmed') and k.item_id = b.item_id
     and k.starts_at <= (b.starts_on::timestamp at time zone 'UTC') and k.ends_at >= (b.ends_on::timestamp at time zone 'UTC') where b.stay_id = p $$;
create function tests.held(p_code text) returns text language sql security definer as $$
  select coalesce(string_agg(to_char(k.starts_at at time zone 'UTC', 'FMDD') || '-' || to_char(k.ends_at at time zone 'UTC', 'FMDD'), ', ' order by k.starts_at), 'free')
    from public.bookings k join public.booking_items i on i.id = k.item_id where i.code = p_code and k.status in ('pending', 'confirmed') and k.starts_at >= '2027-03-01' $$;

insert into auth.users (id, email, raw_user_meta_data) values
  (tests.id('0a'), 'a@example.test', '{"first_name":"Ada"}'), (tests.id('0d'), 'm@example.test', '{"first_name":"Mia"}'),
  (tests.id('0f'), 'o@example.test', '{"first_name":"Oli"}'), (tests.id('10'), 'g@example.test', '{"first_name":"Gus"}');
update public.user_profiles set role = 'admin', approved = true where id = tests.id('0a');
update public.user_profiles set role = 'member', approved = true where id in (tests.id('0d'), tests.id('0f'), tests.id('10'));
select set_config('request.jwt.claim.sub', tests.id('0a')::text, true), set_config('request.jwt.claims', json_build_object('sub', tests.id('0a'), 'role', 'authenticated')::text, true);
insert into public.booking_items (id, name, code, capacity, category, requires_approval) values
  (tests.id('a1'), 'Test room 1', 'T1', 2, 'accommodation', false), (tests.id('a2'), 'Test room 2', 'T2', 2, 'accommodation', false),
  (tests.id('a3'), 'Test room 3', 'T3', 2, 'accommodation', true), (tests.id('a4'), 'Test bed', 'T4', 1, 'accommodation', false);
insert into public.bookings (id, item_id, user_id, starts_at, ends_at) values
  (tests.id('e1'), tests.id('a1'), tests.id('0d'), '2027-03-01', '2027-03-20'), (tests.id('e2'), tests.id('a2'), tests.id('0f'), '2027-03-10', '2027-03-15'),
  (tests.id('e4'), tests.id('a4'), tests.id('10'), '2027-03-01', '2027-03-05');
insert into public.stays (id, booker_id, item_id, booking_id, check_in, check_out, stage) values
  (tests.id('b1'), tests.id('0d'), tests.id('a1'), tests.id('e1'), '2027-03-01', '2027-03-20', 'fully_paid'),
  (tests.id('b2'), tests.id('0f'), tests.id('a2'), tests.id('e2'), '2027-03-10', '2027-03-15', 'confirmed'),
  (tests.id('b4'), tests.id('10'), tests.id('a4'), tests.id('e4'), '2027-03-01', '2027-03-05', 'confirmed'),
  (tests.id('b6'), tests.id('10'), null, null, '2027-03-22', '2027-03-25', 'new');
insert into public.stay_people (stay_id, profile_id, is_booker, first_name) values
  (tests.id('b1'), tests.id('0d'), true, 'Mia'), (tests.id('b2'), tests.id('0f'), true, 'Oli'), (tests.id('b4'), tests.id('10'), true, 'Gus'), (tests.id('b6'), tests.id('10'), true, 'Gus');

-- ── Who may ───────────────────────────────────────────────────────────────────
set local role authenticated;
select set_config('request.jwt.claim.sub', tests.id('0d')::text, true), set_config('request.jwt.claims', json_build_object('sub', tests.id('0d'), 'role', 'authenticated')::text, true);
select tests.ok('member: can''t move their own stay', tests.err(format('select public.stay_move(%L, %L)', tests.id('b1'), tests.id('a3'))) = '42501');
select tests.ok('member: can''t set a room plan', tests.err(format($q$select public.stay_rooms_set(%L, '[]')$q$, tests.id('b1'))) = '42501');
select tests.ok('member: can''t add anyone', tests.err($q$select public.stay_add('Zoe Testing')$q$) = '42501');
select tests.ok('member: can''t change someone''s details', tests.err(format($q$select public.person_details_set(%L, p_phone => '+50688880000')$q$, tests.id('0f'))) = '42501');
select tests.ok('member: can''t write the rooms directly', tests.err(format($q$insert into public.stay_rooms values (%L, '2027-03-01', '2027-03-02', null, null)$q$, tests.id('b1'))) = '42501');
select set_config('request.jwt.claim.sub', tests.id('0a')::text, true), set_config('request.jwt.claims', json_build_object('sub', tests.id('0a'), 'role', 'authenticated')::text, true);

-- ── Room, then room, then room ────────────────────────────────────────────────
select tests.ok('admin: from the 5th in another room', tests.err(format($q$select public.stay_move(%L, %L, '2027-03-05')$q$, tests.id('b1'), tests.id('a4'))) = 'ok');
select tests.ok('  both rooms are booked for their nights', tests.plan(tests.id('b1')) = 'T1 1-5, T4 5-20' and tests.held('T1') = '1-5');
select tests.ok('  their stay keeps its dates, and its room is the first until they arrive',
  (select item_id = tests.id('a1') and check_in = '2027-03-01' and check_out = '2027-03-20' from public.stays where id = tests.id('b1')));
select tests.ok('admin: from the 12th in a third, which needs approval', tests.err(format($q$select public.stay_move(%L, %L, '2027-03-12')$q$, tests.id('b1'), tests.id('a3'))) = 'ok');
select tests.ok('  three rooms in a row', tests.plan(tests.id('b1')) = 'T1 1-5, T4 5-12, T3 12-20' and tests.held('T4') = '1-5, 5-12');
select tests.ok('a taken room is refused, with who is there', tests.msg(format($q$select public.stay_move(%L, %L, '2027-03-08')$q$, tests.id('b1'), tests.id('a2'))) = 'T2 is taken: Oli (10 Mar to 15 Mar)');
select tests.ok('  and nothing moved', tests.plan(tests.id('b1')) = 'T1 1-5, T4 5-12, T3 12-20');
select tests.ok('admin: in another room for two nights, then back', tests.err(format($q$select public.stay_move(%L, %L, '2027-03-14', '2027-03-16')$q$, tests.id('b1'), tests.id('a1'))) = 'ok'
  and tests.plan(tests.id('b1')) = 'T1 1-5, T4 5-12, T3 12-14, T1 14-16, T3 16-20');
select tests.ok('the rooms on a day: the bed list knows the later ones',
  (select count(*) = 1 from public.bed_board('2027-03-15') where stay_id = tests.id('b1') and code = 'T1') and (select count(*) = 0 from public.bed_board('2027-03-15') where stay_id = tests.id('b1') and code is null));
reset role;
select tests.ok('a later room isn''t counted as one more person', (select count(*) = 1 from private.on_site_on('2027-03-13') where profile_id = tests.id('0d')));
set local role authenticated;

-- ── Dates of a stay with several rooms ────────────────────────────────────────
insert into tests.kept select 'undo', public.stay_rooms_set(tests.id('b1'), jsonb_build_array(jsonb_build_object('item', tests.id('a1'), 'from', '2027-03-01', 'to', '2027-03-07'), jsonb_build_object('item', tests.id('a3'), 'from', '2027-03-07', 'to', '2027-03-20')));
select tests.ok('the whole plan at once', tests.plan(tests.id('b1')) = 'T1 1-7, T3 7-20' and tests.held('T4') = '1-5');
select tests.ok('  its "was" puts it all back', tests.err($q$select public.stay_rooms_set((v->>'stay')::uuid, v->'was') from tests.kept where k = 'undo'$q$) = 'ok'
  and tests.plan(tests.id('b1')) = 'T1 1-5, T4 5-12, T3 12-14, T1 14-16, T3 16-20');
select public.stay_change_dates(tests.id('b1'), '2027-03-06', '2027-03-15');
select tests.ok('new dates: rooms outside them go, the ends follow', tests.plan(tests.id('b1')) = 'T4 6-12, T3 12-14, T1 14-15' and tests.held('T1') = '14-15');
select tests.ok('a hole between two rooms is refused', tests.err(format($q$select public.stay_rooms_set(%L, '[{"item": "%s", "from": "2027-03-06", "to": "2027-03-08"}, {"item": "%s", "from": "2027-03-09", "to": "2027-03-15"}]')$q$, tests.id('b1'), tests.id('a1'), tests.id('a3'))) = '22023');
-- As in a new transaction: the rooms moved so far are named no longer
select set_config('myconet.stay_moves_bed', '', true);
select tests.ok('one room can''t be changed behind its back in Bookings', tests.err(format($q$update public.bookings set ends_at = '2027-03-11' where id = (select booking_id from public.stay_rooms where stay_id = %L and starts_on = '2027-03-06')$q$, tests.id('b1'))) = '22023');
select tests.ok('nor on the stay itself', tests.err(format($q$update public.stays set check_out = '2027-03-18' where id = %L$q$, tests.id('b1'))) = '22023');
select tests.ok('no room for some nights', tests.err(format($q$select public.stay_move(%L, null, '2027-03-12', '2027-03-14')$q$, tests.id('b1'))) = 'ok' and tests.plan(tests.id('b1')) = 'T4 6-12, none 12-14?, T1 14-15');
select public.stay_move(tests.id('b1'), tests.id('a1'), '2027-03-06');
select tests.ok('back to one room is an ordinary stay again', tests.plan(tests.id('b1')) = 'T1 6-15' and not exists (select 1 from public.stay_rooms where stay_id = tests.id('b1')) and tests.held('T4') = '1-5' and tests.held('T3') = 'free');

-- ── Sharing ───────────────────────────────────────────────────────────────────
select tests.ok('sharing when said', tests.err(format($q$select public.stay_move(%L, %L, '2027-03-08', null, true)$q$, tests.id('b1'), tests.id('a2'))) = 'ok');
select tests.ok('  one booking covers both, the other''s dates stay', tests.plan(tests.id('b1')) = 'T1 6-8, T2 8-15' and tests.plan(tests.id('b2')) = 'T2 10-15' and tests.held('T2') = '8-15'
  and (select guests = 2 from public.bookings where id = tests.id('e2')));
select public.stay_change_dates(tests.id('b2'), '2027-03-10', '2027-03-18');
select tests.ok('  the other stays longer: the room too', tests.held('T2') = '8-18' and tests.plan(tests.id('b1')) = 'T1 6-8, T2 8-15');
-- Beside someone without a booking of their own, as some old stays are: moving either asks nothing, and books it for both
reset role;
insert into public.stays (id, item_id, check_in, check_out, stage) values (tests.id('b8'), tests.id('a2'), '2027-03-12', '2027-03-19', 'confirmed');
insert into public.stay_people (stay_id, is_booker, first_name) values (tests.id('b8'), true, 'Ivo');
set local role authenticated;
select tests.ok('beside someone without a booking: dates change without asking', tests.err(format($q$select public.stay_rooms_set(%L, '[{"item": "%s", "from": "2027-03-10", "to": "2027-03-17"}]')$q$, tests.id('b2'), tests.id('a2'))) = 'ok' and tests.plan(tests.id('b2')) = 'T2 10-17');
select tests.ok('  and the other joins the booking', tests.err(format($q$select public.stay_rooms_set(%L, '[{"item": "%s", "from": "2027-03-12", "to": "2027-03-20"}]')$q$, tests.id('b8'), tests.id('a2'))) = 'ok' and tests.plan(tests.id('b8')) = 'T2 12-20' and tests.held('T2') = '8-20');
select tests.ok('someone else arriving there is still asked about', tests.err(format($q$select public.stay_move(%L, %L, '2027-03-02')$q$, tests.id('b4'), tests.id('a2'))) = 'ok' and tests.err(format($q$select public.stay_change_dates(%L, '2027-03-01', '2027-03-12')$q$, tests.id('b4'))) = '23P01');
select public.stay_move(tests.id('b4'), tests.id('a4'), '2027-03-01'), public.stay_move(tests.id('b8'), null, '2027-03-12'), public.stay_change_dates(tests.id('b2'), '2027-03-10', '2027-03-18');
select tests.ok('a bed for one is never shared', tests.err(format($q$select public.stay_move(%L, %L, '2027-03-10', null, true)$q$, tests.id('b2'), tests.id('a4'))) = 'ok'
  and tests.err(format($q$select public.stay_move(%L, %L, '2027-03-11', null, true)$q$, tests.id('b1'), tests.id('a4'))) = '23P01');
select tests.ok('  when one leaves, the room fits the one who stays', tests.held('T2') = '8-15');

-- ── Ends ──────────────────────────────────────────────────────────────────────
select public.stay_postpone(tests.id('b1'));
select tests.ok('postponed: every room goes', tests.held('T1') = 'free' and tests.held('T2') = 'free'
  and not exists (select 1 from public.stay_rooms where stay_id = tests.id('b1')));
select public.stay_rooms_set(tests.id('b1'), jsonb_build_array(jsonb_build_object('item', tests.id('a1'), 'from', '2027-03-06', 'to', '2027-03-08'), jsonb_build_object('item', tests.id('a3'), 'from', '2027-03-08', 'to', '2027-03-15')));
select tests.ok('  a plan gives it dates again', tests.plan(tests.id('b1')) = 'T1 6-8, T3 8-15' and (select dates_pending_since is null from public.stays where id = tests.id('b1')));
update public.stays set stage = 'not_coming', closed_as = 'cancelled' where id = tests.id('b1');
select tests.ok('cancelled: every room goes', tests.held('T1') = 'free' and tests.held('T3') = 'free');
select tests.ok('  and it can''t be moved any more', tests.err(format($q$select public.stay_move(%L, %L)$q$, tests.id('b1'), tests.id('a1'))) = '22023');

-- A request holds nothing until it's approved
select tests.ok('a request: the room is only wished for', tests.err(format($q$select public.stay_move(%L, %L)$q$, tests.id('b6'), tests.id('a1'))) = 'ok' and tests.plan(tests.id('b6')) = 'T1 22-25?' and tests.held('T1') = 'free');
select tests.ok('  several rooms only after Approve', tests.err(format($q$select public.stay_move(%L, %L, '2027-03-23')$q$, tests.id('b6'), tests.id('a2'))) = '22023');
select public.stay_confirm(tests.id('b6'), 100, 50);
select public.stay_move(tests.id('b6'), tests.id('a2'), '2027-03-23');
select public.stay_confirm(tests.id('b6'), 120, 50);
select tests.ok('approved again: both rooms stay', tests.plan(tests.id('b6')) = 'T1 22-23, T2 23-25');
reset role;
update public.stays set stage = 'talking', hold_until = null, booking_id = null where id = tests.id('b6');
select tests.ok('a hold that ran out frees every room', tests.held('T1') = 'free' and tests.held('T2') = 'free');
set local role authenticated;

-- ── Adding people ─────────────────────────────────────────────────────────────
insert into tests.kept select 'zoe', public.stay_add('Zoe Testing', p_item => tests.id('a1'), p_check_in => '2027-03-05', p_check_out => '2027-03-12', p_type => 'volunteer', p_phone => '+506 8888 0001', p_email => 'ZOE@example.test');
select tests.ok('someone who isn''t on the portal gets a stay and a room', (select tests.plan((v->>'stay')::uuid) = 'T1 5-12' from tests.kept where k = 'zoe'));
select tests.ok('  with their phone and email, and no account', (select c.phone = '+50688880001' and p.email = 'zoe@example.test' and p.profile_id is null from tests.kept t join public.stay_people p on p.id = (t.v->>'person')::uuid join public.stay_contacts c on c.person_id = p.id where t.k = 'zoe'));
select tests.ok('  and can go room to room as well', tests.err($q$select public.stay_move((v->>'stay')::uuid, tests.id('a2'), '2027-03-08') from tests.kept where k = 'zoe'$q$) = 'ok' and (select tests.plan((v->>'stay')::uuid) = 'T1 5-8, T2 8-12' from tests.kept where k = 'zoe'));
select tests.ok('the same name again is asked about', tests.msg($q$select public.stay_add('Zoe Testing', p_check_in => '2027-03-14', p_check_out => '2027-03-16')$q$) like 'Is Zoe Testing the same person as Zoe Testing%');
select tests.ok('  or is someone new', tests.err($q$select public.stay_add('Zoe Testing', p_check_in => '2027-03-14', p_check_out => '2027-03-16', p_new => true)$q$) = 'ok');
insert into tests.kept select 'gus', public.stay_add(p_profile => tests.id('10'), p_item => tests.id('a3'), p_check_in => '2027-03-10', p_check_out => '2027-03-12');
select tests.ok('someone on the portal gets a stay in their own name', (select s.booker_id = tests.id('10') and tests.plan(s.id) = 'T3 10-12' and s.stage = 'confirmed' from tests.kept t join public.stays s on s.id = (t.v->>'stay')::uuid where t.k = 'gus'));
select tests.ok('  not twice on the same nights', tests.err(format($q$select public.stay_add(p_profile => %L, p_check_in => '2027-03-11', p_check_out => '2027-03-14')$q$, tests.id('10'))) = '22023');
select tests.ok('  a taken room adds nobody', tests.err(format($q$select public.stay_add('Una Testing', p_item => %L, p_check_in => '2027-03-11', p_check_out => '2027-03-14')$q$, tests.id('a3'))) = '23P01' and not exists (select 1 from public.stay_people where first_name = 'Una'));
select tests.ok('  undone, the room is free again', tests.err($q$select public.stay_add_undo((v->>'stay')::uuid) from tests.kept where k = 'gus'$q$) = 'ok' and tests.held('T3') = 'free');
insert into tests.kept select 'ike', public.stay_add('Ike Testing');
select tests.ok('here now: on site, with an open end', (select s.stage = 'on_site' and s.ongoing and s.arrived_at is not null from tests.kept t join public.stays s on s.id = (t.v->>'stay')::uuid where t.k = 'ike'));

-- ── What was agreed ───────────────────────────────────────────────────────────
select tests.ok('someone added here has no price: nothing was agreed', (select bool_and(s.total_amount is null) from tests.kept t join public.stays s on s.id = (t.v->>'stay')::uuid where t.k = 'ike'));
insert into tests.kept select 'pia', public.stay_add('Pia Testing', p_item => tests.id('a3'), p_check_in => '2027-05-10', p_check_out => '2027-05-20');
update public.stays set total_amount = 321 where id = (select (v->>'stay')::uuid from tests.kept where k = 'pia');
select public.stay_move((select (v->>'stay')::uuid from tests.kept where k = 'pia'), tests.id('a2'), '2027-05-14');
select public.stay_rooms_set((select (v->>'stay')::uuid from tests.kept where k = 'pia'), jsonb_build_array(jsonb_build_object('item', tests.id('a3'), 'from', '2027-05-10', 'to', '2027-05-25')));
select tests.ok('a price that was agreed stays when the rooms and dates change', (select s.total_amount = 321 and s.check_out = '2027-05-25' from public.stays s where s.id = (select (v->>'stay')::uuid from tests.kept where k = 'pia')));

-- ── Details ───────────────────────────────────────────────────────────────────
select public.person_details_set(tests.id('0f'), p_phone => '+50688880002', p_allergies => 'peanuts', p_diet => '{vegan}');
select public.person_details_set(tests.id('0f'), p_allergies => '');
reset role;
select tests.ok('phone and food change, what isn''t named stays', (select phone = '+50688880002' from public.profile_contacts where profile_id = tests.id('0f')) and (select diet = '{vegan}' and allergies is null from public.user_food where user_id = tests.id('0f')));

-- ── The night they move ───────────────────────────────────────────────────────
select set_config('request.jwt.claim.sub', '', true), set_config('request.jwt.claims', '', true);
insert into public.stays (id, item_id, check_in, check_out, stage) values (tests.id('b9'), null, current_date - 6, current_date + 6, 'on_site');
insert into public.stay_people (stay_id, is_booker, first_name) values (tests.id('b9'), true, 'Nia');
insert into public.stay_rooms (stay_id, starts_on, ends_on, item_id) values (tests.id('b9'), current_date - 6, current_date - 1, tests.id('a1')), (tests.id('b9'), current_date - 1, current_date + 6, tests.id('a2'));
select private.stay_rooms_today();
select tests.ok('each night their room becomes the one they moved to', (select item_id = tests.id('a2') from public.stays where id = tests.id('b9')));

-- ── From WhatsApp ─────────────────────────────────────────────────────────────
select tests.ok('the actions and the table are in the catalogue', (select count(*) = 4 from private.hub_actions where name in ('stay_move', 'stay_rooms', 'stay_add', 'person_details')) and exists (select 1 from private.hub_tables where name = 'stay_rooms'));

select (case when pass then 'pass  ' else 'FAIL  ' end) || label as result from tests.results order by n;
select count(*) filter (where pass) as passed, count(*) filter (where not pass) as failed from tests.results;
rollback;
