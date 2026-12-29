-- The board in the order of events (instance/migrations/20270419900000_protopia_board_order.sql), proven on a local Postgres
-- with every core and Protopia migration and made-up people. In one transaction that is rolled back.
\set ON_ERROR_STOP 1
begin;
create schema if not exists tests; grant usage on schema tests to anon, authenticated;
create table tests.results (n serial, label text, pass boolean); grant all on tests.results to anon, authenticated; grant usage on sequence tests.results_n_seq to anon, authenticated;
create function tests.ok(label text, pass boolean) returns void language sql as $$ insert into tests.results (label, pass) values (label, coalesce(pass, false)) $$;
create function tests.err(q text) returns text language plpgsql as $$ begin execute q; return 'ok'; exception when others then return sqlstate; end $$;
create function tests.id(p text) returns uuid language sql immutable as $$ select ('00000000-0000-0000-0000-0000000000' || p)::uuid $$;
create function tests.me(p text) returns void language sql as $$ select set_config('request.jwt.claim.sub', tests.id(p)::text, true), set_config('request.jwt.claims', json_build_object('sub', tests.id(p), 'role', 'authenticated')::text, true) $$;
create function tests.gap(p text) returns public.data_gaps language sql security definer as $$ select g from public.data_gaps g where g.key = 'project_place:' || tests.id(p) $$;
create function tests.at(p_kind text, p text) returns text language sql security definer as $$ select b.place || coalesce(':' || s.title, '') from public.board_places b left join public.brain_steps s on s.id = b.step_id where b.kind = p_kind and b.ref_id = tests.id(p) and b.ended_at is null $$;
grant execute on all functions in schema tests to anon, authenticated;

insert into auth.users (id, email, raw_user_meta_data) values (tests.id('0a'), 'a@example.test', '{"first_name":"Ada"}'), (tests.id('0b'), 'b@example.test', '{"first_name":"Bo"}');
update public.user_profiles set role = 'admin', first_name = 'Ada' where id = tests.id('0a');
update public.user_profiles set role = 'member', first_name = 'Bo' where id = tests.id('0b');
delete from public.brain_steps;
insert into public.initiatives (id, title, status) values (tests.id('a1'), 'Beds', 'active'), (tests.id('a2'), 'Shop', 'active'), (tests.id('a3'), 'Radio', 'active'), (tests.id('a4'), 'Quiet', 'active'), (tests.id('a5'), 'Pond', 'active');
insert into public.brain_steps (id, title, sort, layer, initiative_id) values (tests.id('51'), 'Fill the beds', 10, 'path', tests.id('a1')), (tests.id('52'), 'Bring people back', 20, 'path', null), (tests.id('53'), 'Tell the story', 30, 'path', null), (tests.id('54'), 'Stay safe', 10, 'base', null);
insert into public.brain_checks (step_id, label, done_at) values (tests.id('54'), 'Points checked', now());
insert into public.deliverables (id, title, status, initiative_id) values (tests.id('d1'), 'Make beds', 'backlog', tests.id('a1')), (tests.id('d2'), 'Shelves', 'backlog', tests.id('a2')), (tests.id('d3'), 'Aerial', 'backlog', tests.id('a3')), (tests.id('d5'), 'Dig', 'backlog', tests.id('a5'));

set local role authenticated;
select tests.me('0b');
select tests.ok('member: reads the order, later steps without their name', (select public.board_order()->'team' = 'false' and public.board_order()->'steps'->0->>'title' = 'Fill the beds' and public.board_order()->'steps'->2->>'title' is null and jsonb_array_length(public.board_order()->'steps') = 4));
select tests.ok('member: can''t move anything', tests.err(format('select public.board_place(''task'', %L, ''first'', null, ''x'')', tests.id('d1'))) = '42501');
select tests.ok('member: no rows of the table', (select count(*) from public.board_places) = 0);
select tests.me('0a');
select tests.ok('states: now, next, later, holds', (select string_agg(x->>'state', ',') from jsonb_array_elements(public.board_order()->'steps') x) = 'now,next,later,holds');
select tests.ok('needs a reason', tests.err(format('select public.board_place(''task'', %L, ''first'', null, '' '')', tests.id('d1'))) = '22023');
select tests.ok('needs a real task and step', tests.err(format('select public.board_place(''task'', %L, ''first'', null, ''x'')', tests.id('ff'))) = 'P0002' and tests.err(format('select public.board_place(''task'', %L, ''step'', %L, ''x'')', tests.id('d1'), tests.id('ff'))) = 'P0002');
select public.board_place('task', tests.id('d1'), 'first', null, 'Guests on Friday', true);
select public.board_place('task', tests.id('d1'), 'step', tests.id('52'), 'Changed our mind');
select tests.ok('the last word counts, the one before is kept', tests.at('task', 'd1') = 'step:Bring people back' and (select count(*) from public.board_places where ref_id = tests.id('d1') and ended_by = tests.id('0a')) = 1);
select tests.ok('who and why', (select x->>'by' = 'Ada' and x->>'reason' = 'Changed our mind' from jsonb_array_elements(public.board_order()->'places') x));
select tests.ok('no writing around it', tests.err('delete from public.board_places') = '42501' and tests.err('update public.board_places set reason = ''y''') = '42501');
select public.board_place('task', tests.id('d1'));
select tests.ok('lifted', tests.at('task', 'd1') is null);
reset role; set local role anon;
select tests.ok('visitor: refused', tests.err('select public.board_order()') = '42501');
reset role;

-- The questions
select private.data_gaps_refresh();
select tests.ok('asks about projects with work and no place only', (tests.gap('a2')).status = 'open' and (tests.gap('a3')).status = 'open' and (tests.gap('a1')).id is null and (tests.gap('a4')).id is null);
select tests.ok('the question names the steps', private.data_gap_text(tests.gap('a2'), null, 'en') like '%"Shop" stand in the order of events: with "Fill the beds" (now), with "Bring people back" (next), as a step%');
select tests.ok('in Spanish too', private.data_gap_text(tests.gap('a2'), null, 'es') like '%"Shop"%(ahora)%');
select tests.ok('reads the words', private.board_read_place('With fill the beds please')->>'step' = tests.id('51')::text and private.board_read_place('next')->>'step' = tests.id('52')::text
  and private.board_read_place('not part of it')->>'place' = 'order' and private.board_read_place('at the end')->>'place' = 'own' and private.board_read_place('hmm') is null and private.board_read_place('not now') is null);
select tests.ok('an unclear answer waits for a person', private.data_gap_fill((tests.gap('a2')).id, 'the blue one', null, tests.id('0a'), 'portal') = 'check');
select tests.ok('answered with now', private.data_gap_fill((tests.gap('a2')).id, 'now', null, tests.id('0a'), 'whatsapp') = 'answered' and tests.at('project', 'a2') = 'step:Fill the beds');
select tests.ok('answered with the end: a step of its own', private.data_gap_fill((tests.gap('a3')).id, 'at the end', null, tests.id('0a'), 'whatsapp') = 'answered');
select tests.ok('it stands last on the path', (select title from public.brain_steps where layer = 'path' order by sort desc limit 1) = 'Radio' and (select initiative_id from public.brain_steps where title = 'Radio') = tests.id('a3'));
select private.data_gaps_refresh();
select tests.ok('stays answered', (tests.gap('a2')).status = 'answered' and (tests.gap('a3')).status = 'answered');
set local role authenticated; select tests.me('0a');
select public.data_gap_act((tests.gap('a2')).id, 'undo'); select public.data_gap_act((tests.gap('a3')).id, 'undo');
reset role;
select tests.ok('undone', tests.at('project', 'a2') is null and not exists (select 1 from public.brain_steps where title = 'Radio') and (tests.gap('a2')).status = 'open');
set local role authenticated; select tests.me('0a');
select public.board_place('project', tests.id('a2'), 'order', null, 'Everyday work');
select public.board_place('project', tests.id('a5'), 'own', tests.id('51'));
reset role;
select tests.ok('a new step right after the one chosen', (select string_agg(title, ',' order by sort) from public.brain_steps where layer = 'path') = 'Fill the beds,Pond,Bring people back,Tell the story');
select private.data_gaps_refresh();
select tests.ok('answered on the board: no longer asked', (tests.gap('a2')).status = 'gone' and (tests.gap('a5')).status = 'gone');
insert into public.board_places (kind, ref_id, place, step_id, reason) values ('project', tests.id('a3'), 'step', tests.id('53'), 'x');
delete from public.brain_steps where id = tests.id('53');
select private.data_gaps_refresh();
select tests.ok('its step is deleted: asked again', (tests.gap('a3')).status = 'open');
delete from public.deliverables where id = tests.id('d2'); delete from public.initiatives where id = tests.id('a2');
select tests.ok('what is deleted takes its place with it', not exists (select 1 from public.board_places where ref_id = tests.id('a2')));
-- WhatsApp: five or fewer are asked, more wait on the page
create or replace function private.whatsapp_team_may_send(p_phone text) returns boolean language sql stable set search_path to '' as $$ select true $$; -- Not in test mode, only in here
insert into public.whatsapp_team_people (user_id, phone, only_gaps, anything) values (tests.id('0a'), '50688880001', true, true);
update public.data_gap_settings set whatsapp_on = true, ask_from = '00:00', ask_until = '23:59:59', ask_plans = array[tests.id('0a')], ask_people = '{}';
update public.data_gaps set status = 'skipped' where kind <> 'project_place';
delete from public.brain_steps where title in ('Fill the beds', 'Bring people back', 'Pond');
insert into public.brain_steps (title, sort, layer, lead_id) values ('Only step', 10, 'path', tests.id('0a'));
delete from public.data_gaps; update public.initiatives set lead_user_id = tests.id('0a'); delete from public.board_places;
insert into public.initiatives (id, title, status, lead_user_id) select tests.id('e' || n), 'Extra ' || n, 'active', tests.id('0a') from generate_series(1, 5) n;
insert into public.deliverables (title, status, initiative_id) select 'x', 'backlog', tests.id('e' || n) from generate_series(1, 5) n;
select private.data_gaps_sweep();
select tests.ok('more than five: none is asked', (select count(*) from public.data_gaps where kind = 'project_place' and status = 'open') > 5 and not exists (select 1 from public.data_gaps where kind = 'project_place' and status = 'asked'));
update public.initiatives set status = 'paused' where title in ('Extra 1', 'Extra 2', 'Extra 3', 'Extra 4');
select private.data_gaps_sweep();
select tests.ok('five or fewer: one goes out', (select count(*) from public.data_gaps where kind = 'project_place' and status = 'asked') = 1);
-- For connected apps and WhatsApp
select tests.ok('the hub can do it', exists (select 1 from private.hub_actions where name = 'board_place' and ask));

select n, label from tests.results where not pass;
select count(*) filter (where pass) || ' of ' || count(*) || ' passed' as result from tests.results;
rollback;
