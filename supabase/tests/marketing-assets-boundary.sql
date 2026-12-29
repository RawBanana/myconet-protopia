-- Marketing assets (instance/migrations/20270415900000_protopia_marketing_assets.sql): who sees, adds, approves and removes
-- them, and when a public link is possible. Needs the community's migrations too, so it isn't part of run.sh's core set.
-- Made-up people and files only.
\set ON_ERROR_STOP 1
begin;
create schema tests; create table tests.r (n serial, label text, pass boolean, got text); grant usage on schema tests to public; grant all on tests.r to public; grant usage on sequence tests.r_n_seq to public;
create function tests.ok(label text, pass boolean, got text default null) returns void language sql as $$ insert into tests.r (label, pass, got) values (label, coalesce(pass, false), left(got, 300)) $$;
create function tests.try(q text) returns text language plpgsql volatile as $$ declare r text; begin execute q into r; return coalesce(r, 'null'); exception when others then return 'ERROR ' || sqlerrm; end $$;
create function tests.be(u text) returns void language sql as $$ select set_config('request.jwt.claims', case when u = '' then '' else json_build_object('sub', '00000000-0000-0000-0000-00000000000' || u, 'role', 'authenticated')::text end, true), set_config('request.jwt.claim.sub', case when u = '' then '' else '00000000-0000-0000-0000-00000000000' || u end, true) $$;
insert into auth.users (id, email, raw_user_meta_data) select ('00000000-0000-0000-0000-00000000000' || x)::uuid, x || '@example.test', json_build_object('first_name', n)::jsonb
  from (values ('a', 'Ada'), ('b', 'Bo'), ('c', 'Cy'), ('d', 'Di'), ('e', 'Eli')) v(x, n);
update public.user_profiles set role = 'admin', approved = true where id::text ~ '0a$';
update public.user_profiles set role = 'member', approved = true where id::text ~ '0[bd]$';
update public.user_profiles set role = 'circle_lead', approved = true where id::text ~ '0c$';
-- Eli has an account and nothing else
update public.user_profiles set role = 'joining' where id::text ~ '0e$';
set local role authenticated;

select tests.be('b');
select tests.ok('a member makes a folder', tests.try($q$insert into public.marketing_folders (name) values ('Posters') returning id$q$) !~ 'ERROR');
select id as f from public.marketing_folders where name = 'Posters' \gset
select tests.ok('a folder inside it', tests.try(format($q$insert into public.marketing_folders (name, parent_id) values ('Set A', %L) returning id$q$, :'f')) !~ 'ERROR');
select id as g from public.marketing_folders where name = 'Set A' \gset
select tests.ok('no third level', tests.try(format($q$insert into public.marketing_folders (name, parent_id) values ('Deeper', %L) returning id$q$, :'g')) ~ 'ERROR');
select tests.ok('the same name twice', tests.try($q$insert into public.marketing_folders (name) values ('posters') returning id$q$) ~ 'ERROR');
select tests.ok('a member adds, as a draft without a link', tests.try(format($q$insert into public.marketing_assets (folder_id, name, path, status, public_link) values (%L, 'Gold', '00000000-0000-0000-0000-00000000000b/00000000-0000-0000-0000-000000000001.png', 'approved', true) returning status || public_link$q$, :'g')) = 'draftfalse');
select id as x from public.marketing_assets \gset
select tests.ok('not someone else''s file', tests.try(format($q$insert into public.marketing_assets (folder_id, name, path) values (%L, 'Mine?', '00000000-0000-0000-0000-00000000000d/00000000-0000-0000-0000-000000000001.png') returning id$q$, :'g')) ~ 'isn’t yours');
select tests.ok('a member can''t approve', tests.try(format($q$update public.marketing_assets set status = 'approved' where id = %L returning id$q$, :'x')) ~ 'approves it first');
select tests.ok('nor say it was posted before that', tests.try(format($q$update public.marketing_assets set status = 'posted' where id = %L returning id$q$, :'x')) ~ 'approves it first');
select tests.ok('files: own folder only', tests.try($q$insert into storage.objects (bucket_id, name, metadata) values ('marketing', '00000000-0000-0000-0000-00000000000b/x.png', '{"size": 5}') returning name$q$) !~ 'ERROR'
  and tests.try($q$insert into storage.objects (bucket_id, name) values ('marketing', '00000000-0000-0000-0000-00000000000d/x.png') returning name$q$) ~ 'ERROR');

select tests.be('d');
select tests.ok('another member sees it', (select count(*) from public.marketing_assets) = 1 and (select count(*) from storage.objects where bucket_id = 'marketing') = 1);
select tests.ok('but doesn''t change or remove it', tests.try(format($q$update public.marketing_assets set name = 'x' where id = %L returning id$q$, :'x')) ~ 'Only whoever' and tests.try(format('delete from public.marketing_assets where id = %L returning id', :'x')) = 'null');
select tests.ok('nor the folder or the file', tests.try(format('delete from public.marketing_folders where id = %L returning id', :'g')) = 'null' and tests.try($q$delete from storage.objects where bucket_id = 'marketing' returning id$q$) = 'null');

select tests.be('c');
select tests.ok('a draft gets no public link', tests.try(format($q$update public.marketing_assets set public_link = true where id = %L returning public_link$q$, :'x')) = 'false');
select tests.ok('a circle lead approves and opens the link', tests.try(format($q$update public.marketing_assets set status = 'approved', public_link = true where id = %L returning public_link$q$, :'x')) = 'true');

select tests.be('d');
select tests.ok('anyone here says it was posted', tests.try(format($q$update public.marketing_assets set status = 'posted', posted_where = 'Instagram', posted_on = '2027-01-06' where id = %L returning status || public_link$q$, :'x')) = 'postedtrue');
select tests.be('b');
select tests.ok('new words by who added it make it a draft, link closed', tests.try(format($q$update public.marketing_assets set caption = 'New words' where id = %L returning status || public_link$q$, :'x')) = 'draftfalse');
select tests.ok('the file itself can''t be swapped', tests.try(format($q$update public.marketing_assets set path = '00000000-0000-0000-0000-00000000000b/00000000-0000-0000-0000-000000000009.png' where id = %L returning path$q$, :'x')) ~ '01.png$');
select tests.ok('a full folder stays', tests.try(format('delete from public.marketing_folders where id = %L returning id', :'g')) ~ 'ERROR');

select tests.be('e');
select tests.ok('an account alone sees nothing', (select count(*) from public.marketing_assets) = 0 and (select count(*) from public.marketing_folders) = 0 and (select count(*) from storage.objects where bucket_id = 'marketing') = 0);
select tests.ok('and adds nothing', tests.try($q$insert into public.marketing_folders (name) values ('Mine') returning id$q$) ~ 'ERROR' and tests.try($q$insert into storage.objects (bucket_id, name) values ('marketing', '00000000-0000-0000-0000-00000000000e/x.png') returning id$q$) ~ 'ERROR');
reset role; set local role anon;
select tests.ok('visitors read no table', tests.try('select count(*) from public.marketing_assets') ~ 'ERROR' and tests.try('select count(*) from public.marketing_folders') ~ 'ERROR');
reset role;
insert into storage.objects (bucket_id, name, metadata) values ('marketing', 'full', '{"size": 419430400}');
set local role authenticated;
select tests.be('b');
select tests.ok('no more once it is full', tests.try($q$insert into storage.objects (bucket_id, name) values ('marketing', '00000000-0000-0000-0000-00000000000b/y.png') returning id$q$) ~ 'ERROR');
select tests.be('a');
select tests.ok('an admin removes it', tests.try(format('delete from public.marketing_assets where id = %L returning id', :'x')) !~ 'ERROR|null');
reset role;
select case when pass then 'ok   ' else 'FAIL ' end || label || case when pass then '' else ' → ' || coalesce(got, '') end from tests.r order by n;
select count(*) filter (where not pass) || ' failed of ' || count(*) from tests.r;
rollback;
