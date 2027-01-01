-- The checklist for every guest (instance/migrations/20270406900000_protopia_guest_steps.sql), proven on a local Postgres with
-- every core and Protopia migration and made-up people. In one transaction that is rolled back. Prints test names only.
\set ON_ERROR_STOP 1
begin;
create schema if not exists tests; grant usage on schema tests to anon, authenticated;
create table tests.results (n serial, label text, pass boolean); grant all on tests.results to anon, authenticated; grant usage on sequence tests.results_n_seq to anon, authenticated;
create function tests.ok(label text, pass boolean) returns void language sql as $$ insert into tests.results (label, pass) values (label, coalesce(pass, false)) $$;
create function tests.err(q text) returns text language plpgsql as $$ begin execute q; return 'ok'; exception when others then return sqlstate; end $$;
create function tests.id(p text) returns uuid language sql immutable as $$ select ('00000000-0000-0000-0000-0000000000' || p)::uuid $$;
create function tests.d() returns date language sql stable security definer as $$ select private.community_today() $$;
create function tests.step(p text) returns uuid language sql stable security definer as $$ select id from public.guest_steps where key = p or title = p $$;
create function tests.st(p_stay text, p_step text) returns text language sql stable security definer as $$
  select c.state from public.stays s cross join lateral private.guest_checklist_of(s) c where s.id = tests.id(p_stay) and c.step_id = tests.step(p_step) $$;
create function tests.me(p text) returns void language sql as $$ select set_config('request.jwt.claim.sub', tests.id(p)::text, true), set_config('request.jwt.claims', json_build_object('sub', tests.id(p), 'role', 'authenticated')::text, true) $$;
create function tests.sent() returns text language sql security definer as $$ select string_agg(contact_phone || ':' || message_type || ':' || body, '|' order by contact_phone) from public.whatsapp_messages where direction = 'outbound' $$;
grant execute on all functions in schema tests to anon, authenticated;

insert into auth.users (id, email, raw_user_meta_data) values
  (tests.id('0a'), 'a@example.test', '{"first_name":"Ada"}'), (tests.id('0b'), 'b@example.test', '{"first_name":"Bo"}'), (tests.id('0c'), 'c@example.test', '{"first_name":"Cy"}'),
  (tests.id('0d'), 'm@example.test', '{"first_name":"Mia"}'), (tests.id('0f'), 'o@example.test', '{"first_name":"Oli"}');
update public.user_profiles set role = 'admin' where id = tests.id('0a');
update public.user_profiles set role = 'member' where id in (tests.id('0b'), tests.id('0c'));
-- As if the list had been set long ago
update public.guest_steps set since = '2020-01-01';
insert into public.stays (id, booker_id, check_in, check_out, stage, total_amount, deposit_amount, hours_per_week, created_at) values
  (tests.id('b1'), tests.id('0d'), tests.d() + 1, tests.d() + 40, 'deposit_paid', 500, 100, 20, now() - interval '30 days'),
  (tests.id('b2'), tests.id('0f'), tests.d() - 1, tests.d() + 1, 'on_site', null, null, null, now() - interval '30 days'),
  (tests.id('b3'), null, tests.d() - 20, tests.d() + 20, 'on_site', null, null, null, now() - interval '30 days'),
  (tests.id('b4'), null, tests.d() + 1, tests.d() + 9, 'talking', null, null, null, now());
insert into public.stay_people (id, stay_id, profile_id, is_booker, first_name, email) values
  (tests.id('c1'), tests.id('b1'), tests.id('0d'), true, 'Mia', 'm@example.test'), (tests.id('c2'), tests.id('b2'), tests.id('0f'), true, 'Oli', null),
  (tests.id('c3'), tests.id('b3'), null, true, 'Ty', null), (tests.id('c4'), tests.id('b4'), null, true, 'Al', null);
insert into public.stay_contacts (person_id, phone) values (tests.id('c1'), '+50688880001'), (tests.id('c2'), '+50688880002') on conflict (person_id) do update set phone = excluded.phone;
insert into public.stay_staff (stay_id, guest_type) values (tests.id('b3'), 'team') on conflict (stay_id) do update set guest_type = 'team';
insert into public.stay_payments (stay_id, kind, amount, checked_at) values (tests.id('b1'), 'deposit', 100, now());

-- What the portal knows
select tests.ok('deposit: done once the money is checked', tests.st('b1', 'deposit') = 'done');
select tests.ok('paid: still open the day before', tests.st('b1', 'paid') = 'open');
select tests.ok('agreements: late', tests.st('b1', 'agreements') = 'late');
select tests.ok('no price: nothing about money', tests.st('b2', 'paid') is null and tests.st('b2', 'deposit') is null);
select tests.ok('team stays have no checklist', not exists (select 1 from public.stays s cross join lateral private.guest_checklist_of(s) where s.id = tests.id('b3')));
select tests.ok('a request has none yet', not exists (select 1 from public.stays s cross join lateral private.guest_checklist_of(s) where s.id = tests.id('b4')));
select tests.ok('volunteers get the hours step, guests don''t', tests.st('b1', 'own:hours') = 'open' and tests.st('b2', 'own:hours') is null);
select tests.ok('a step after they leave isn''t there', tests.st('b2', 'own:week') is null and tests.st('b1', 'own:week') = 'open');
select tests.ok('switched off: not there', tests.st('b1', 'own:surf') is null and tests.st('b1', 'own:house_rules') is null);

-- Who may
set local role authenticated;
select tests.me('0b');
select tests.ok('member: no checklist', public.guest_checklist(tests.id('b1')) is null and public.guest_steps_list() is null);
select tests.ok('member: can''t mark', tests.err(format('select public.guest_step_mark(%L, %L, %L)', tests.id('b1'), tests.step('own:walk'), 'done')) = '42501');
select tests.ok('member: can''t set steps', tests.err($q$select public.guest_step_save('{"title":"Mine"}')$q$) = '42501');
select tests.ok('member: can''t read the tables', tests.err('select * from public.guest_steps') = '42501');
select tests.ok('member: nothing on Today', public.guest_today() = '[]');
select tests.me('0d');
select tests.ok('guest: can''t see their own checklist', public.guest_checklist(tests.id('b1')) is null and public.guest_today() = '[]');
reset role; set local role anon;
select tests.ok('visitor: refused', tests.err('select public.guest_today()') = '42501');
reset role;

-- Whoever welcomes them has it
insert into public.welcomes (stay_id, profile_id) values (tests.id('b2'), tests.id('0b'));
set local role authenticated; select tests.me('0b');
select tests.ok('the welcomer sees theirs, without a link to the stay', public.guest_today() @> '[{"title":"Sit down together","names":"Oli","mine":true,"href":null}]' and not public.guest_today() @> '[{"names":"Mia"}]');
select public.guest_step_mark(tests.id('b2'), tests.step('own:meet'), 'done');
select tests.ok('the welcomer ticks it', tests.st('b2', 'own:meet') = 'done' and not public.guest_today() @> '[{"title":"Sit down together"}]');
select public.guest_step_mark(tests.id('b2'), tests.step('own:meet'), null);
select tests.ok('and takes it back', tests.st('b2', 'own:meet') = 'open');
select tests.me('0a');
select tests.ok('the team doesn''t see what someone has', not public.guest_today() @> '[{"title":"Sit down together","names":"Oli"}]');
select tests.ok('the team sees what nobody has, and what the portal missed', public.guest_today() @> '[{"title":"Community agreements accepted","names":"Mia","state":"late"}]');
select public.guest_step_give(tests.id('b2'), tests.step('own:meet'), tests.id('0c'));
select tests.me('0c'); select tests.ok('given to someone else', public.guest_today() @> '[{"title":"Sit down together","mine":true}]');
select tests.me('0b'); select tests.ok('and gone from the first', not public.guest_today() @> '[{"title":"Sit down together"}]');

-- Setting the list
select tests.me('0a');
select tests.ok('admin: adds a step', tests.err($q$select public.guest_step_save('{"title":"Plant a tree","anchor":"departure","days":-3,"types":["volunteer"]}')$q$) = 'ok');
select tests.ok('a new step counts from today', tests.st('b1', 'Plant a tree') = 'open' and tests.st('b2', 'Plant a tree') is null);
select public.guest_step_save(jsonb_build_object('title', 'Bring the guitar', 'stay', tests.id('b2')));
select tests.ok('a step for one guest', tests.st('b2', 'Bring the guitar') is null and tests.st('b1', 'Bring the guitar') is null);
select public.guest_step_save(jsonb_build_object('id', tests.step('Bring the guitar'), 'days', 1));
select tests.ok('on its day', tests.st('b2', 'Bring the guitar') = 'open' and not public.guest_steps_list() @> '[{"title":"Bring the guitar"}]');
select tests.ok('the portal''s own can''t be removed or moved', tests.err(format('select public.guest_step_remove(%L)', tests.step('paid'))) = '22023'
  and public.guest_step_save(jsonb_build_object('id', tests.step('paid'), 'days', 50)) is not null and public.guest_steps_list() @> '[{"key":"paid","days":-1}]');
select public.guest_step_remove(tests.step('Plant a tree')); select tests.ok('removed', tests.st('b1', 'Plant a tree') is null);
select public.guest_step_remove(tests.step('Plant a tree'), true); select tests.ok('and put back', tests.st('b1', 'Plant a tree') = 'open');

-- Messages
select tests.ok('no text: can''t be turned on', tests.err(format($q$select public.guest_step_save('{"id":"%s","active":true}')$q$, tests.step('own:house_rules'))) = '22023');
select public.guest_step_save(jsonb_build_object('id', tests.step('own:house_rules'), 'message', 'Hi {name}, the rules', 'active', true));
reset role;
insert into public.whatsapp_auto_settings (id, test_mode) values (true, false) on conflict (id) do update set test_mode = false;
-- The sweep itself only runs by day: here at any hour
do $$ begin execute replace(pg_get_functiondef('private.guest_step_sweep()'::regprocedure), 'not between ''10:00'' and ''20:00''', 'is null'); end $$;
select tests.ok('no template and they haven''t written: not sent', private.guest_step_sweep() = 0);
insert into public.whatsapp_messages (direction, status, source, contact_phone, message_type, body) values ('inbound', 'received', 'customer', '50688880001', 'text', 'hola');
select tests.ok('they wrote: sent', private.guest_step_sweep() = 1 and tests.sent() = '50688880001:text:Hi Mia, the rules');
select tests.ok('once only', private.guest_step_sweep() = 0);
select tests.ok('ticked by itself', tests.st('b1', 'own:house_rules') = 'done');
update public.whatsapp_messages set status = 'failed' where direction = 'outbound';
select tests.ok('not delivered: open again, and not sent twice', tests.st('b1', 'own:house_rules') = 'open' and private.guest_step_sweep() = 0);

-- Closing by themselves (20270517900000_protopia_guest_steps_close.sql)
insert into public.stays (id, check_in, check_out, stage, arrived_at, total_amount, hours_per_week, created_at) values
  (tests.id('b5'), tests.d() - 5, tests.d() + 20, 'on_site', now() - interval '5 days', null, 20, now() - interval '30 days'),
  (tests.id('b6'), tests.d() - 5, null, 'on_site', now() - interval '5 days', null, 20, now() - interval '30 days');
insert into public.stay_people (id, stay_id, is_booker, first_name) values (tests.id('c5'), tests.id('b5'), true, 'Zed'), (tests.id('c6'), tests.id('b6'), true, 'Yan');
select tests.ok('here: the steps for before they came are closed', tests.st('b5', 'own:call') is null and tests.st('b5', 'host') is null and tests.st('b5', 'getting_here') is null);
select tests.ok('here: the others stay', tests.st('b5', 'own:walk') = 'late' and tests.st('b5', 'agreements') = 'late' and tests.st('b5', 'own:week') = 'open' and tests.st('b5', 'own:ride') = 'open');
select tests.ok('here without a last day: the same', tests.st('b6', 'own:call') is null and tests.st('b6', 'own:walk') = 'late');
select tests.ok('not here yet: the call is still asked for', tests.st('b1', 'own:call') is not null);
select tests.me('0a'); set local role authenticated;
select public.guest_step_mark(tests.id('b5'), tests.step('own:walk'), 'done');
reset role;
update public.stays set stage = 'left', check_out = tests.d() - 1 where id = tests.id('b5');
set local role authenticated;
select tests.ok('left: nobody is asked any more', not public.guest_today() @> '[{"names":"Zed","how":"person"}]' and tests.st('b5', 'own:ride') is null and tests.st('b5', 'own:hours') is null and tests.st('b5', 'agreements') is null);
select tests.ok('left: what was done stays', tests.st('b5', 'own:walk') = 'done');
select tests.ok('left: a step for after they leave stays', tests.st('b5', 'thanks') is not null);
select tests.ok('left without a price: nothing about money', tests.st('b5', 'paid') is null);
reset role;
update public.stays set total_amount = 300 where id = tests.id('b5');
update public.guest_steps set since = tests.d() where key = 'paid';
set local role authenticated;
select tests.ok('left and still owing: on Today', tests.st('b5', 'paid') = 'late' and public.guest_today() @> '[{"names":"Zed","title":"Everything paid"}]');
reset role;
insert into public.stay_payments (stay_id, kind, amount, checked_at) values (tests.id('b5'), 'full', 300, now());
set local role authenticated;
select tests.ok('paid: gone from Today', tests.st('b5', 'paid') = 'done' and not public.guest_today() @> '[{"names":"Zed","title":"Everything paid"}]');
reset role;
update public.stays set stage = 'on_site', check_out = tests.d() + 3 where id = tests.id('b5');
select tests.ok('back to here: their steps are back', tests.st('b5', 'own:ride') = 'open');

select case when pass then 'ok   ' else 'FAIL ' end || label from tests.results order by n;
select count(*) filter (where pass) || ' of ' || count(*) || ' passed' from tests.results;
rollback;
