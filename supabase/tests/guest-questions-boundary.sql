-- Guests' questions as topics (instance/migrations/20270426900000_protopia_guest_questions.sql): admins read, only the server
-- writes, a deleted topic frees its questions. Needs the community's migrations too. Made-up people and numbers only.
\set ON_ERROR_STOP 1
begin;
create schema tests; create table tests.r (n serial, label text, pass boolean, got text); grant usage on schema tests to public; grant all on tests.r to public; grant usage on sequence tests.r_n_seq to public;
create function tests.ok(label text, pass boolean, got text default null) returns void language sql as $$ insert into tests.r (label, pass, got) values (label, coalesce(pass, false), left(got, 300)) $$;
create function tests.try(q text) returns text language plpgsql volatile as $$ declare r text; begin execute q into r; return coalesce(r, 'null'); exception when others then return 'ERROR ' || sqlerrm; end $$;
create function tests.be(u text) returns void language sql as $$ select set_config('request.jwt.claims', json_build_object('sub', '00000000-0000-0000-0000-00000000000' || u, 'role', 'authenticated')::text, true), set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000' || u, true) $$;
insert into auth.users (id, email) select ('00000000-0000-0000-0000-00000000000' || x)::uuid, x || '@example.test' from unnest(array['a', 'b']) x;
update public.user_profiles set role = 'admin', approved = true where id = '00000000-0000-0000-0000-00000000000a';
update public.user_profiles set role = 'member', approved = true where id = '00000000-0000-0000-0000-00000000000b';

set local role service_role;
insert into public.whatsapp_ai_topics (id, question, kind, suggestion) values ('10000000-0000-0000-0000-000000000001', 'How far is the sea?', 'confirm', 'Two hours');
insert into public.whatsapp_ai_questions (contact_phone, question, topic_id) values ('10000000001', 'Sea?', '10000000-0000-0000-0000-000000000001'), ('10000000002', 'New', null);
select tests.ok('nothing to confirm without an answer', tests.try($q$insert into public.whatsapp_ai_topics (question, kind) values ('x', 'confirm') returning id$q$) ~ 'ERROR');
reset role; set local role authenticated;
select tests.be('a');
select tests.ok('admin reads both, joined', tests.try('select count(*) || ''/'' || count(t.id) from public.whatsapp_ai_questions q left join public.whatsapp_ai_topics t on t.id = q.topic_id') = '2/1');
select tests.ok('admin does not write topics directly', tests.try('delete from public.whatsapp_ai_topics returning id') ~ 'ERROR');
select tests.be('b');
select tests.ok('a member sees nothing', tests.try('select (select count(*) from public.whatsapp_ai_topics) + (select count(*) from public.whatsapp_ai_questions)') = '0');
reset role; set local role anon;
select tests.ok('visitors can''t', tests.try('select count(*) from public.whatsapp_ai_topics') ~ 'ERROR');
reset role;
delete from public.whatsapp_ai_topics;
select tests.ok('its questions stay, without a topic', (select count(*) from public.whatsapp_ai_questions where topic_id is null) = 2);
select case when pass then 'ok   ' else 'FAIL ' end || label || coalesce(' [' || got || ']', '') from tests.r order by n;
rollback;
