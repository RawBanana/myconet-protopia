-- The posting plan (instance/migrations/20270519900000_protopia_posting_plan.sql): the team plans, the maker adds their own, an
-- admin says yes to what they saw, and any change takes the yes away. Needs the community's migrations. Made-up people only.
\set ON_ERROR_STOP 1
begin;
create schema tests; create table tests.r (n serial, label text, pass boolean, got text); grant usage on schema tests to public; grant all on tests.r to public; grant usage on sequence tests.r_n_seq to public;
create function tests.ok(label text, pass boolean, got text default null) returns void language sql as $$ insert into tests.r (label, pass, got) values (label, coalesce(pass, false), left(got, 300)) $$;
create function tests.try(q text) returns text language plpgsql volatile as $$ declare r text; begin execute q into r; return coalesce(r, 'null'); exception when others then return 'ERROR ' || sqlerrm; end $$;
create function tests.be(u text) returns void language sql as $$ select set_config('request.jwt.claims', case when u = '' then '' else json_build_object('sub', '00000000-0000-0000-0000-00000000000' || u, 'role', 'authenticated')::text end, true), set_config('request.jwt.claim.sub', case when u = '' then '' else '00000000-0000-0000-0000-00000000000' || u end, true) $$;
insert into auth.users (id, email, raw_user_meta_data) select ('00000000-0000-0000-0000-00000000000' || x)::uuid, x || '@example.test', json_build_object('first_name', n)::jsonb
  from (values ('1', 'Ada'), ('2', 'Bo'), ('3', 'Eli'), ('4', 'Cy'), ('5', 'Di')) v(x, n);
update public.user_profiles set role = 'admin', approved = true where id::text ~ '-0{11}1$';
update public.user_profiles set role = 'member', approved = true where id::text ~ '-0{11}[25]$';
update public.user_profiles set role = 'joining' where id::text ~ '-0{11}3$';
update public.user_profiles set role = 'circle_lead', approved = true where id::text ~ '-0{11}4$';
select tests.be('');
insert into public.marketing_folders (id, name) values ('00000000-0000-0000-0001-000000000001', 'Tests');
insert into public.marketing_assets (id, folder_id, name, path, created_by, caption)
  select ('00000000-0000-0000-0002-00000000000' || o)::uuid, '00000000-0000-0000-0001-000000000001', 'File ' || o, '00000000-0000-0000-0000-00000000000' || o || '/00000000-0000-0000-0000-00000000000' || o || '.png', ('00000000-0000-0000-0000-00000000000' || o)::uuid, 'Words' from unnest(array['1', '2', '5']) o;
create function tests.a(n text) returns text language sql immutable as $$ select '00000000-0000-0000-0002-00000000000' || n $$;
create function tests.d(n int) returns date language sql stable security definer as $$ select private.community_today() + n $$;
create function tests.put(d int, s text, p text) returns text language sql volatile as $$ select tests.try(format('select public.marketing_plan_set(%L, %L, %L)', tests.d(d), s, p)) $$;
create function tests.yes(d int, s text, a text, words text default 'Words') returns text language sql volatile as $$ select tests.try(format('select public.marketing_plan_yes(%L)', json_build_array(json_build_object('day', tests.d(d), 'slot', s, 'asset_id', tests.a(a), 'caption', words)))) $$;
create function tests.state(d int, s text) returns text language sql volatile security definer as $$ select state from public.marketing_plan where day = tests.d(d) and slot = s $$;
grant execute on all functions in schema tests to public;
set local role authenticated;

select tests.be('2');
select tests.ok('nobody writes the plan directly', tests.try('insert into public.marketing_plan (day, slot) values (current_date + 1, ''auto'') returning id') ~ 'ERROR.*denied');
select tests.ok('someone here puts their own in', tests.put(1, 'people', format('{"asset_id":"%s","people_ok":true}', tests.a('2'))) !~ 'ERROR');
select tests.ok('not someone else''s file', tests.put(2, 'people', format('{"asset_id":"%s"}', tests.a('1'))) ~ 'of your own');
select tests.ok('not into our own post', tests.put(1, 'auto', format('{"asset_id":"%s"}', tests.a('2'))) ~ 'Someone else makes');
select tests.ok('nor its hour', tests.put(1, 'people', '{"at":"10:00"}') ~ 'team plans the rest');
select tests.ok('nor the yes', tests.yes(1, 'people', '2') ~ 'An admin');
select tests.ok('nor the hours of every day', tests.try('update public.marketing_slots set at = ''09:00'' where id = ''auto'' returning id') = 'null');
select tests.ok('nor what came of it', tests.try('select public.marketing_results()') ~ 'ERROR');
select tests.be('5');
select tests.ok('who comes second chooses another day', tests.put(1, 'people', format('{"asset_id":"%s"}', tests.a('5'))) ~ 'Someone was first');
select tests.be('3');
select tests.ok('an account alone sees and adds nothing', (select count(*) from public.marketing_plan) = 0 and tests.put(3, 'people', '{}') ~ 'for the community');

select tests.be('4');
select tests.ok('the team plans', tests.put(1, 'auto', format('{"asset_id":"%s","topic":"Launch","topic_kind":"own"}', tests.a('1'))) !~ 'ERROR');
select tests.ok('a lead doesn''t say yes', tests.yes(1, 'auto', '1') ~ 'An admin');
select tests.ok('the day before today is over', tests.put(-1, 'auto', '{}') ~ 'over');
select tests.ok('the team reads what came of it', tests.try('select public.marketing_results()') = '[]', tests.try('select public.marketing_results()'));
select tests.ok('the team sets the hours', tests.try('update public.marketing_slots set maker_id = ''00000000-0000-0000-0000-000000000005'' where id = ''film'' returning id') = 'film');
select tests.be('2');
select tests.ok('a post with a maker is theirs', tests.put(1, 'film', format('{"asset_id":"%s"}', tests.a('2'))) ~ 'Someone else makes');
select tests.be('5');
select tests.ok('the maker adds to it', tests.put(1, 'film', format('{"asset_id":"%s"}', tests.a('5'))) !~ 'ERROR');

select tests.be('1');
select tests.ok('no yes to other words than were seen', tests.yes(1, 'auto', '1', 'Old words') ~ 'changed the words' and tests.state(1, 'auto') = 'open');
select tests.ok('no yes to another file than was seen', tests.yes(1, 'auto', '2') ~ 'changed a post');
select tests.ok('no yes before the people in it said so', tests.yes(1, 'film', '5') ~ 'recognised' and tests.state(1, 'film') = 'open');
select tests.ok('yes to one that was planned', tests.yes(1, 'auto', '1') !~ 'ERROR' and tests.state(1, 'auto') = 'yes');
select tests.ok('yes to a suggestion makes it the plan', tests.yes(4, 'auto', '1') !~ 'ERROR' and tests.state(4, 'auto') = 'yes');
select tests.ok('yes to a photo of someone here', tests.yes(1, 'people', '2') !~ 'ERROR' and tests.state(1, 'people') = 'yes');
select tests.ok('its file is approved with it', (select status from public.marketing_assets where id::text = tests.a('2')) = 'approved');
select tests.be('2');
select tests.ok('after the yes the maker leaves it', tests.put(1, 'people', '{"note":"x"}') ~ 'settled');
select tests.ok('new words by who made it', tests.try(format('update public.marketing_assets set caption = ''Other'' where id = %L returning status', tests.a('2'))) = 'draft');
select tests.ok('take the yes away', tests.state(1, 'people') = 'open');
select tests.be('1');
select tests.ok('another hour takes the yes away', tests.put(1, 'auto', '{"at":"09:30"}') !~ 'ERROR' and tests.state(1, 'auto') = 'open');
select tests.ok('no post that day', tests.put(1, 'auto', '{"skipped":true}') !~ 'ERROR' and tests.state(1, 'auto') = 'skipped');
select tests.ok('another file asks the people again', tests.put(1, 'film', '{"people_ok":true}') !~ 'ERROR' and tests.put(1, 'film', format('{"asset_id":"%s"}', tests.a('1'))) !~ 'ERROR' and not (select people_ok from public.marketing_plan where day = tests.d(1) and slot = 'film'));

reset role;
insert into public.marketing_posts (asset_id, plan_id, channel_id, channel_name, platform, post_at, state) select asset_id, id, 'c', 'Ours', 'instagram', now() + interval '4 days', 'scheduled' from public.marketing_plan where day = tests.d(4);
set local role authenticated;
select tests.ok('in the schedule it stays as it is', tests.put(4, 'auto', '{"at":"09:30"}') ~ 'posting schedule' and tests.state(4, 'auto') = 'yes');
reset role; select tests.be('');
update public.marketing_posts set state = 'cancelled';
set local role authenticated; select tests.be('1');
select tests.ok('removing the file takes its yes', tests.try(format('delete from public.marketing_assets where id = %L returning id', tests.a('1'))) !~ 'ERROR|null' and tests.state(4, 'auto') = 'open');
reset role; set local role anon;
select tests.ok('a visitor sees none of it', tests.try('select count(*) from public.marketing_plan') ~ 'ERROR' and tests.try('select public.marketing_plan_yes(''[]'')') ~ 'ERROR');
reset role;
select case when pass then 'ok   ' else 'FAIL ' end || label || case when pass then '' else ' → ' || coalesce(got, '') end from tests.r order by n;
select count(*) filter (where not pass) || ' failed of ' || count(*) from tests.r;
rollback;
