-- Marketing assets in the posting schedule (instance/migrations/20270417900000_protopia_marketing_posts.sql): only something
-- approved goes in, it stays as approved while it waits, and only the server writes. Needs the community's migrations.
-- Made-up people and files only.
\set ON_ERROR_STOP 1
begin;
create schema tests; create table tests.r (n serial, label text, pass boolean, got text); grant usage on schema tests to public; grant all on tests.r to public; grant usage on sequence tests.r_n_seq to public;
create function tests.ok(label text, pass boolean, got text default null) returns void language sql as $$ insert into tests.r (label, pass, got) values (label, coalesce(pass, false), left(got, 300)) $$;
create function tests.try(q text) returns text language plpgsql volatile as $$ declare r text; begin execute q into r; return coalesce(r, 'null'); exception when others then return 'ERROR ' || sqlerrm; end $$;
create function tests.be(u text) returns void language sql as $$ select set_config('request.jwt.claims', case when u = '' then '' else json_build_object('sub', '00000000-0000-0000-0000-00000000000' || u, 'role', 'authenticated')::text end, true), set_config('request.jwt.claim.sub', case when u = '' then '' else '00000000-0000-0000-0000-00000000000' || u end, true) $$;
insert into auth.users (id, email, raw_user_meta_data) select ('00000000-0000-0000-0000-00000000000' || x)::uuid, x || '@example.test', json_build_object('first_name', n)::jsonb
  from (values ('1', 'Ada'), ('2', 'Bo'), ('3', 'Eli')) v(x, n);
update public.user_profiles set role = 'admin', approved = true where id::text ~ '01$';
update public.user_profiles set role = 'member', approved = true where id::text ~ '02$';
update public.user_profiles set role = 'joining' where id::text ~ '03$';
select tests.be('');
insert into public.marketing_folders (id, name) values ('00000000-0000-0000-0001-000000000001', 'Tests');
insert into public.marketing_assets (id, folder_id, name, path, created_by, caption) values ('00000000-0000-0000-0002-000000000001', '00000000-0000-0000-0001-000000000001', 'Gold', '00000000-0000-0000-0000-000000000002/00000000-0000-0000-0000-000000000001.png', '00000000-0000-0000-0000-000000000002', 'Words');
create function tests.a() returns uuid language sql immutable as $$ select '00000000-0000-0000-0002-000000000001'::uuid $$;
create function tests.put() returns text language sql immutable as $$ select 'insert into public.marketing_posts (asset_id, channel_id, channel_name, platform, post_at) values (tests.a(), ''c'', ''Ours'', ''instagram'', ''2027-01-06 14:00+00'') returning state' $$;

set local role service_role;
select tests.ok('a draft can''t be scheduled', tests.try(tests.put()) ~ 'approves it first');
reset role; update public.marketing_assets set status = 'approved' where id = tests.a();
set local role service_role;
select tests.ok('something approved can', tests.try(tests.put()) = 'sending');
select tests.ok('not twice for the same channel and time', tests.try(tests.put()) ~ 'ERROR.*once');
reset role; set local role authenticated;

select tests.be('1');
select tests.ok('not even an admin writes here directly', tests.try(tests.put()) ~ 'ERROR.*denied' and tests.try('delete from public.marketing_posts returning id') ~ 'ERROR.*denied' and tests.try('update public.marketing_posts set state = ''published'' returning id') ~ 'ERROR.*denied');
select tests.ok('while it waits: no draft, no other words, no removing', tests.try('update public.marketing_assets set status = ''draft'' where id = tests.a() returning id') ~ 'posting schedule'
  and tests.try('update public.marketing_assets set caption = ''x'' where id = tests.a() returning id') ~ 'posting schedule'
  and tests.try('delete from public.marketing_assets where id = tests.a() returning id') ~ 'posting schedule');
select tests.ok('its reason and uses can change', tests.try('update public.marketing_assets set reason = ''Launch'', uses = ''{poll,story}'' where id = tests.a() returning status') = 'approved');
select tests.ok('only uses we know', tests.try('update public.marketing_assets set uses = ''{billboard}'' where id = tests.a() returning id') ~ 'ERROR');
select tests.be('2');
select tests.ok('a new name by who added it would make it a draft: not while it waits', tests.try('update public.marketing_assets set name = ''x'' where id = tests.a() returning id') ~ 'posting schedule');
select tests.ok('the community sees the schedule', (select count(*) from public.marketing_posts where asset_id = tests.a()) = 1);
select tests.be('3');
select tests.ok('an account alone doesn''t', (select count(*) from public.marketing_posts) = 0);
reset role; set local role anon;
select tests.ok('nor a visitor', tests.try('select count(*) from public.marketing_posts') ~ 'ERROR');
reset role; select tests.be('');
update public.marketing_posts set state = 'cancelled' where asset_id = tests.a();
set local role authenticated; select tests.be('1');
select tests.ok('off the schedule, it can go', tests.try('delete from public.marketing_assets where id = tests.a() returning id') !~ 'ERROR|null');
reset role;
select case when pass then 'ok   ' else 'FAIL ' end || label || case when pass then '' else ' → ' || coalesce(got, '') end from tests.r order by n;
select count(*) filter (where not pass) || ' failed of ' || count(*) from tests.r;
rollback;
