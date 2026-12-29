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
update public.whatsapp_team_settings set members_on = true;
set local role service_role;

-- Looking up
select tests.ok('catalogue', length(tests.hub('a', 'catalogue', '{}')->>'text') > 15000);
select tests.ok('read stays with names', x->'total' = '1' and x->'names' ? '00000000-0000-0000-0000-00000000000d', x) from tests.hub('a', 'read', '{"table":"stays","where":[{"column":"stage","value":"new"}]}') x;
select tests.ok('a member sees no contacts or WhatsApp', tests.hub('d', 'read', '{"table":"whatsapp_messages"}') ? 'error' and tests.hub('a', 'read', '{"table":"whatsapp_messages"}')->'total' = '2', tests.hub('d', 'read', '{"table":"whatsapp_messages"}'));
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
  when 'food_needs' then '{"p_day":"2027-01-01"}' when 'week_plan' then '{"p_week":"2027-01-04"}' when 'week_review' then '{"p_week":"2026-12-21"}' when 'volunteers' then '{"p_stay":"00000000-0000-0000-0000-0000000000b1"}' when 'guest_checklist' then '{"p_stay":"00000000-0000-0000-0000-0000000000b1"}' when 'chat_read' then (select jsonb_build_object('p_topic', id)::text from public.chat_topics where slug = 'general') else '{}' end::jsonb)) x where a.looks;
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
-- What each role asks on WhatsApp (20270422900000_protopia_hub_roles.sql): Lea leads the hosting circle, Gus has a stay, Sam only signed up
reset role;
insert into auth.users (id, email, raw_user_meta_data) values ('00000000-0000-0000-0000-00000000000b', 'l@example.test', '{"first_name":"Lea"}'), ('00000000-0000-0000-0000-00000000000f', 'g@example.test', '{"first_name":"Gus"}'), ('00000000-0000-0000-0000-00000000000c', 's@example.test', '{"first_name":"Sam"}');
select slug as circle from public.circles where 'hosting' = any (duties) and archived_at is null limit 1 \gset
select id as general from public.chat_topics where slug = 'general' \gset
select private.community_today() as today \gset
update public.user_profiles set role = 'circle_lead', lead_circles = array[:'circle'], approved = true where id = '00000000-0000-0000-0000-00000000000b';
update public.user_profiles set role = 'explorer', approved = true where id in ('00000000-0000-0000-0000-00000000000f', '00000000-0000-0000-0000-00000000000c');
insert into public.stays (id, booker_id, item_id, check_in, check_out, stage, total_amount, deposit_amount) values ('00000000-0000-0000-0000-0000000000b2', '00000000-0000-0000-0000-00000000000f', :'bed2', :'today'::date - 2, :'today'::date + 20, 'on_site', 800, 200);
insert into public.stay_people (id, stay_id, profile_id, is_booker, first_name) values ('00000000-0000-0000-0000-0000000000c2', '00000000-0000-0000-0000-0000000000b2', '00000000-0000-0000-0000-00000000000f', true, 'Gus');
insert into public.stay_contacts (person_id, phone) values ('00000000-0000-0000-0000-0000000000c2', '+50688880002') on conflict (person_id) do update set phone = excluded.phone;
insert into public.profile_contacts (profile_id, phone) values ('00000000-0000-0000-0000-00000000000d', '+50688880001'), ('00000000-0000-0000-0000-00000000000b', '+50688880003'), ('00000000-0000-0000-0000-00000000000c', '+50688880004') on conflict (profile_id) do update set phone = excluded.phone;
insert into public.stay_payments (stay_id, kind, source, amount, checked_at) values ('00000000-0000-0000-0000-0000000000b2', 'deposit', 'manual', 200, now());
update public.whatsapp_ai_settings set facts = '[{"title":"Quiet hours","text":"From 22:00."},{"title":"Towels","text":"None."}]';
insert into public.events (id, title, starts_at, is_public, kind) values ('00000000-0000-0000-0000-0000000000e1', 'Pizza night', now() + interval '2 days', true, 'community');
insert into public.deliverables (id, title, status) values ('00000000-0000-0000-0000-000000000201', 'Water the seedlings', 'backlog');
insert into public.deliverables (id, title, status, assignee_id) values ('00000000-0000-0000-0000-000000000202', 'Sort tools', 'backlog', '00000000-0000-0000-0000-00000000000d');
create function tests.can(u text, label text, args jsonb, tool text default 'do') returns void language sql as $$ select tests.ok(label, not x ? 'error', x) from tests.hub(u, tool, args) x $$;
create function tests.cant(u text, label text, args jsonb, tool text default 'do') returns void language sql as $$ select tests.ok(label, x ? 'error', x) from tests.hub(u, tool, args) x $$;
set local role service_role;

-- Whose number
select tests.ok('member, guest and lead are known by number', public.whatsapp_member_context('506 8888 0001')->>'user_id' like '%d' and public.whatsapp_member_context('50688880002')->>'user_id' like '%f' and public.whatsapp_member_context('50688880003')->>'user_id' like '%b');
select tests.ok('someone who only signed up, a stranger and a ticked admin aren''t', public.whatsapp_member_context('50688880004') is null and public.whatsapp_member_context('50611112222') is null and public.whatsapp_member_context('50600000001') is null and public.whatsapp_member_context('') is null);
reset role; update public.profile_contacts set phone = '+50688880002' where profile_id = '00000000-0000-0000-0000-00000000000b'; set local role service_role;
select tests.ok('a number two people share is nobody''s', public.whatsapp_member_context('50688880002') is null);
reset role; update public.profile_contacts set phone = '+50688880003' where profile_id = '00000000-0000-0000-0000-00000000000b'; set local role service_role;

-- A guest who is here
select tests.ok('guest: my stay, room and money', x->'rows'->0->>'still_open' = '600.00' or x::text like '%"still_open": 600%', x) from tests.hub('f', 'do', '{"name":"my_stay"}') x;
select tests.ok('guest: one room is just the room', x::text like '%"room":%' and x::text not like '%"rooms":%', x) from tests.hub('f', 'do', '{"name":"my_stay"}') x;
reset role; delete from public.stay_rooms where stay_id = '00000000-0000-0000-0000-0000000000b2';
insert into public.stay_rooms (stay_id, starts_on, ends_on, item_id) values ('00000000-0000-0000-0000-0000000000b2', :'today'::date - 2, :'today'::date + 5, :'bed2'), ('00000000-0000-0000-0000-0000000000b2', :'today'::date + 5, :'today'::date + 20, :'bed'); set local role service_role;
select tests.ok('guest: every room of the stay, with its dates', x::text like '%"rooms":%' and x::text like '%"room_changes": 1%' and x::text like '%' || (:'today'::date + 5)::text || '%', x) from tests.hub('f', 'do', '{"name":"my_stay"}') x;
reset role; delete from public.stay_rooms where stay_id = '00000000-0000-0000-0000-0000000000b2' and starts_on = :'today'::date + 5; update public.stay_rooms set ends_on = :'today'::date + 20 where stay_id = '00000000-0000-0000-0000-0000000000b2'; set local role service_role;
select tests.can('f', 'guest: who is here', '{"name":"people_on_site"}');
select tests.can('f', 'guest: what''s on', '{"table":"events","where":[{"column":"starts_at","op":">","value":"2026-01-01"}]}', 'read');
select tests.can('f', 'guest: the regular week', '{"table":"regular_sessions"}', 'read');
select tests.can('f', 'guest: my duties', '{"table":"schedule_slots","where":[{"column":"profile_id","op":"=","value":"00000000-0000-0000-0000-00000000000f"}]}', 'read');
select tests.can('f', 'guest: my laundry', '{"table":"laundry_requests"}', 'read');
select tests.can('f', 'guest: how things work', '{"table":"playbook_pages"}', 'read');
select tests.can('f', 'guest: I''m coming to pizza night', '{"name":"im_coming","args":{"p_event":"00000000-0000-0000-0000-0000000000e1","p_answer":"going"}}');
select tests.can('f', 'guest: I''m vegan and allergic to nuts', '{"name":"my_food","args":{"p_diet":["vegan"],"p_allergies":"nuts"}}');
select tests.can('f', 'guest: food stays when only the allergy changes', '{"name":"my_food","args":{"p_allergies":"nuts and sesame"}}');
select tests.ok('guest: food is saved', tests.now($q$select diet::text || allergies from public.user_food where user_id = '00000000-0000-0000-0000-00000000000f'$q$) = '{vegan}nuts and sesame');
select tests.can('f', 'guest: feedback', '{"name":"feedback","args":{"p_text":"The map is slow"}}');
select tests.can('f', 'guest: finds and trails', '{"table":"finds"}', 'read');
select tests.ok('guest: only their own stay', x->>'total' = '1', x) from tests.hub('f', 'read', '{"table":"stays"}') x;
select tests.cant('f', 'guest: no phone numbers', '{"table":"profile_contacts"}', 'read');
select tests.cant('f', 'guest: no money of others', '{"table":"stay_payments"}', 'read');
select tests.cant('f', 'guest: no bookings', '{"name":"stay_confirm","args":{"p_stay":"00000000-0000-0000-0000-0000000000b1","p_total":1,"p_deposit":1}}');
select tests.cant('f', 'guest: no messages to others', '{"name":"send_whatsapp","args":{"p_to":"+506 1111 2222","p_text":"Hi"}}');
select tests.cant('f', 'guest: no changing tasks', '{"table":"deliverables","op":"update","ids":["00000000-0000-0000-0000-000000000202"],"values":{"status":"done"}}', 'change');
select tests.cant('c', 'only signed up: nothing', '{"table":"events"}', 'read');

-- A member
select tests.can('d', 'member: my tasks', '{"table":"deliverables","where":[{"column":"assignee_id","op":"=","value":"00000000-0000-0000-0000-00000000000d"}]}', 'read');
select tests.can('d', 'member: my task is done', '{"name":"my_task","args":{"p_task":"00000000-0000-0000-0000-000000000202","p_status":"done"}}');
select tests.can('d', 'member: I''ll do the seedlings', '{"name":"task_take","args":{"p_task":"00000000-0000-0000-0000-000000000201"}}');
select tests.cant('d', 'member: no tasks of their own on the board', '{"table":"deliverables","op":"insert","values":{"title":"Fix the tap"}}', 'change');
select tests.can('d', 'member: the tap drips', '{"name":"report","args":{"p_what":"The kitchen tap drips","p_circle":"infrastructure"}}');
select tests.ok('member: it waits for the team', tests.now($q$select concat_ws(' ', status, needs_review, circle) from public.deliverables where title = 'The kitchen tap drips'$q$) = 'pending t infrastructure', to_jsonb(tests.now($q$select concat_ws(' ', status, needs_review, circle) from public.deliverables where title = 'The kitchen tap drips'$q$)));
select tests.can('d', 'member: shopping list', '{"name":"shopping"}');
select tests.can('d', 'member: put rice on the list', '{"name":"shopping_act","args":{"b":{"action":"add","name":"Oats","qty":"2 kg"}}}');
select tests.can('d', 'member: bulk list', '{"name":"bulk_list"}');
select tests.can('d', 'member: I''m away', jsonb_build_object('name', 'im_away', 'args', jsonb_build_object('p_from', :'today'::date + 5, 'p_to', :'today'::date + 7)));
select tests.can('d', 'member: back after all', jsonb_build_object('name', 'im_not_away', 'args', jsonb_build_object('p_id', tests.now($q$select id from public.schedule_days_off where profile_id = '00000000-0000-0000-0000-00000000000d' limit 1$q$))));
select tests.can('d', 'member: I want to join a circle', jsonb_build_object('table', 'circle_join_requests', 'op', 'insert', 'values', jsonb_build_object('circle', :'circle')), 'change');
select tests.can('d', 'member: what needs doing with guests', '{"name":"guest_today"}');
select tests.can('d', 'member: next year', '{"table":"year_items"}', 'read');
select tests.ok('member: saying something in the chat waits, with the topic''s name', x->>'status' = 'waits for their yes' and x->>'label' like '%General%' and x->>'label' like '%Pizza at 7%', x) from tests.hub('d', 'do', jsonb_build_object('name', 'chat_say', 'args', jsonb_build_object('p_topic', :'general', 'p_text', 'Pizza at 7'))) x;
select tests.ok('member: waiting is in the context', x->'waiting'->0 ? 'label', x) from public.whatsapp_member_context('50688880001') x;
select tests.ok('member: yes writes it', x->>'status' = 'done' and tests.now($q$select count(*) from public.chat_messages where body = 'Pizza at 7'$q$) = '1', x) from tests.hub('d', 'confirm', public.whatsapp_member_context('50688880001')->'waiting'->0) x;
select tests.can('d', 'member: what was said in General', jsonb_build_object('name', 'chat_read', 'args', jsonb_build_object('p_topic', :'general')));
select tests.ok('member: a group waits', x->>'status' = 'waits for their yes' and x->>'label' like '%Lea%', x) from tests.hub('d', 'do', '{"name":"chat_group","args":{"p_name":"Band practice","p_people":["00000000-0000-0000-0000-00000000000b"]}}') x;
select tests.ok('member: starts a group', tests.hub('d', 'confirm', public.whatsapp_member_context('50688880001')->'waiting'->0)->>'status' = 'done');
select tests.ok('what is written in a group stays there', x ? 'error', x) from tests.hub('d', 'do', jsonb_build_object('name', 'chat_read', 'args', jsonb_build_object('p_topic', tests.now($q$select id from public.chat_topics where name = 'Band practice'$q$)))) x;
select tests.ok('an admin doesn''t see a group they aren''t in', x::text not like '%Band practice%' and x::text like '%General%', x) from tests.hub('a', 'do', '{"name":"chat_topics"}') x;
select tests.cant('d', 'member: no riddle answers', '{"table":"trail_stops","columns":["answer"]}', 'read');
select tests.cant('d', 'member: no answering who joins a circle', '{"name":"circle_join_answer","args":{}}');
select tests.cant('d', 'member: no accounts', '{"name":"accounts"}');
select tests.cant('d', 'member: no guest facts', '{"name":"guest_facts"}');

-- A circle lead
select tests.can('b', 'lead: who asked to join', '{"table":"circle_join_requests"}', 'read');
select tests.can('b', 'lead: yes to them', jsonb_build_object('name', 'circle_join_answer', 'args', jsonb_build_object('p_request', tests.now($q$select id from public.circle_join_requests where user_id = '00000000-0000-0000-0000-00000000000d'$q$), 'p_approve', true)));
select tests.can('b', 'lead: who sleeps where', '{"name":"bed_board"}');
select tests.can('b', 'lead: a guest''s checklist', '{"name":"guest_checklist","args":{"p_stay":"00000000-0000-0000-0000-0000000000b2"}}');
select tests.can('b', 'lead: who cooks', jsonb_build_object('name', 'schedule_set_cell', 'args', jsonb_build_object('p_day', :'today'::date + 3, 'p_duty', tests.now('select id from public.schedule_duties where active limit 1'), 'p_names', array['Mia'])));
select tests.can('b', 'lead: a task for someone', jsonb_build_object('table', 'deliverables', 'op', 'insert', 'values', jsonb_build_object('title', 'Clean the stove', 'assignee_id', '00000000-0000-0000-0000-00000000000d', 'circle', :'circle')), 'change');
select tests.can('b', 'lead: an event', '{"table":"events","op":"insert","values":{"title":"Kitchen meeting","starts_at":"2027-01-10 10:00","kind":"community"}}', 'change');
select tests.can('b', 'lead: a crew''s plan', jsonb_build_object('name', 'week_plan', 'args', jsonb_build_object('p_week', date_trunc('week', :'today'::date)::date)));
select tests.can('b', 'lead: the regular week changes', '{"table":"regular_sessions","op":"insert","values":{"name":"Bread","about":"Baking","kind":"food","days":[3],"starts_at":"09:00","place":"Kitchen","status":"regular"}}', 'change');
select tests.cant('b', 'lead: no approving bookings', '{"name":"stay_confirm","args":{"p_stay":"00000000-0000-0000-0000-0000000000b1","p_total":1,"p_deposit":1}}');
select tests.cant('b', 'lead: no one''s messages', '{"table":"whatsapp_messages"}', 'read');
select tests.cant('b', 'lead: nobody''s role', '{"table":"user_profiles","op":"update","ids":["00000000-0000-0000-0000-00000000000d"],"values":{"role":"admin"}}', 'change');

-- An admin
select tests.ok('admin: teach the guest assistant', tests.hub('a', 'do', '{"name":"guest_facts_save","args":{"p_title":"Towels","p_text":"We have towels."}}')->>'status' = 'waits for their yes');
select tests.ok('admin: yes teaches it, other facts stay', x->>'status' = 'done' and tests.now($q$select (facts::text like '%We have towels.%' and facts::text like '%Quiet hours%')::text from public.whatsapp_ai_settings$q$) = 'true', x) from tests.hub('a', 'confirm', jsonb_build_object('id', tests.now($q$select id from public.hub_calls where args->>'name' = 'guest_facts_save' and status = 'pending'$q$))) x;
select tests.can('a', 'admin: accounts', '{"name":"accounts"}');
select tests.can('a', 'admin: a task that repeats', '{"table":"deliverables","op":"insert","values":{"title":"Check the pump","repeats":"month","due_date":"2027-01-10"}}', 'change');
select tests.can('a', 'admin: which templates are approved', '{"table":"whatsapp_templates"}', 'read');
select tests.can('a', 'admin: treasure hunts', '{"table":"trails","where":[{"column":"treasure","op":"=","value":true}]}', 'read');
select tests.can('a', 'admin: first aid tasks', '{"table":"initiatives","where":[{"column":"title","op":"contains","value":"first aid"}]}', 'read');
select tests.can('a', 'admin: who films', '{"table":"schedule_duties","where":[{"column":"name","op":"contains","value":"film"}]}', 'read');

-- Trying a question changes nothing
create or replace function pg_temp.try(u text, tool text, args jsonb) returns jsonb language sql as $$ select public.hub_call(('00000000-0000-0000-0000-00000000000' || u)::uuid, 'try', tool, args) $$;
select count(*) as before from public.hub_calls \gset
select tests.ok('try: a change is only told', x->>'status' = 'done' and tests.now($q$select count(*) from public.deliverables where title = 'Never made'$q$) = '0' and tests.now('select count(*) from public.hub_calls') = :'before', x) from pg_temp.try('b', 'change', '{"table":"deliverables","op":"insert","values":{"title":"Never made"}}') x;
select tests.ok('try: nor does an action', x->>'status' = 'done' and tests.now($q$select status from public.deliverables where id = '00000000-0000-0000-0000-000000000202'$q$) = 'done', x) from pg_temp.try('d', 'do', '{"name":"my_task","args":{"p_task":"00000000-0000-0000-0000-000000000202","p_status":"backlog"}}') x;
select tests.ok('try: no yes, no undo', pg_temp.try('a', 'confirm', '{"id":"00000000-0000-0000-0000-000000000202"}') ? 'error' and pg_temp.try('a', 'undo', '{"id":"00000000-0000-0000-0000-000000000202"}') ? 'error');
select tests.ok('try: nobody''s chats', pg_temp.try('d', 'do', '{"name":"chat_topics"}') ? 'error');

-- What is on, for people who aren't here yet; and off means off
select tests.ok('what''s on has public things only', x like '%Pizza night%' and x not like '%Kitchen meeting%', to_jsonb(x)) from public.whatsapp_whats_on() x;
reset role; update public.whatsapp_team_settings set members_on = false; set local role service_role;
select tests.ok('switched off: nobody by number, ticked people still can', public.whatsapp_member_context('50688880001') is null and tests.hub('d', 'read', '{"table":"events"}') ? 'error' and not tests.hub('a', 'read', '{"table":"events"}') ? 'error');
do $$ begin set local role authenticated; perform public.whatsapp_member_context('1'); insert into tests.r (label, pass) values ('nobody else asks whose number', false); exception when insufficient_privilege then insert into tests.r (label, pass) values ('nobody else asks whose number', true); end $$;
reset role;

reset role; update public.user_profiles set role = 'member' where id = '00000000-0000-0000-0000-00000000000a';
select tests.ok('not once they are no admin', public.hub_key_user(:'key') is null);
select case when pass then 'ok   ' else 'FAIL ' end || label || case when pass then '' else '  ' || coalesce(got, '') end from tests.r where not pass or current_setting('tests.all', true) = '1' order by n;
select count(*) filter (where pass) || ' of ' || count(*) || ' pass' from tests.r;
rollback;
