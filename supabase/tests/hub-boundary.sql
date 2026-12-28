-- The central tools (instance/migrations/20270329900000_protopia_hub.sql): everyone acts with their own rights, what needs a
-- yes waits for it, and a change can be undone. Needs the community's migrations too, so it isn't part of run.sh's core set.
\set ON_ERROR_STOP 1
begin;
create schema tests; create table tests.r (n serial, label text, pass boolean, got text); grant usage on schema tests to public; grant all on tests.r to public; grant usage on sequence tests.r_n_seq to public;
create function tests.ok(label text, pass boolean, got jsonb default null) returns void language sql as $$ insert into tests.r (label, pass, got) values (label, coalesce(pass, false), left(got::text, 700)) $$;
-- What a call changed is only visible to a later snapshot than the statement's own, so the checks look through this.
create function tests.now(q text) returns text language plpgsql volatile as $$ declare r text; begin execute q into r; return r; end $$;
create function tests.hub(u text, tool text, args jsonb, msg uuid default null) returns jsonb language sql as $$ select public.hub_call(('00000000-0000-0000-0000-00000000000' || u)::uuid, 'whatsapp', tool, args, msg) $$;
insert into auth.users (id, email, raw_user_meta_data) values ('00000000-0000-0000-0000-00000000000a', 'a@example.test', '{"first_name":"Ada"}'), ('00000000-0000-0000-0000-00000000000d', 'm@example.test', '{"first_name":"Mia"}'), ('00000000-0000-0000-0000-00000000000e', 'n@example.test', '{"first_name":"Ned"}');
update public.user_profiles set role = 'admin', approved = true where id = '00000000-0000-0000-0000-00000000000a';
update public.user_profiles set role = 'member', approved = true where id = '00000000-0000-0000-0000-00000000000d';
update public.user_profiles set approved = false where id = '00000000-0000-0000-0000-00000000000e';
insert into public.whatsapp_team_people (user_id, phone, anything) values ('00000000-0000-0000-0000-00000000000a', '50600000001', true);
select id as bed from public.booking_items where code = 'D1-1' \gset
select id as bed2 from public.booking_items where code = 'D1-2' \gset
insert into public.stays (id, booker_id, item_id, check_in, check_out, stage) values ('00000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-00000000000d', :'bed', current_date + 32, current_date + 46, 'new');
insert into public.stay_people (id, stay_id, profile_id, is_booker, first_name, email) values ('00000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-00000000000d', true, 'Mia', 'm@example.test');
insert into public.deliverables (id, title, status, assignee_id) select ('00000000-0000-0000-0000-00000000010' || g)::uuid, 'Fix gate ' || g, 'backlog', '00000000-0000-0000-0000-00000000000d' from generate_series(1, 7) g;
insert into public.whatsapp_messages (direction, source, contact_phone, message_type, body, status) values ('inbound', 'customer', '50611112222', 'text', 'hola', 'received'), ('inbound', 'customer', '50600000001', 'text', 'hi', 'received');
set local role service_role;

-- Looking up
select tests.ok('catalogue', length(tests.hub('a', 'catalogue', '{}')->>'text') > 15000);
select tests.ok('read stays with names', x->'total' = '1' and x->'names' ? '00000000-0000-0000-0000-00000000000d', x) from tests.hub('a', 'read', '{"table":"stays","where":[{"column":"stage","value":"new"}]}') x;
select tests.ok('a member sees no contacts or WhatsApp', tests.hub('d', 'read', '{"table":"whatsapp_messages"}')->'total' = '0' and tests.hub('a', 'read', '{"table":"whatsapp_messages"}')->'total' = '2', tests.hub('d', 'read', '{"table":"whatsapp_messages"}'));
select tests.ok('count by group', x->'rows'->0 = '{"count":7,"status":"backlog"}', x) from tests.hub('a', 'read', '{"table":"deliverables","group_by":["status"],"where":[{"column":"title","op":"contains","value":"fix GATE"}]}') x;
select tests.ok('sum', (x->'rows'->0) ? 'sum', x) from tests.hub('a', 'read', '{"table":"stay_payments","sum":"amount"}') x;
select tests.ok('in and dates', x->'total' = '1', x) from tests.hub('a', 'read', '{"table":"stays","columns":["ref","check_in"],"order":"check_in","where":[{"column":"stage","op":"in","value":["new","talking"]},{"column":"created_at","op":">","value":"2020-01-01"}]}') x;
select tests.ok('unknown table', x ? 'error', x) from tests.hub('a', 'read', '{"table":"hub_keys"}') x;
select tests.ok('private table', x ? 'error', x) from tests.hub('a', 'read', '{"table":"user_growth"}') x;
select tests.ok('hidden column', x ? 'error', x) from tests.hub('a', 'read', '{"table":"whatsapp_messages","columns":["raw"]}') x;
select tests.ok('no injection by column', x ? 'error', x) from tests.hub('a', 'read', '{"table":"stays","columns":["id from public.stays; drop table public.stays"]}') x;
select tests.ok('no injection by value', x->'total' = '0', x) from tests.hub('a', 'read', '{"table":"deliverables","where":[{"column":"title","value":"x'' or true --"}]}') x;
select tests.ok('no injection by op', x ? 'error', x) from tests.hub('a', 'read', '{"table":"deliverables","where":[{"column":"title","op":"= '''' or true or title =","value":"x"}]}') x;
select tests.ok('not in the portal', x ? 'error', x) from tests.hub('e', 'read', '{"table":"stays"}') x;
select tests.ok('still the server afterwards', current_user = 'service_role' and coalesce(current_setting('request.jwt.claims', true), '') = '');
select tests.ok('look-up actions all run: ' || a.name, not x ? 'error', x) from private.hub_actions a cross join lateral tests.hub('a', 'do', jsonb_build_object('name', a.name, 'args', case a.name
  when 'people_here_between' then '{"p_from":"2027-01-01","p_to":"2027-01-03"}' when 'beds_by_week' then '{"p_from":"2027-01-01","p_weeks":3}' when 'schedule_people_on' then '{"p_day":"2027-01-01"}' when 'headcount' then '{"p_from":"2027-01-01","p_to":"2027-01-03"}'
  when 'food_needs' then '{"p_day":"2027-01-01"}' when 'week_plan' then '{"p_week":"2027-01-04"}' when 'week_review' then '{"p_week":"2026-12-21"}' when 'volunteers' then '{"p_stay":"00000000-0000-0000-0000-0000000000b1"}' else '{}' end::jsonb)) x where a.looks;
select tests.ok('every table can be read: ' || t.name, not x ? 'error', x) from private.hub_tables t cross join lateral tests.hub('a', 'read', jsonb_build_object('table', t.name, 'limit', 3)) x;

-- Changing
select tests.ok('a task moves at once', x->>'status' = 'done' and x->>'label' like 'Fix gate 1: due date empty to %', x) from tests.hub('a', 'change', '{"table":"deliverables","op":"update","ids":["00000000-0000-0000-0000-000000000101"],"values":{"due_date":"2027-01-09"}}', '00000000-0000-0000-0000-0000000000f1') x;
select tests.ok('the same message twice does it once', tests.now($q$select count(*) from public.hub_calls where tool = 'change'$q$) = '1' and x->>'status' = 'done', x) from tests.hub('a', 'change', '{"table":"deliverables","op":"update","ids":["00000000-0000-0000-0000-000000000101"],"values":{"due_date":"2027-01-09"}}', '00000000-0000-0000-0000-0000000000f1') x;
reset role; select tests.ok('undo context', jsonb_array_length(x->'last') = 1, x) from public.whatsapp_hub_context('+506 0000 0001') x; set local role service_role;
select tests.ok('undo', x->>'status' = 'undone' and tests.now($q$select due_date from public.deliverables where id = '00000000-0000-0000-0000-000000000101'$q$) is null, x) from tests.hub('a', 'undo', jsonb_build_object('id', (select id from public.hub_calls limit 1))) x;
select tests.ok('add a task', x->>'status' = 'done' and x ? 'new_id', x) from tests.hub('a', 'change', '{"table":"deliverables","op":"insert","values":{"title":"Buy rope","assignee_id":"00000000-0000-0000-0000-00000000000d"}}') x;
select tests.ok('undo adding', x->>'status' = 'undone' and tests.now($q$select count(*) from public.deliverables where title = 'Buy rope'$q$) = '0', x) from tests.hub('a', 'undo', jsonb_build_object('id', (select id from public.hub_calls where label like '%Buy rope%'))) x;
select tests.ok('an event in local time', x->>'status' = 'done' and tests.now($q$select starts_at from public.events where title = 'Cacao evening'$q$)::timestamptz = '2027-01-09 01:00+00', x) from tests.hub('a', 'change', '{"table":"events","op":"insert","values":{"title":"Cacao evening","starts_at":"2027-01-08 19:00","ends_at":"2027-01-08 21:00","kind":"community"}}') x;
select tests.ok('more than five waits', x->>'status' = 'waits for their yes' and tests.now($q$select count(*) from public.deliverables where title like 'Fix gate%' and status = 'done'$q$) = '0', x) from tests.hub('a', 'change', '{"table":"deliverables","op":"update","ids":["00000000-0000-0000-0000-000000000101","00000000-0000-0000-0000-000000000102","00000000-0000-0000-0000-000000000103","00000000-0000-0000-0000-000000000104","00000000-0000-0000-0000-000000000105","00000000-0000-0000-0000-000000000106"],"values":{"status":"done"}}') x;
select tests.ok('yes does it', x->>'status' = 'done' and tests.now($q$select count(*) from public.deliverables where title like 'Fix gate%' and status = 'done'$q$) = '6', x) from tests.hub('a', 'confirm', jsonb_build_object('id', (select id from public.hub_calls where status = 'pending'))) x;
select tests.ok('delete waits', x->>'status' = 'waits for their yes' and tests.now($q$select count(*) from public.deliverables where title = 'Fix gate 7'$q$) = '1', x) from tests.hub('a', 'change', '{"table":"deliverables","op":"delete","ids":["00000000-0000-0000-0000-000000000107"]}') x;
select tests.ok('someone else''s yes doesn''t count', x ? 'error', x) from tests.hub('d', 'confirm', jsonb_build_object('id', (select id from public.hub_calls where status = 'pending'))) x;
select tests.ok('yes deletes', x->>'status' = 'done' and tests.now($q$select count(*) from public.deliverables where title = 'Fix gate 7'$q$) = '0', x) from tests.hub('a', 'confirm', jsonb_build_object('id', (select id from public.hub_calls where status = 'pending'))) x;
select tests.ok('undo brings it back', x->>'status' = 'undone' and tests.now($q$select count(*) from public.deliverables where title = 'Fix gate 7' and assignee_id is not null$q$) = '1', x) from tests.hub('a', 'undo', jsonb_build_object('id', (select id from public.hub_calls where label like 'delete%Fix gate 7'))) x;
select tests.ok('no role change', x ? 'error', x) from tests.hub('a', 'change', '{"table":"user_profiles","op":"update","ids":["00000000-0000-0000-0000-00000000000d"],"values":{"role":"admin"}}') x;
select tests.ok('no bed without approval', x ? 'error', x) from tests.hub('a', 'change', jsonb_build_object('table', 'booking_items', 'op', 'update', 'ids', jsonb_build_array(:'bed'), 'values', '{"requires_approval":false}'::jsonb)) x;
select tests.ok('a member can''t change a playbook page or a stay', a ? 'error' and b ? 'error', a || b) from tests.hub('d', 'change', jsonb_build_object('table', 'playbook_pages', 'op', 'update', 'ids', (select jsonb_build_array(id) from public.playbook_pages where audience = 'public' limit 1), 'values', '{"title":"x"}'::jsonb)) a, tests.hub('d', 'do', '{"name":"stay_arrived","args":{"p_stay":"00000000-0000-0000-0000-0000000000b1"}}') b;

-- Stays, money, messages
select tests.ok('approving waits', x->>'status' = 'waits for their yes' and x->>'label' like '%PROTO%', x) from tests.hub('a', 'do', '{"name":"stay_confirm","args":{"p_stay":"00000000-0000-0000-0000-0000000000b1","p_total":600,"p_deposit":300}}') x;
select tests.ok('yes approves', x->>'status' = 'done' and x->>'after' like '%/admin/stays/00000000%' and tests.now($q$select stage from public.stays where id = '00000000-0000-0000-0000-0000000000b1'$q$) = 'confirmed', x) from tests.hub('a', 'confirm', jsonb_build_object('id', (select id from public.hub_calls where status = 'pending'))) x;
select tests.ok('a booked stay''s dates only by its action', x ? 'error', x) from tests.hub('a', 'change', '{"table":"stays","op":"update","ids":["00000000-0000-0000-0000-0000000000b1"],"values":{"check_out":"2027-06-01"}}') x;
select tests.hub('a', 'do', '{"name":"payment_received","args":{"p_stay":"00000000-0000-0000-0000-0000000000b1","p_amount":300,"p_method":"cash"}}');
select tests.ok('money counts after the yes', x->>'status' = 'done' and tests.now($q$select stage from public.stays where id = '00000000-0000-0000-0000-0000000000b1'$q$) = 'deposit_paid', x) from tests.hub('a', 'confirm', jsonb_build_object('id', (select id from public.hub_calls where status = 'pending'))) x;
select tests.ok('a message waits, with its words', x->>'status' = 'waits for their yes' and x->>'label' like '%+50611112222%"See you at 3"%' and tests.now($q$select count(*) from public.whatsapp_messages where direction = 'outbound'$q$) = '0', x) from tests.hub('a', 'do', '{"name":"send_whatsapp","args":{"p_to":"+506 1111 2222","p_text":"See you at 3"}}') x;
select tests.ok('yes queues it', x->>'status' = 'done' and tests.now($q$select count(*) from public.whatsapp_messages where direction = 'outbound' and body = 'See you at 3' and contact_phone = '50611112222'$q$) = '1', x) from tests.hub('a', 'confirm', jsonb_build_object('id', (select id from public.hub_calls where status = 'pending'))) x;
select tests.ok('after 24 hours it says so', x->>'error' like '%24 hours%', x) from tests.hub('a', 'do', '{"name":"send_whatsapp","args":{"p_to":"+506 9999 9999","p_text":"Hi"}}') x;
select tests.ok('a member sends nothing', x ? 'error', x) from tests.hub('d', 'do', '{"name":"send_whatsapp","args":{"p_to":"+506 1111 2222","p_text":"Hi"}}') x;
select tests.ok('unknown argument', x ? 'error', x) from tests.hub('a', 'do', '{"name":"bed_board","args":{"day":"2027-01-01"}}') x;
select tests.ok('schedule cell', x->>'status' = 'done', x) from tests.hub('a', 'do', jsonb_build_object('name', 'schedule_set_cell', 'args', jsonb_build_object('p_day', current_date + 3, 'p_duty', (select id from public.schedule_duties where active limit 1), 'p_names', '["Mia"]'::jsonb))) x;
select tests.ok('shopping', x->>'status' = 'done', x) from tests.hub('a', 'do', '{"name":"shopping_act","args":{"b":{"action":"add","name":"Rice","qty":"5 kg"}}}') x;
select tests.ok('presence', x->>'status' = 'done', x) from tests.hub('a', 'do', '{"name":"set_presence","args":{"p_profile":"00000000-0000-0000-0000-00000000000d","p_presence":"on_site","p_note":"seen"}}') x;

select tests.hub('a', 'do', '{"name":"stay_postpone","args":{"p_stay":"00000000-0000-0000-0000-0000000000b1"}}', '00000000-0000-0000-0000-0000000000f2');
select tests.ok('what waits still waits when the message comes twice', x->>'status' = 'waits for their yes', x) from tests.hub('a', 'do', '{"name":"stay_postpone","args":{"p_stay":"00000000-0000-0000-0000-0000000000b1"}}', '00000000-0000-0000-0000-0000000000f2') x;

-- Keys
set local role authenticated; select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000a', true); select public.hub_key_make('Test') as key \gset
do $$ begin perform public.hub_call('00000000-0000-0000-0000-00000000000a', 'mcp', 'read', '{"table":"stays"}'); insert into tests.r (label, pass) values ('nobody signed in reaches the root itself', false); exception when insufficient_privilege then insert into tests.r (label, pass) values ('nobody signed in reaches the root itself', true); end $$;
select tests.ok('key list', (select count(*) from public.hub_key_list()) = 1);
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000d', true);
do $$ begin perform public.hub_key_make('x'); insert into tests.r (label, pass) values ('members make no key', false); exception when others then insert into tests.r (label, pass) values ('members make no key', true); end $$;
set local role service_role;
select tests.ok('key works', public.hub_key_user(:'key') = '00000000-0000-0000-0000-00000000000a' and public.hub_key_user('prot_no') is null);
reset role; update public.user_profiles set role = 'member' where id = '00000000-0000-0000-0000-00000000000a';
select tests.ok('not once they are no admin', public.hub_key_user(:'key') is null);
select case when pass then 'ok   ' else 'FAIL ' end || label || case when pass then '' else '  ' || coalesce(got, '') end from tests.r where not pass or current_setting('tests.all', true) = '1' order by n;
select count(*) filter (where pass) || ' of ' || count(*) || ' pass' from tests.r;
rollback;
