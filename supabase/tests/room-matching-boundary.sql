-- Room matching (instance/migrations/20270429900000_protopia_room_matching.sql), proven on a local Postgres with every
-- core and Protopia migration and made-up people. In one transaction that is rolled back.
\set ON_ERROR_STOP 1
begin;
set constraints all immediate;
create schema if not exists tests;
grant usage on schema tests to anon, authenticated, service_role;
create table tests.results (n serial, label text, pass boolean);
grant all on tests.results to anon, authenticated, service_role;
grant usage on sequence tests.results_n_seq to anon, authenticated, service_role;
create function tests.err(q text) returns text language plpgsql as $$ begin execute q; return 'ok'; exception when others then return sqlstate; end $$;
create function tests.ok(label text, pass boolean) returns void language sql as $$ insert into tests.results (label, pass) values (label, coalesce(pass, false)) $$;
create function tests.id(p text) returns uuid language sql immutable as $$ select ('00000000-0000-0000-0000-0000000000' || p)::uuid $$;
create function tests.plan(p text) returns text language sql security definer as $$
  select string_agg(coalesce(i.code, 'none') || ' ' || to_char(b.starts_on, 'FMDD') || '-' || to_char(b.ends_on, 'FMDD') || case when k.id is null then '?' else '' end, ', ' order by b.starts_on)
    from private.stay_beds b left join public.booking_items i on i.id = b.item_id left join public.bookings k on k.id = b.booking_id and k.status = 'confirmed' and k.item_id = b.item_id
     and k.starts_at = (b.starts_on::timestamp at time zone 'UTC') and k.ends_at = (b.ends_on::timestamp at time zone 'UTC') where b.stay_id = tests.id(p) $$;
-- 'a1 1-5, a2 5-9' as a plan
create function tests.legs(p text) returns jsonb language sql immutable as $$
  select jsonb_agg(jsonb_build_object('item', case when x[1] = 'none' then null else tests.id(x[1]) end, 'from', '2027-03-' || lpad(x[2], 2, '0'), 'to', '2027-03-' || lpad(x[3], 2, '0')) order by x[2]::int)
    from regexp_matches(p, '(\w+) (\d+)-(\d+)', 'g') x $$;
create function tests.move(s text, a text, b text) returns jsonb language sql immutable as $$ select jsonb_build_object('stay', tests.id(s), 'was', tests.legs(a), 'now', tests.legs(b)) $$;
grant execute on all functions in schema tests to anon, authenticated, service_role;
create function tests.as_(p text) returns void language sql as $$ select set_config('request.jwt.claim.sub', coalesce(tests.id(p)::text, ''), true), set_config('request.jwt.claims', case when p is null then '' else json_build_object('sub', tests.id(p), 'role', 'authenticated')::text end, true) $$;
grant execute on function tests.as_(text) to authenticated, service_role;

insert into auth.users (id, email, raw_user_meta_data) values
  (tests.id('0a'), 'a@example.test', '{"first_name":"Ada"}'), (tests.id('0d'), 'm@example.test', '{"first_name":"Mia"}');
update public.user_profiles set role = 'admin', approved = true where id = tests.id('0a');
update public.user_profiles set role = 'member', approved = true where id = tests.id('0d');
insert into public.booking_items (id, name, code, capacity, category) select tests.id('a' || n), 'Test room ' || n, 'TR' || n, 2, 'accommodation' from generate_series(1, 4) n;
insert into public.stays (id, booker_id, check_in, check_out, stage, item_id, total_amount) values
  (tests.id('b1'), tests.id('0d'), '2027-03-02', '2027-03-23', 'deposit_paid', null, 700), (tests.id('b2'), null, '2027-03-08', '2027-03-29', 'confirmed', null, 900),
  (tests.id('b3'), null, '2027-03-06', '2027-03-30', 'confirmed', null, null), (tests.id('b4'), null, '2027-03-18', '2027-03-31', 'confirmed', null, null),
  (tests.id('b5'), null, '2027-03-03', '2027-03-20', 'confirmed', null, null);
insert into public.stay_people (stay_id, is_booker, first_name) select tests.id('b' || n), true, (array['Jo', 'Asa', 'Uma', 'Nia', 'Kit'])[n] from generate_series(1, 5) n;
select tests.as_('0a');
set local role authenticated;
select public.stay_rooms_set(tests.id('b1'), tests.legs('a2 2-6, a3 6-7, a1 7-18, a4 18-23'));
select public.stay_rooms_set(tests.id('b2'), tests.legs('a3 8-29')), public.stay_rooms_set(tests.id('b3'), tests.legs('a2 6-30')), public.stay_rooms_set(tests.id('b4'), tests.legs('a1 18-31'));
select tests.ok('at the start: four rooms for Jo', tests.plan('b1') = 'TR2 2-6, TR3 6-7, TR1 7-18, TR4 18-23');

reset role; select tests.as_(null);
insert into public.room_suggestions (id, for_stay, kind, moves, was_key, moves_key) values
  (tests.id('c1'), tests.id('b1'), 'later', jsonb_build_array(tests.move('b1', 'a2 2-6, a3 6-7, a1 7-18, a4 18-23', 'a2 2-18, a4 18-23'),
    tests.move('b3', 'a2 6-30', 'a3 6-30'), tests.move('b2', 'a3 8-29', 'a1 8-29'), tests.move('b4', 'a1 18-31', 'a2 18-31')), 'x', 'y');

-- Who may
select tests.as_('0d'); set local role authenticated;
select tests.ok('a member sees no suggestions', (select count(*) = 0 from public.room_suggestions));
select tests.ok('a member can''t make one', tests.err(format('select public.room_suggestion_apply(%L)', tests.id('c1'))) = '42501');
select tests.ok('nor undo, refuse, ask or set', tests.err(format('select public.room_suggestion_undo(%L)', tests.id('c1'))) = '42501' and tests.err(format('select public.room_suggestion_no(%L)', tests.id('c1'))) = '42501'
  and tests.err(format('select public.room_ask(%L)', tests.id('b1'))) = '42501' and tests.err($$select public.room_match_set('off')$$) = '42501' and tests.err(format('select public.room_keep_end(%L)', tests.id('b1'))) = '42501');
select tests.as_('0a');
select tests.ok('nobody writes one by hand', tests.err($$update public.room_suggestions set status = 'no'$$) = '42501');
select tests.ok('a person can''t say it went by itself', tests.err(format('select public.room_suggestion_apply(%L, true)', tests.id('c1'))) = '42501');
reset role; select tests.as_(null); set local role service_role;
select tests.ok('by itself: refused for a kind that asks first', tests.err(format('select public.room_suggestion_apply(%L, true)', tests.id('c1'))) = '42501');

-- A circle of four
reset role; select tests.as_('0a'); set local role authenticated;
select tests.ok('swaps in a circle, all at once', tests.err(format('select public.room_suggestion_apply(%L)', tests.id('c1'))) = 'ok');
select tests.ok('  everyone is booked in the new rooms', tests.plan('b1') = 'TR2 2-18, TR4 18-23' and tests.plan('b2') = 'TR1 8-29' and tests.plan('b3') = 'TR3 6-30' and tests.plan('b4') = 'TR2 18-31');
select tests.ok('  prices stay', (select array_agg(total_amount order by id) = array[700, 900]::numeric[] from public.stays where id in (tests.id('b1'), tests.id('b2'))));
select tests.ok('  only once', tests.err(format('select public.room_suggestion_apply(%L)', tests.id('c1'))) = '22023');
select tests.ok('  it is in the log of the stays', (select count(*) = 4 from public.stay_events where data ? 'room_suggestion'));
select tests.ok('undo puts all four back', tests.err(format('select public.room_suggestion_undo(%L)', tests.id('c1'))) = 'ok' and tests.plan('b1') = 'TR2 2-6, TR3 6-7, TR1 7-18, TR4 18-23' and tests.plan('b2') = 'TR3 8-29' and tests.plan('b3') = 'TR2 6-30' and tests.plan('b4') = 'TR1 18-31');
select tests.ok('no room is held twice or left behind', (select count(*) = 7 from public.bookings where item_id in (tests.id('a1'), tests.id('a2'), tests.id('a3'), tests.id('a4')) and status in ('pending', 'confirmed')));

-- All or nothing
reset role;
insert into public.room_suggestions (id, for_stay, kind, moves, was_key, moves_key) values
  (tests.id('c2'), tests.id('b2'), 'later', jsonb_build_array(tests.move('b4', 'a1 18-31', 'a4 18-31'), tests.move('b2', 'a3 8-29', 'a1 8-29')), 'x', 'y'),
  (tests.id('c3'), tests.id('b3'), 'later', jsonb_build_array(tests.move('b3', 'a1 6-30', 'a4 6-30')), 'x', 'y'),
  (tests.id('c4'), tests.id('b4'), 'later', jsonb_build_array(tests.move('b4', 'a1 18-31', 'a1 18-30')), 'x', 'y'),
  (tests.id('c5'), tests.id('b5'), 'give', jsonb_build_array(tests.move('b5', 'none 3-20', 'a4 3-20')), 'x', 'y');
set local role authenticated;
select tests.ok('one that doesn''t fit: nobody moves', tests.err(format('select public.room_suggestion_apply(%L)', tests.id('c2'))) = '23P01' and tests.plan('b4') = 'TR1 18-31' and tests.plan('b2') = 'TR3 8-29');
select tests.ok('changed since: refused', tests.err(format('select public.room_suggestion_apply(%L)', tests.id('c3'))) = '40001');
select tests.ok('dates never change', tests.err(format('select public.room_suggestion_apply(%L)', tests.id('c4'))) = '22023');
select tests.ok('a taken bed is refused', tests.err(format('select public.room_suggestion_apply(%L)', tests.id('c5'))) = '23P01');
reset role; select tests.as_(null);
update public.room_suggestions set moves = jsonb_build_array(tests.move('b5', 'none 3-20', 'a4 3-18')) where id = tests.id('c5');
update public.stays set stage = 'not_coming', closed_as = 'cancelled' where id = tests.id('b1');
update public.room_suggestions set moves = jsonb_build_array(tests.move('b5', 'none 3-20', 'a4 3-20')) where id = tests.id('c5');
set local role service_role;
select tests.ok('by itself: a free bed for someone without one', tests.err(format('select public.room_suggestion_apply(%L, true)', tests.id('c5'))) = 'ok' and tests.plan('b5') = 'TR4 3-20');
select tests.ok('  and it says nobody pressed', (select by_itself and status = 'done' and decided_by is null from public.room_suggestions where id = tests.id('c5')));
select tests.ok('  the server still can''t change a booking otherwise', tests.err($$update public.bookings set guests = 2 where status = 'confirmed'$$) <> 'ok');

-- No, and keep
reset role; select tests.as_('0a'); set local role authenticated;
select public.room_suggestion_no(tests.id('c2'), tests.id('b4')), public.room_suggestion_no(tests.id('c3'));
select tests.ok('no, and someone keeps their room', (select string_agg(status, ',' order by id) = 'old,no' from public.room_suggestions where id in (tests.id('c2'), tests.id('c3'))) and exists (select 1 from public.room_keeps where stay_id = tests.id('b4')));
select tests.ok('only a guest who is in it', tests.err(format('select public.room_suggestion_no(%L, %L)', tests.id('c4'), tests.id('b2'))) = '22023');

-- When to look
reset role; select tests.as_(null);
insert into vault.decrypted_secrets values ('myconet_url', 'https://example.test'), ('meetings_sweep_secret', 'x');
select tests.ok('looks when something changed', private.room_match_poke());
update public.room_match_settings set seen = public.room_match_print();
select tests.ok('  and not when nothing did', not private.room_match_poke());
select tests.as_('0a');
select public.stay_change_dates(tests.id('b4'), '2027-03-18', '2027-03-30');
select tests.ok('  other dates count', private.room_match_poke());
update public.room_match_settings set seen = public.room_match_print();
set local role authenticated;
select tests.ok('asking makes it look too', public.room_ask(tests.id('b4')) like 'Being worked out%' and tests.err(format($q$select public.room_ask(%L, 'nonsense')$q$, tests.id('b4'))) = '22023');
select public.room_match_set('off', 'off', 'off');
reset role;
select tests.ok('all off: it never looks', not private.room_match_poke());

select (case when pass then 'ok   ' else 'FAIL ' end) || label from tests.results order by n;
select count(*) filter (where pass) || ' of ' || count(*) || ' passed' from tests.results;
rollback;
