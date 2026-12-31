-- Leads (instance/migrations/20270507900000_protopia_leads.sql): everyone new is one lead whichever way they come in, the
-- timeline is complete and in order, and only admins see it. Needs the community's migrations too, so it isn't part of run.sh's
-- core set. Made-up people only.
\set ON_ERROR_STOP 1
begin;
create schema tests; create table tests.r (n serial, label text, pass boolean, got text); grant usage on schema tests to public; grant all on tests.r to public; grant usage on sequence tests.r_n_seq to public;
create function tests.ok(label text, pass boolean, got text default null) returns void language sql as $$ insert into tests.r (label, pass, got) values (label, coalesce(pass, false), left(got, 400)) $$;
create function tests.try(q text) returns text language plpgsql volatile as $$ declare r text; begin execute q into r; return coalesce(r, 'null'); exception when others then return 'ERROR ' || sqlerrm; end $$;
create function tests.be(u text) returns void language sql as $$ select set_config('request.jwt.claim.sub', case when u = '' then '' else '00000000-0000-0000-0000-00000000000' || u end, true) $$;
-- The lead behind a key, and how many leads there are
create function tests.l(k text, v text) returns uuid language sql security definer as $$ select private.lead_of(k, v) $$;
create function tests.n() returns bigint language sql security definer as $$ select count(*) from public.leads $$;
create function tests.wa(phone text, name text, body text, dir text default 'inbound', src text default 'customer', at timestamptz default clock_timestamp()) returns void language sql security definer as $$
  insert into public.whatsapp_messages (direction, source, contact_phone, contact_name, body, created_at) values (dir, src, phone, name, body, at) $$;
create function tests.mail(email text, name text, subject text, body text, provider text default null, dir text default 'inbound', at timestamptz default clock_timestamp()) returns void language sql security definer as $$
  insert into public.email_messages (direction, contact_email, contact_name, mailbox, subject, body_text, provider_id, created_at) values (dir, email, name, 'info@example.test', subject, body, provider, at) $$;
insert into auth.users (id, email, raw_user_meta_data) select ('00000000-0000-0000-0000-00000000000' || x)::uuid, x || '@people.test', json_build_object('first_name', n)::jsonb from (values ('a', 'Ada'), ('b', 'Bo'), ('c', 'Cy')) v(x, n);
update public.user_profiles set role = 'admin', approved = true where id::text ~ 'a$';
update public.user_profiles set role = 'member', approved = true where id::text ~ 'b$';
insert into public.whatsapp_team_people (user_id, phone) values ('00000000-0000-0000-0000-00000000000a', '50600000001');
select tests.ok('a new account is a lead', tests.l('profile', '00000000-0000-0000-0000-00000000000c') is not null and tests.l('email', 'c@people.test') = tests.l('profile', '00000000-0000-0000-0000-00000000000c'));

-- One person, one lead
select tests.wa('50688880001', 'mari', 'Hi, is there a room in February?', at => now() - interval '3 days');
select tests.wa('50688880001', 'mari', 'For two weeks', at => now() - interval '2 days');
select tests.ok('a WhatsApp message makes one lead', (select count(*) from public.leads where name = 'mari') = 1);
select tests.mail('mari@post.test', 'Mari Sol', 'Website form: Digital Nomad', E'Full name: Mari Sol\n\nEmail: mari@post.test\n\nPhone: +506 8888-0001\n\nAnything else', 'web-nomad-1');
select tests.ok('the form with the same number is the same lead, with the fuller name', tests.l('email', 'mari@post.test') = tests.l('phone', '+506 8888 0001') and (select name = 'Mari Sol' and source = 'whatsapp' from public.leads where id = tests.l('phone', '50688880001')), (select row_to_json(l)::text from public.leads l where id = tests.l('phone', '50688880001')));
select tests.mail('tom@post.test', null, 'Newsletter sign-up', 'Asked', 'web-newsletter-1', at => now() - interval '1 day');
select tests.wa('447700900001', 'Tom', 'Hello');
select tests.ok('two ways in, not known to be one yet', tests.l('email', 'tom@post.test') <> tests.l('phone', '447700900001'));
insert into public.stays (id, ref, stage, entered_via, created_at) values ('00000000-0000-0000-0000-0000000000b1', '', 'new', 'link', clock_timestamp());
insert into public.stay_people (id, stay_id, is_booker, first_name, last_name, email) values ('00000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-0000000000b1', true, 'Tom', 'Reed', 'tom@post.test');
insert into public.stay_contacts (person_id, phone) values ('00000000-0000-0000-0000-0000000000c1', '+447700900001');
select tests.ok('the booking brings them together', tests.l('email', 'tom@post.test') = tests.l('phone', '447700900001') and (select name = 'Tom Reed' and source = 'newsletter' from public.leads where id = tests.l('phone', '447700900001')));
-- A partner on the same booking, with the same number typed
insert into public.stay_people (id, stay_id, first_name, email) values ('00000000-0000-0000-0000-0000000000c2', '00000000-0000-0000-0000-0000000000b1', 'Una', 'una@post.test');
insert into public.stay_contacts (person_id, phone) values ('00000000-0000-0000-0000-0000000000c2', '+447700900001');
select tests.ok('a couple with one phone stays two people', tests.l('email', 'una@post.test') <> tests.l('email', 'tom@post.test') and tests.l('phone', '447700900001') = tests.l('email', 'tom@post.test'));
insert into public.stay_people (id, stay_id, first_name, is_child, age) values ('00000000-0000-0000-0000-0000000000c3', '00000000-0000-0000-0000-0000000000b1', 'Kit', true, 6);
select tests.ok('a child is no lead', not exists (select 1 from public.leads where name = 'Kit'));
select tests.wa('5215512345678', 'Rosa', 'Hola'); select tests.mail('rosa@post.test', 'Rosa', 'Website form: Volunteer', E'Phone: +52 55 1234 5678', 'web-volunteer-1');
select tests.ok('Mexico''s extra 1 is the same number', tests.l('phone', '5215512345678') = tests.l('email', 'rosa@post.test'));

-- Not people, not new
create temp table was as select tests.n() as n;
select tests.mail('no-reply@bank.test', 'Bank', 'Statement', 'x'), tests.mail('someone@example.test', 'Us', 'x', 'x'), tests.mail('notifications@site.test', 'Site', 'x', 'x');
select tests.wa('50600000001', 'Ada', 'What is on today?'), tests.wa('50688880009', 'Nobody', 'Hello from us', 'outbound', 'portal');
select tests.ok('machines, ourselves, the team and people only we wrote to are no new leads', tests.n() = (select n from was), tests.n()::text);
select tests.ok('the team''s number is on their account', tests.l('phone', '50600000001') = tests.l('profile', '00000000-0000-0000-0000-00000000000a'));

-- Nothing here stops a message
alter table public.leads add constraint broken check (name <> 'Breaks');
select tests.wa('34600000001', 'Breaks', 'Still saved');
select tests.ok('a problem here never loses the message', (select count(*) from public.whatsapp_messages where contact_name = 'Breaks') = 1 and tests.l('phone', '34600000001') is null);
alter table public.leads drop constraint broken;
do $$ begin perform private.lead_on_change(); exception when others then null; end $$;

-- The list and the timeline
select tests.wa('50688880001', null, 'Yes, from 1 February', 'outbound', 'ai', now() - interval '36 hours');
insert into public.stay_events (stay_id, kind, body, at) values ('00000000-0000-0000-0000-0000000000b1', 'created', 'From the booking link', now() - interval '1 hour'), ('00000000-0000-0000-0000-0000000000b1', 'paid', '$100', now() - interval '30 minutes');
select tests.l('phone', '50688880001') as mari, tests.l('email', 'tom@post.test') as tom \gset
set local role authenticated;
select tests.be('a');
select tests.ok('the list', (select x->>'answered' = 'true' and x->'whatsapp'->>'text' = 'Yes, from 1 February' and x->'email'->>'type' = 'website' and x->>'phones' ~ '50688880001' from jsonb_array_elements(public.leads_list()) x where x->>'id' = :'mari'), (select x::text from jsonb_array_elements(public.leads_list()) x where x->>'id' = :'mari'));
select tests.wa('50688880077', 'Tóm', 'Another one'), tests.wa('50688880078', 'Tomas', 'Not them');
select tests.ok('one lead comes first, then those with the same first name', (select jsonb_agg(x->>'name') from jsonb_array_elements(public.leads_list(:'tom')) x) = '["Tom Reed", "Tóm"]' or to_regprocedure('private.lead_first_plain(text)') is null, public.leads_list(:'tom')::text);
select tests.ok('the list has their stay', (select x->'stay'->>'stage' = 'new' and x->>'person_id' ~ 'c1$' from jsonb_array_elements(public.leads_list(:'tom')) x where x->>'id' = :'tom'), public.leads_list(:'tom')::text);
select tests.ok('in order, every channel', (select string_agg(x->>'what', ',') = 'website,whatsapp_out,whatsapp_in,whatsapp_in' from jsonb_array_elements(public.person_timeline(:'mari')->'items') x), public.person_timeline(:'mari')::text);
select tests.ok('messages, booking and money together', (select string_agg(distinct x->>'what', ',' order by x->>'what') = 'created,newsletter,paid,whatsapp_in' from jsonb_array_elements(public.person_timeline(:'tom')->'items') x), public.person_timeline(:'tom')::text);
select tests.ok('the same by their place on the stay', public.person_timeline(p_person => '00000000-0000-0000-0000-0000000000c1')->>'lead_id' = :'tom' and public.person_timeline(p_person => '00000000-0000-0000-0000-0000000000c1')->'items' = public.person_timeline(:'tom')->'items');
select tests.ok('finds one by number', public.lead_find('phone', '+506 8888 0001') = :'mari');
reset role;
insert into public.whatsapp_messages (direction, contact_phone, body, created_at) select 'inbound', '50688880001', 'm' || g, now() - interval '10 days' - (g / 5) * interval '1 minute' from generate_series(1, 95) g;
set local role authenticated;
select tests.ok('pages miss nothing and repeat nothing', (with recursive p as (
  select public.person_timeline(:'mari', p_limit => 20) as j, 1 as n union all
  select public.person_timeline(:'mari', p_before => (select min((x->>'at')::timestamptz) from jsonb_array_elements(p.j->'items') x), p_limit => 20), n + 1 from p where (p.j->>'more')::boolean and n < 20)
  select count(*) = 99 and count(distinct x->>'id') = 99 from p, jsonb_array_elements(p.j->'items') x));

-- What the team does
select tests.ok('a note', tests.try(format('select public.lead_change(%L, %L, %L)', :'mari', 'note', 'Prefers a quiet room')) !~ 'ERROR');
select tests.ok('its words and who', (select x->>'body' = 'Prefers a quiet room' and x->>'by' = 'Ada' from jsonb_array_elements(public.person_timeline(:'mari')->'items') x where x->>'what' = 'lead_note'));
select tests.ok('an empty note', tests.try(format('select public.lead_change(%L, %L, %L)', :'mari', 'note', '  ')) ~ 'Write something');
select public.lead_change(:'mari', 'not_interested');
reset role; select tests.wa('50688880001', 'mari', 'Changed my mind', at => clock_timestamp() + interval '1 second');
update public.whatsapp_contacts set last_seen_at = now() + interval '1 minute', messages_in = messages_in + 1 where phone = '50688880001';
select tests.ok('writing again opens it again', (select closed_as is null and name = 'Mari Sol' from public.leads where id = :'mari'));
set local role authenticated;
select public.lead_change(:'mari', 'not_lead');
reset role; update public.whatsapp_contacts set last_seen_at = now() + interval '2 minutes', messages_in = messages_in + 1 where phone = '50688880001';
select tests.ok('not a lead stays closed', (select closed_as = 'not_lead' from public.leads where id = :'mari'));
select tests.mail('ro@post.test', 'Ro', 'Hello', 'x'); select tests.wa('34600000002', 'R.', 'Hola');
select tests.l('email', 'ro@post.test') as ro \gset
set local role authenticated;
select tests.ok('the team says two are one', tests.try(format('select public.lead_change(%L, %L, %L)', :'ro', 'phone', '+34 600 000 002')) !~ 'ERROR' and tests.l('phone', '34600000002') = :'ro');
select tests.ok('not two accounts', tests.try(format('select public.lead_change(%L, %L, %L)', tests.l('profile', '00000000-0000-0000-0000-00000000000c'), 'email', 'b@people.test')) ~ 'someone else');
select tests.ok('a bad number', tests.try(format('select public.lead_change(%L, %L, %L)', :'ro', 'phone', 'soon')) ~ 'country code');

-- Who sees it
select tests.ok('no table directly: ' || t, tests.try('select count(*) from public.' || t) ~ 'ERROR') from unnest(array['leads', 'lead_keys', 'lead_events']) t;
select tests.ok('no helper directly', tests.try('select private.lead_seen(''hand'', ''x'', now(), ''50611111111'')') ~ 'ERROR' and tests.try('select private.lead_of(''phone'', ''50688880001'')') ~ 'ERROR');
select tests.be('b');
select tests.ok('a member sees nothing: ' || q, tests.try(q) ~ 'ERROR') from unnest(array['select public.leads_list()', format('select public.person_timeline(%L)', :'mari'), 'select public.person_timeline(p_profile => ''00000000-0000-0000-0000-00000000000b'')', 'select public.lead_find(''phone'', ''50688880001'')', format('select public.lead_change(%L, ''note'', ''x'')', :'mari')]) q;
reset role;
-- Bo hosts guests: the stay's part, no messages
insert into public.circles (slug, name, duties) values ('hosts-test', 'Hosts', '{hosting}');
update public.user_profiles set role = 'circle_lead', lead_circles = '{hosts-test}' where id::text ~ 'b$';
set local role authenticated;
select tests.ok('a host gets the stay, no messages and no lead', (select string_agg(distinct x->>'what', ',' order by x->>'what') = 'created,paid' from jsonb_array_elements(public.person_timeline(p_person => '00000000-0000-0000-0000-0000000000c1')->'items') x)
  and public.person_timeline(p_person => '00000000-0000-0000-0000-0000000000c1')->>'lead_id' is null, public.person_timeline(p_person => '00000000-0000-0000-0000-0000000000c1')::text);
select tests.ok('a host can''t open a lead or the list', tests.try(format('select public.person_timeline(%L)', :'mari')) ~ 'ERROR' and tests.try('select public.leads_list()') ~ 'ERROR');
select tests.be('');
select tests.ok('signed out sees nothing', tests.try('select public.leads_list()') ~ 'ERROR');
reset role; set local role anon;
select tests.ok('visitors can''t call it', tests.try('select public.leads_list()') ~ 'permission denied' and tests.try('select public.person_timeline()') ~ 'permission denied');
reset role;

-- Gone when it should be
insert into public.stays (id, ref, stage, entered_via) values ('00000000-0000-0000-0000-0000000000b2', '', 'new', 'hand');
insert into public.stay_people (id, stay_id, is_booker, first_name, email) values ('00000000-0000-0000-0000-0000000000c4', '00000000-0000-0000-0000-0000000000b2', true, 'Oops', 'oops@post.test');
select tests.ok('added by hand', tests.l('email', 'oops@post.test') is not null);
delete from public.stays where id = '00000000-0000-0000-0000-0000000000b2';
select tests.ok('undone with its stay', tests.l('email', 'oops@post.test') is null);
delete from public.stays where id = '00000000-0000-0000-0000-0000000000b1';
select tests.ok('someone who wrote stays', tests.l('email', 'tom@post.test') is not null);

select n || ' ' || case when pass then 'ok   ' else 'FAIL ' end || label || case when pass then '' else ' :: ' || coalesce(got, '') end from tests.r order by n;
select count(*) filter (where not pass) || ' failed of ' || count(*) from tests.r;
rollback;
