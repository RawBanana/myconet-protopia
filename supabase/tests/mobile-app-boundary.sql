-- The app's phones and asking for an account to be deleted (instance/migrations/20270505900000_protopia_mobile_app.sql). Needs the
-- community's chat migration too, so it isn't part of run.sh's core set. Made-up people only.
\set ON_ERROR_STOP 1
begin;
create schema tests; create table tests.r (n serial, label text, pass boolean, got text); grant usage on schema tests to public; grant all on tests.r to public; grant usage on sequence tests.r_n_seq to public;
create function tests.ok(label text, pass boolean, got text default null) returns void language sql as $$ insert into tests.r (label, pass, got) values (label, coalesce(pass, false), left(got, 300)) $$;
create function tests.try(q text) returns text language plpgsql volatile as $$ declare n int; begin execute q; get diagnostics n = row_count; return n::text; exception when others then return 'ERROR ' || sqlerrm; end $$;
create function tests.be(u text) returns void language sql as $$ select set_config('request.jwt.claims', case when u = '' then '' else json_build_object('sub', '00000000-0000-0000-0000-0000000001a' || u, 'role', 'authenticated')::text end, true), set_config('request.jwt.claim.sub', case when u = '' then '' else '00000000-0000-0000-0000-0000000001a' || u end, true) $$;
create function tests.id(u text) returns uuid language sql as $$ select ('00000000-0000-0000-0000-0000000001a' || u)::uuid $$;
create function tests.devices(u text) returns bigint language sql security definer as $$ select count(*) from public.chat_push where user_id = tests.id(u) $$;
insert into auth.users (id, email, raw_user_meta_data) select tests.id(x), 'app' || x || '@example.test', json_build_object('first_name', n)::jsonb from (values ('a', 'Ada'), ('b', 'Bo')) v(x, n);
update public.user_profiles set role = 'admin', approved = true where id = tests.id('a');
update public.user_profiles set role = 'member', approved = true where id = tests.id('b');
set local role authenticated;

select tests.be('b');
select tests.ok('a phone is added', tests.try(format('select public.chat_push_app_on(%L)', repeat('x', 140))) = '1' and tests.devices('b') = 1);
select tests.ok('the same phone counts once', tests.try(format('select public.chat_push_app_on(%L)', repeat('x', 140))) = '1' and tests.devices('b') = 1);
select tests.ok('nonsense is refused', tests.try($q$select public.chat_push_app_on('https://example.test/')$q$) ~ 'ERROR' and tests.try('select public.chat_push_app_on(null)') ~ 'ERROR');
select tests.ok('nobody reads the devices', tests.try('select * from public.chat_push') ~ 'permission denied');
select tests.be('a');
select public.chat_push_app_on(repeat('x', 140));
select tests.ok('whoever signs in on the phone gets it', tests.devices('a') = 1 and tests.devices('b') = 0);
select tests.be('b');
select public.chat_push_off('fcm:' || repeat('x', 140));
select tests.ok('someone else can''t turn it off', tests.devices('a') = 1);
select tests.be('a');
select public.chat_push_off('fcm:' || repeat('x', 140));
select tests.ok('its owner can', tests.devices('a') = 0);
select public.chat_push_app_on(repeat('y', 100) || i) from generate_series(1, 13) i;
select tests.ok('at most ten', tests.devices('a') = 10, tests.devices('a')::text);

select tests.be('b');
select tests.ok('not asked yet', not public.account_delete_asked());
select tests.ok('asking is new once', public.account_delete_ask());
select tests.ok('the second time it isn''t', not public.account_delete_ask());
select tests.ok('asked', public.account_delete_asked());
select tests.ok('a member doesn''t see the list', (select count(*) from public.account_delete_requests) = 0);
select tests.ok('nor writes in it', tests.try($q$delete from public.account_delete_requests$q$) ~ 'ERROR' and tests.try($q$insert into public.account_delete_requests (user_id) values (gen_random_uuid())$q$) ~ 'ERROR');
select tests.be('a');
select tests.ok('someone else hasn''t asked', not public.account_delete_asked());
select tests.ok('an admin sees who asked', (select count(*) from public.account_delete_requests) = 1);
select tests.be('b');
select public.account_delete_keep();
select tests.ok('taken back', not public.account_delete_asked());
select tests.be('');
select tests.ok('signed out, nothing works', tests.try('select public.account_delete_ask()') ~ 'ERROR' and tests.try(format('select public.chat_push_app_on(%L)', repeat('z', 140))) ~ 'ERROR');
set local role anon;
select tests.ok('visitors can''t even call them', tests.try('select public.account_delete_ask()') ~ 'permission denied' and tests.try(format('select public.chat_push_app_on(%L)', repeat('z', 140))) ~ 'permission denied' and tests.try('select public.account_delete_asked()') ~ 'permission denied');
reset role;
select tests.ok('a browser still needs its keys', tests.try(format('insert into public.chat_push (endpoint, user_id) values (%L, tests.id(%L))', 'https://push.example.test/1', 'b')) ~ 'chat_push_kind');

select case when pass then 'ok   ' else 'FAIL ' end || label || coalesce(' (' || got || ')', '') from tests.r order by n;
select 'FAILED ' || count(*) from tests.r where not pass having count(*) > 0;
rollback;
