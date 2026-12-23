-- Who may give, take back, share and read badges (instance/migrations/20270219900000_protopia_badges.sql).
-- Needs Protopia's migrations too, so it runs on a local Supabase with both folders applied, in one transaction that is
-- rolled back:  psql "$LOCAL_DB" -v ON_ERROR_STOP=1 -f supabase/tests/badges-boundary.sql
begin;
create temp table t (who text primary key, id uuid default gen_random_uuid());
grant select on t to anon, authenticated;
insert into t (who) values ('boss'), ('lead'), ('maya'), ('tom'), ('away');
insert into auth.users (id, email) select id, who || '@badge.test' from t;
insert into public.user_profiles (id, username, first_name) select id, 'badge_' || who, who from t
  on conflict (id) do update set username = excluded.username, first_name = excluded.first_name;
update public.user_profiles set role = 'circle_lead' where id = (select id from t where who = 'lead');
update public.user_profiles set role = 'admin' where id = (select id from t where who = 'boss');
update public.user_profiles set role = 'member' where id in (select id from t where who in ('maya', 'tom'));

create function pg_temp.be(p_who text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', case when p_who is null then '' else json_build_object('sub', (select id from t where who = p_who), 'role', 'authenticated')::text end, true);
  execute 'set local role ' || case when p_who is null then 'anon' else 'authenticated' end;
end $$;
create function pg_temp.fails(p_sql text, p_what text) returns void language plpgsql as $$
begin
  begin execute p_sql; exception when others then return; end;
  raise exception 'NOT REFUSED: %', p_what;
end $$;
create function pg_temp.is(p_got anyelement, p_want anyelement, p_what text) returns void language plpgsql as $$
begin if p_got is distinct from p_want then raise exception 'WRONG: % (got %, want %)', p_what, p_got, p_want; end if; end $$;

select pg_temp.be('maya');
select pg_temp.fails($$select public.give_badge((select id from t where who = 'maya'), 'building_crew')$$, 'a member gives themselves a badge');
select pg_temp.fails($$insert into public.badge_awards (badge_key, user_id) values ('building_crew', auth.uid())$$, 'a member writes an award directly');
select pg_temp.fails($$insert into public.badges (key, title, description) values ('mine', 'Mine', 'Mine')$$, 'a member adds a badge');
reset role;

select pg_temp.be('lead');
select pg_temp.fails($$select public.give_badge((select id from t where who = 'maya'), 'building_crew')$$, 'a circle lead gives a badge');
select pg_temp.fails($$insert into public.badges (key, title, description) values ('mine', 'Mine', 'Mine')$$, 'a circle lead adds a badge');
reset role;

select pg_temp.be('boss');
select public.give_badge((select id from t where who = 'maya'), 'builder_of_the_year', '2026', 'The mud walls') as given;
select pg_temp.fails($$select public.give_badge((select id from t where who = 'maya'), 'builder_of_the_year', '2026')$$, 'the same badge twice');
select public.give_badge((select id from t where who = 'maya'), 'builder_of_the_year', '2027') as next_year;
select pg_temp.fails($$select public.give_badge((select id from t where who = 'maya'), 'been_here')$$, 'giving a badge that is earned');
insert into public.badges (key, title, description) values ('kitchen_hero', 'Kitchen hero', 'Cooked for the whole house.');
select pg_temp.fails($$insert into public.badges (key, title, description, how) values ('auto', 'Auto', 'Auto', 'earned')$$, 'a new badge that is earned by itself');
select pg_temp.fails($$select public.share_badge((select id from public.badge_awards where edition = '2026' and user_id = (select id from t where who = 'maya')), 'Maya')$$, 'an admin shares someone else''s badge');
reset role;
create temp table a as select id, link from public.badge_awards where edition = '2026' and user_id = (select id from t where who = 'maya');
grant select on a to anon, authenticated;

select pg_temp.be(null);
select pg_temp.is((select count(*)::int from public.shared_badge((select link from a))), 0, 'a badge nobody shared has no page');
select pg_temp.fails('select * from public.badge_awards', 'a visitor reads the awards');
select pg_temp.fails('select * from public.shared_badges_of((select id from t where who = ''maya''))', 'a visitor lists a person''s badges');
reset role;

select pg_temp.be('tom');
select pg_temp.is((select count(*)::int from public.badge_awards where user_id = (select id from t where who = 'maya')), 0, 'another member reads her badges');
select pg_temp.is((select count(*)::int from public.shared_badges_of((select id from t where who = 'maya'))), 0, 'unshared badges on her profile');
select pg_temp.fails('select public.share_badge((select id from a), ''Tom'')', 'another member shares her badge');
select pg_temp.fails('select public.stop_sharing_badge((select id from a))', 'another member stops her sharing');
select pg_temp.fails('select public.take_back_badge((select id from a))', 'another member takes it back');
reset role;

select pg_temp.be('maya');
select pg_temp.is((select count(*)::int from public.badge_awards where edition <> ''), 2, 'she reads her own two');
select pg_temp.fails('select public.share_badge((select id from a), ''  '')', 'sharing without a name');
select public.share_badge((select id from a), '  Maya   R ', false) is not null as shared;
reset role;
select pg_temp.be(null);
select pg_temp.is((select name from public.shared_badge((select link from a))), 'Maya R', 'the page shows the name she chose');
select pg_temp.is((select reason from public.shared_badge((select link from a))), null::text, 'not what it was for, unless she says so');
reset role;
select pg_temp.be('maya');
select public.share_badge((select id from a), 'Maya', true) is not null as again;
reset role;
select pg_temp.be(null);
select pg_temp.is((select reason from public.shared_badge((select link from a))), 'The mud walls', 'now with what it was for');
reset role;
select pg_temp.be('maya');
select public.stop_sharing_badge((select id from a));
reset role;
select pg_temp.be(null);
select pg_temp.is((select count(*)::int from public.shared_badge((select link from a))), 0, 'the page closes when she stops');
reset role;
select pg_temp.be('maya');
select public.share_badge((select id from a), 'Maya') is not null as once_more;
reset role;
select pg_temp.be('boss');
select public.take_back_badge((select id from a));
reset role;
select pg_temp.be(null);
select pg_temp.is((select count(*)::int from public.shared_badge((select link from a))), 0, 'the page closes when it is taken back');
reset role;
select pg_temp.be('maya');
select pg_temp.fails('select public.share_badge((select id from a), ''Maya'')', 'sharing a badge that was taken back');
reset role;

-- Earned by itself
insert into public.user_achievements (user_id, achievement_key) values ((select id from t where who = 'tom'), 'community_member') on conflict do nothing;
insert into public.stays (ref, booker_id, check_in, check_out, stage, arrived_at) values
  ('TEST-90001', (select id from t where who = 'tom'), current_date - 40, current_date + 5, 'on_site', now()),
  ('TEST-90002', (select id from t where who = 'maya'), current_date - 3, current_date + 60, 'on_site', now()),
  ('TEST-90003', (select id from t where who = 'away'), current_date - 3, current_date + 60, 'on_site', null);
select private.earn_stay_badges();
select private.earn_stay_badges();
create function pg_temp.has(p_who text) returns text language sql as
  $$ select coalesce(string_agg(badge_key, ',' order by badge_key), '') from public.badge_awards where user_id = (select id from t where who = p_who) and awarded_by is null $$;
select pg_temp.is(pg_temp.has('tom'), 'been_here,community_member,one_month', 'Tom: member, arrived, a month');
select pg_temp.is(pg_temp.has('maya'), 'been_here', 'Maya: arrived, not a month yet');
select pg_temp.is(pg_temp.has('away'), '', 'nothing before the team confirms the arrival');
update public.badge_awards set taken_back_at = now() where user_id = (select id from t where who = 'maya') and badge_key = 'been_here';
select private.earn_stay_badges();
select pg_temp.is((select count(*)::int from public.badge_awards where user_id = (select id from t where who = 'maya') and badge_key = 'been_here' and taken_back_at is null), 0, 'one taken back does not come back');
select 'badges boundary: all good' as result;
rollback;
