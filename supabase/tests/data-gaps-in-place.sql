-- Answering and sorting from /data-gaps (instance/migrations/20270405900000). Needs the community's migrations too, so it
-- isn't part of run.sh's core set. Made-up people only.
\set ON_ERROR_STOP 1
\o /dev/null
begin;
create schema tests; create table tests.r (n serial, label text, pass boolean, got text); grant usage on schema tests to public; grant all on tests.r to public; grant usage on sequence tests.r_n_seq to public;
create function tests.ok(label text, pass boolean, got text default null) returns void language sql as $$ insert into tests.r (label, pass, got) values (label, coalesce(pass, false), left(got, 700)) $$;
create function tests.now(q text) returns text language plpgsql volatile security definer as $$ declare r text; begin execute q into r; return r; end $$;
create function tests.try(q text) returns text language plpgsql as $$ declare r text; begin execute q into r; return coalesce(r, 'null'); exception when others then return 'ERR ' || sqlerrm; end $$;
create function tests.as(u text) returns void language sql as $$ select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000' || u, true) $$;
insert into auth.users (id, email, raw_user_meta_data) values ('00000000-0000-0000-0000-00000000000a', 'a@example.test', '{"first_name":"Ada"}'), ('00000000-0000-0000-0000-00000000000d', 'm@example.test', '{"first_name":"Mia"}'), ('00000000-0000-0000-0000-00000000000e', 'n@example.test', '{"first_name":"Mia"}');
update public.user_profiles set role = 'admin', approved = true where id = '00000000-0000-0000-0000-00000000000a';
update public.user_profiles set role = 'member', approved = true, last_name = 'Two' where id in ('00000000-0000-0000-0000-00000000000d', '00000000-0000-0000-0000-00000000000e');
insert into public.initiatives (id, title, status) values ('00000000-0000-0000-0000-0000000000f1', 'Garden', 'active');
insert into public.data_gaps (id, key, kind, about, question, profile_id, initiative_id, priority) values
 ('00000000-0000-0000-0000-000000000201', 'diet:00000000-0000-0000-0000-00000000000d', 'diet', 'Mia', null, '00000000-0000-0000-0000-00000000000d', null, 1),
 ('00000000-0000-0000-0000-000000000202', 'project_lead:00000000-0000-0000-0000-0000000000f1', 'project_lead', 'Garden', null, null, '00000000-0000-0000-0000-0000000000f1', 4),
 ('00000000-0000-0000-0000-000000000203', 'test:gate', 'other', 'Gate', 'Who has the key?', null, null, 5);
insert into public.whatsapp_captures (id, user_id, kind, said, label, status) select ('00000000-0000-0000-0000-00000000030' || g)::uuid, '00000000-0000-0000-0000-00000000000a', 'unsorted', 'thing ' || g, 'thing ' || g, 'to_sort' from generate_series(1, 7) g;
set local role authenticated;

select tests.as('d');
select tests.ok('a member can''t sort', tests.try($q$select public.whatsapp_capture_sort('00000000-0000-0000-0000-000000000301', '{"kind":"task","title":"Fix it"}')$q$) = 'ERR Only admins can do this.');
select tests.ok('a member can''t change an answer', tests.try($q$select public.data_gap_change('00000000-0000-0000-0000-000000000201', 'vegan')$q$) = 'ERR Only the team can do this.');
select tests.ok('a member gets no money questions', tests.now('select count(*) from public.data_gap_questions()') = '0');
select tests.as('a');
create temp table s (k text, id uuid); grant all on s to public;

insert into s select 'task', (public.whatsapp_capture_sort('00000000-0000-0000-0000-000000000301', '{"kind":"task","title":"Fix the tap","person_id":"00000000-0000-0000-0000-00000000000d","due_date":"2027-01-09"}')->>'id')::uuid;
select tests.ok('a task is made, with who and when', tests.now($q$select title || assignee_id || due_date from public.deliverables where title = 'Fix the tap'$q$) = 'Fix the tap00000000-0000-0000-0000-00000000000d2027-01-09');
select tests.ok('and it''s off the list', tests.now($q$select status from public.whatsapp_captures where id = '00000000-0000-0000-0000-000000000301'$q$) = 'sorted');
select public.whatsapp_capture_act((select id from s where k = 'task'), 'undo');
select tests.ok('undo: no task, back on the list', tests.now($q$select count(*) from public.deliverables where title = 'Fix the tap'$q$) = '0' and tests.now($q$select status from public.whatsapp_captures where id = '00000000-0000-0000-0000-000000000301'$q$) = 'to_sort');

select tests.ok('an unclear diet changes nothing', tests.try($q$select public.whatsapp_capture_sort('00000000-0000-0000-0000-000000000302', '{"kind":"correction","person_id":"00000000-0000-0000-0000-00000000000d","field":"diet","value":"them"}')$q$) like 'ERR%' and tests.now($q$select status from public.whatsapp_captures where id = '00000000-0000-0000-0000-000000000302'$q$) = 'to_sort');
insert into s select 'diet', (public.whatsapp_capture_sort('00000000-0000-0000-0000-000000000302', '{"kind":"answer","gap_id":"00000000-0000-0000-0000-000000000201","text":"vegetarian"}')->>'id')::uuid;
select tests.ok('an answer fills the gap', tests.now($q$select diet::text from public.user_food where user_id = '00000000-0000-0000-0000-00000000000d'$q$) = '{vegetarian}' and tests.now($q$select status from public.data_gaps where id = '00000000-0000-0000-0000-000000000201'$q$) = 'answered');
insert into s select 'diet2', (public.whatsapp_capture_sort((select id from s where k = 'diet'), '{"kind":"answer","gap_id":"00000000-0000-0000-0000-000000000201","text":"vegan"}')->>'id')::uuid;
select tests.ok('a saved answer is corrected in one go', tests.now($q$select diet::text from public.user_food where user_id = '00000000-0000-0000-0000-00000000000d'$q$) = '{vegan}' and tests.now($q$select string_agg(status, ',' order by created_at, status) from public.whatsapp_captures where kind = 'answer'$q$) in ('saved,undone', 'undone,saved') and tests.now($q$select status from public.whatsapp_captures where id = '00000000-0000-0000-0000-000000000302'$q$) = 'sorted');
select tests.ok('an unclear correction keeps what was there', tests.try($q$select public.whatsapp_capture_sort((select id from s where k = 'diet2'), '{"kind":"answer","gap_id":"00000000-0000-0000-0000-000000000201","text":"dunno, blue"}')$q$) = 'ERR not clear' and tests.now($q$select diet::text from public.user_food where user_id = '00000000-0000-0000-0000-00000000000d'$q$) = '{vegan}');

insert into s select 'allergy', (public.whatsapp_capture_sort('00000000-0000-0000-0000-000000000303', '{"kind":"correction","person_id":"00000000-0000-0000-0000-00000000000d","field":"allergies","value":"shrimp"}')->>'id')::uuid;
select public.whatsapp_capture_sort((select id from s where k = 'allergy'), '{"kind":"correction","person_id":"00000000-0000-0000-0000-00000000000d","field":"allergies","value":"nuts"}');
select tests.ok('a corrected allergy replaces the wrong one', tests.now($q$select allergies from public.user_food where user_id = '00000000-0000-0000-0000-00000000000d'$q$) = 'nuts', tests.now($q$select allergies from public.user_food where user_id = '00000000-0000-0000-0000-00000000000d'$q$));
select public.whatsapp_capture_sort('00000000-0000-0000-0000-000000000304', '{"kind":"shop_add","title":"Rope","quantity":"10 m","urgent":false}');
select tests.ok('shopping', tests.now($q$select count(*) from public.supply_items where name = 'Rope'$q$) = '1');
select public.whatsapp_capture_sort('00000000-0000-0000-0000-000000000305', '{"kind":"brain","note_kind":"decision"}');
select tests.ok('a note keeps their words', tests.now($q$select kind || body from public.brain_notes where body = 'thing 5'$q$) = 'decisionthing 5');
select public.whatsapp_capture_sort('00000000-0000-0000-0000-000000000306', '{"kind":"feedback","feedback_kind":"bug","text":"Page is slow"}');
select tests.ok('feedback', tests.now($q$select kind from public.bug_reports where message = 'Page is slow'$q$) = 'bug');
select tests.ok('nothing else goes through', tests.try($q$select public.whatsapp_capture_sort('00000000-0000-0000-0000-000000000307', '{"kind":"needs_ok","text":"pay"}')$q$) = 'ERR Choose what this is.');
select tests.ok('not twice', tests.try($q$select public.whatsapp_capture_sort('00000000-0000-0000-0000-000000000306', '{"kind":"task","title":"Again"}')$q$) = 'ERR Someone already dealt with this one.');

select tests.ok('two with one name: by name it waits', public.data_gap_answer('00000000-0000-0000-0000-000000000202', 'Mia') = 'check');
select tests.ok('chosen from the list it''s saved', public.data_gap_answer('00000000-0000-0000-0000-000000000202', '00000000-0000-0000-0000-00000000000e') = 'answered' and tests.now($q$select lead_user_id from public.initiatives where title = 'Garden'$q$) = '00000000-0000-0000-0000-00000000000e');
select tests.ok('and kept by name', tests.now($q$select answer from public.data_gaps where kind = 'project_lead' and about = 'Garden'$q$) = 'Mia Two');
select tests.ok('changed to someone else', public.data_gap_change('00000000-0000-0000-0000-000000000202', '00000000-0000-0000-0000-00000000000a') = 'answered' and tests.now($q$select lead_user_id from public.initiatives where title = 'Garden'$q$) = '00000000-0000-0000-0000-00000000000a');
select public.data_gap_answer('00000000-0000-0000-0000-000000000203', 'Bo'); select public.data_gap_change('00000000-0000-0000-0000-000000000203', 'Cy');
select tests.ok('a changed answer leaves one note in the brain', tests.now($q$select string_agg(body, '|') from public.brain_notes where body like 'Who has the key%'$q$) = 'Who has the key? Cy');

reset role;
insert into public.stays (id, booker_id, check_in, check_out, stage, total_amount, price_unsure) values ('00000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-00000000000d', current_date + 3, current_date + 17, 'confirmed', 320, 'worked_out');
insert into public.stay_people (stay_id, profile_id, is_booker, first_name) values ('00000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-00000000000d', true, 'Mia');
select private.data_gaps_refresh();
set local role authenticated;
select tests.ok('the money question says the amount', q.question like '%$320%', q.question) from public.data_gap_questions() q;
select tests.ok('yes confirms it', public.data_gap_answer(q.id, 'yes') = 'answered') from public.data_gap_questions() q;
select tests.ok('and only then it''s agreed', tests.now('select total_amount || coalesce(price_unsure, ''-'') from public.stays') = '320.00-');

reset role;
\pset format unaligned
\pset tuples_only on
\o
select case when pass then 'ok    ' else 'FAIL  ' end || label || case when pass then '' else ' :: ' || coalesce(got, '') end from tests.r order by n;
rollback;
