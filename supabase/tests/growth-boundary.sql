-- Growth (instance/migrations/20270509900000_protopia_growth.sql): people in and out add up, a link stays with whoever came by it,
-- nothing here names anyone, and only the team reads it. Needs the community's migrations. Made-up people only.
\set ON_ERROR_STOP 1
begin;
create schema tests; create table tests.r (n serial, label text, pass boolean, got text); grant usage, create on schema tests to public; grant all on tests.r to public; grant usage on sequence tests.r_n_seq to public;
create function tests.ok(label text, pass boolean, got text default null) returns void language sql as $$ insert into tests.r (label, pass, got) values (label, coalesce(pass, false), left(got, 600)) $$;
create function tests.try(q text) returns text language plpgsql volatile as $$ declare r text; begin execute q into r; return coalesce(r, 'null'); exception when others then return 'ERROR ' || sqlerrm; end $$;
create function tests.be(u text) returns void language sql as $$ select set_config('request.jwt.claims', case when u = '' then '' else json_build_object('sub', '00000000-0000-0000-0000-00000000000' || u, 'role', 'authenticated')::text end, true), set_config('request.jwt.claim.sub', case when u = '' then '' else '00000000-0000-0000-0000-00000000000' || u end, true) $$;
create function tests.stay(p_n int, p_name text, p_in int, p_out int, p_stage text, p_made int, p_channel text default null, p_heard text default null, p_before boolean default false) returns uuid language plpgsql security definer as $$
declare v uuid := ('00000000-0000-0000-0001-' || lpad(p_n::text, 12, '0'))::uuid; t date := private.community_today();
begin
  insert into public.stays (id, ref, stage, entered_via, check_in, check_out, created_at, source_channel, answers, booked_before)
    values (v, '', p_stage, 'link', t + p_in, t + p_out, (t - p_made) + time '18:00', p_channel, case when p_heard is null then '{}' else jsonb_build_object('heard_from', p_heard) end, p_before);
  insert into public.stay_people (stay_id, is_booker, first_name, email) values (v, true, p_name, lower(p_name) || '@guest.test');
  return v;
end $$;
insert into auth.users (id, email, raw_user_meta_data) select ('00000000-0000-0000-0000-00000000000' || x)::uuid, x || '@example.test', json_build_object('first_name', n)::jsonb from (values ('1', 'Apple'), ('2', 'Beet'), ('3', 'Chive')) v(x, n);
update public.user_profiles set role = 'admin', approved = true where id::text ~ '01$';
update public.user_profiles set role = 'member', approved = true where id::text ~ '02$';
update public.user_profiles set role = 'circle_lead', approved = true where id::text ~ '03$';
delete from public.leads; delete from public.presence;
create function tests.now() returns jsonb language sql as $$ select public.growth_now() $$;

-- Who may
set local role authenticated;
select tests.be('2');
select tests.ok('a member sees nothing', tests.try('select public.growth_now()') ~ 'ERROR.*circle leads' and tests.try('select public.growth_link_add(''{}'')') ~ 'ERROR.*circle leads' and tests.try('select public.growth_link_change(''abc234'', ''{}'')') ~ 'ERROR.*circle leads');
select tests.ok('not the tables either', tests.try('select count(*) from public.growth_links') ~ 'ERROR.*denied' and tests.try('select count(*) from public.growth_hits') ~ 'ERROR.*denied' and tests.try('select count(*) from public.growth_arrivals') ~ 'ERROR.*denied');
select tests.be('1');
select tests.ok('not even an admin counts by hand', tests.try('select public.growth_count(''visit'')') ~ 'ERROR.*denied' and tests.try('select public.growth_arrived(''stay'', ''x'', ''y'')') ~ 'ERROR.*denied' and tests.try('select public.growth_follow(''abc234'')') ~ 'ERROR.*denied' and tests.try('select public.growth_link_for_post(''{}'', null)') ~ 'ERROR.*denied');
select tests.ok('with nothing yet the page still reads', tests.try('select jsonb_array_length(public.growth_now()->''weeks'')') = '39');
reset role; grant usage on schema tests to anon; set local role anon;
select tests.ok('nobody from outside', tests.try('select public.growth_now()') ~ 'ERROR.*denied');
set local role authenticated;

-- Links
select tests.be('3');
create temp table l as select public.growth_link_add('{"name": " Launch post ", "target": "https://x.test/incubator", "source": "Instagram", "campaign": "Lanzamiento, 6 de enero ¡ya!"}') as v; grant select on l to public;
create function tests.code() returns text language sql as $$ select v->>'code' from l $$;
select tests.ok('a circle lead makes one, with tidy tags', (select v->>'name' = 'Launch post' and v->>'source' = 'instagram' and v->>'medium' = 'social' and v->>'campaign' = 'lanzamiento-6-de-enero-ya' and v->>'code' ~ '^[a-z0-9]{6}$' from l), (select v::text from l));
select tests.ok('not to an address that isn''t https', tests.try('select public.growth_link_add(''{"name": "x", "target": "javascript:alert(1)", "source": "x"}'')') ~ 'ERROR.*target');
set local role service_role;
select tests.ok('opening it says where to', (select x->>'target' = 'https://x.test/incubator' from public.growth_follow(upper(tests.code())) x) and public.growth_follow(tests.code(), false) is not null and public.growth_follow('zzzzzz') is null);
select tests.ok('a robot isn''t counted, a person is', (select sum(n) from public.growth_hits where kind = 'open' and code = tests.code()) = 1);
select public.growth_count('visit', tests.code(), 'spoofed', '/incubator'), public.growth_count('visit', null, 'google', '/'), public.growth_count('visit', 'nope99', 'google', '/'), public.growth_count('nonsense', null, 'x', '/');
select tests.ok('visits count, the link says the source', (select sum(n) from public.growth_hits where kind = 'visit' and source = 'google' and code = '') = 2 and (select source from public.growth_hits where kind = 'visit' and code = tests.code()) = 'instagram' and not exists (select 1 from public.growth_hits where kind = 'nonsense'));
reset role; insert into public.growth_hits (day, kind, page, n) select private.community_today(), 'visit', 'p' || g, 1 from generate_series(1, 300) g; insert into public.growth_hits (day, kind, n) values (private.community_today() - 401, 'visit', 5); set local role service_role;
select public.growth_count('visit', null, 'made-up-' || g, '/p' || g) from generate_series(1, 20) g;
select tests.ok('a flood of made-up names stays one line', (select n from public.growth_hits where source = 'other' and page = '') = 20);
reset role; update public.growth_hits set n = 20000 where day = private.community_today() and page = 'p1'; set local role service_role;
select public.growth_count('visit', null, 'google', '/'), public.growth_follow(tests.code());
select tests.ok('a day has an end, and a link still opens after it', (select sum(n) from public.growth_hits where source = 'google') = 2 and public.growth_follow(tests.code())->>'target' is not null);
reset role; delete from public.growth_hits where day = private.community_today() and source not in ('google', 'instagram'); 
create temp table was as select * from public.growth_hits where day = private.community_today(); delete from public.growth_hits where day = private.community_today(); set local role service_role;
select public.growth_count('visit', null, 'google', '/');
select tests.ok('older than 13 months is cleared', (select count(*) from public.growth_hits) = 1);
reset role; delete from public.growth_hits; insert into public.growth_hits select * from was; set local role service_role;

reset role;

-- People in and out. Days from today: came 20 days ago for 10; 8 ago, still here for 30; two rooms in a row; coming in 9; cancelled
select tests.stay(1, 'Endive', -20, -10, 'left', 60, 'instagram'), tests.stay(2, 'Fig', -8, 30, 'on_site', 10, null, 'My friend told me'), tests.stay(3, 'Grape', -30, -16, 'left', 90, 'asked', 'saw it on insta', true), tests.stay(4, 'Grape', -16, 2, 'on_site', 17),
  tests.stay(5, 'Hops', 9, 23, 'confirmed', 3), tests.stay(6, 'Iceplant', 5, 9, 'not_coming', 3), tests.stay(7, 'Jicama', 12, 20, 'new', 1, 'google');
insert into public.presence (profile_id, presence, starts_on, note) values ('00000000-0000-0000-0000-000000000003', 'on_site', private.community_today() - 3, 'lives here');
select tests.be('1'); set local role authenticated;
create temp table g as select tests.now() as v; grant select on g to public;
select tests.ok('here today: two guests and one who lives here', (select (v->>'here')::int from g) = 3, (select v->>'here' from g));
select tests.ok('each week follows from the one before: here + came - went', not exists (select 1 from (select (w->>'here')::int as here, lag((w->>'here')::int) over (order by w->>'week') as was, (w->>'came')::int as came, (w->>'went')::int as went from g, jsonb_array_elements(v->'weeks') w) x where here <> was + came - went), (select v->'weeks' from g)::text);
-- Grape has no account here, so the two stays are two people until there is one; their totals still add up
select tests.ok('arrivals say how far ahead, and unknown as unknown', (select v->'arrivals' from g)::text ~ '"ahead": 40' and (select v->'arrivals' from g)::text ~ '"ahead": null', (select v->'arrivals' from g)::text);
select tests.ok('no names, emails or phone numbers in it', (select v::text from g) !~* 'eva|fay|gus|hal|@');
reset role;

-- A link stays with whoever came by it
insert into public.whatsapp_messages (direction, source, contact_phone, contact_name, body) values ('inbound', 'customer', '50688880001', 'Kale', 'Hi Protopia! (via ' || tests.code() || ')');
insert into public.whatsapp_messages (direction, source, contact_phone, contact_name, body) values ('inbound', 'customer', '50688880002', 'Leek', 'Hi (via zzzzz9)');
insert into public.email_messages (direction, contact_email, contact_name, mailbox, subject, body_text, provider_id) values ('inbound', 'mango@guest.test', 'Mango', 'info@example.org', 'Website form: Volunteer', 'x', 'web-volunteer-abc');
set local role service_role;
select tests.ok('a form is remembered by its link', public.growth_arrived('form', 'web-volunteer-abc', tests.code()) and not public.growth_arrived('form', 'web-nothing', tests.code()) and not public.growth_arrived('form', 'web-volunteer-abc', 'zzzzz9'));
select tests.ok('a stay too', public.growth_arrived('stay', '00000000-0000-0000-0001-000000000005', tests.code()));
reset role; select tests.be('1'); set local role authenticated;
create temp table o as select r.* from jsonb_to_recordset(tests.now()->'leads') r(week date, origin text, way text, code text, n int, asked int, booked int, came int); grant select on o to public;
select tests.ok('three leads by that link, one booked', (select sum(n) = 3 and sum(booked) = 1 and min(origin) = 'instagram' and max(origin) = 'instagram' from o where code = tests.code()), (select json_agg(o)::text from o));
select tests.ok('a link we don''t know is no link', (select sum(n) from o where way = 'whatsapp' and origin = 'unknown' and code = '') = 1);
select tests.ok('without a link, what the booking says or what they answered', (select sum(came) from o where origin = 'member') = 1 and (select sum(n) from o where origin = 'google' and asked = 1 and booked = 0) = 1 and (select sum(came) from o where origin = 'instagram' and code = '') = 2, (select json_agg(o)::text from o));
select tests.ok('their page shows the link', public.growth_link_of((select public.lead_find('phone', '50688880001')))->>'code' = tests.code() and public.growth_link_of((select public.lead_find('email', 'hops@guest.test')))->>'code' = tests.code() and public.growth_link_of((select public.lead_find('phone', '50688880002'))) is null);
select tests.be('3');
select tests.ok('a circle lead sees the sums, not whose link it was', tests.try('select public.growth_now()->>''here''') = '3' and tests.try('select public.growth_link_of(gen_random_uuid())') ~ 'ERROR');
select public.growth_link_change(tests.code(), '{"is_off": true, "name": "Old one"}');
select tests.ok('off the list, still working', (select x->>'is_off' = 'true' and x->>'name' = 'Old one' from jsonb_array_elements(tests.now()->'links') x));
set local role service_role;
select tests.ok('and it still opens', public.growth_follow(tests.code()) is not null);

-- A post gets one link
reset role; select tests.be(''); set local role service_role;
insert into public.marketing_folders (id, name) values ('00000000-0000-0000-0002-000000000001', 'T');
insert into public.marketing_assets (id, folder_id, name, path, status) values ('00000000-0000-0000-0003-000000000001', '00000000-0000-0000-0002-000000000001', 'P', '00000000-0000-0000-0000-000000000001/00000000-0000-0000-0000-000000000001.png', 'approved');
insert into public.marketing_posts (id, asset_id, channel_id, channel_name, platform, post_at) values ('00000000-0000-0000-0004-000000000001', '00000000-0000-0000-0003-000000000001', 'c', 'Ours', 'instagram', now());
select tests.ok('asked twice, the same link', public.growth_link_for_post('{"post_id": "00000000-0000-0000-0004-000000000001", "name": "P", "target": "https://x.test/", "source": "instagram"}', null)->>'code' = public.growth_link_for_post('{"post_id": "00000000-0000-0000-0004-000000000001", "name": "P", "target": "https://x.test/", "source": "instagram"}', null)->>'code');

select n || ' ' || case when pass then 'ok   ' else 'FAIL ' end || label || case when pass then '' else ' :: ' || coalesce(got, '') end from tests.r order by n;
select count(*) filter (where not pass) || ' failed of ' || count(*) from tests.r;
rollback;
