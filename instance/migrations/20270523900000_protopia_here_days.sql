-- People who are here only on some weekdays, such as staff from Monday to Friday (Roux, 1 Jan 2027), and people who are away:
-- neither counts as here, on the schedule, in the kitchen's headcount or in "On site now".
--
--   schedule_people.here_days   the weekdays someone is here (1 Monday to 7 Sunday). Empty: every day. For someone with set
--                               days a day off is also a day they aren't here
--   private.schedule_here, private.schedule_eaters   leave them out on the other days
--   public.people_on_site, public.tier_counts        leave out whoever is away today (time away on the schedule) as well
--
-- What someone may open in the portal still follows private.on_site_now(): a weekend away takes nothing from them.
-- Names and days are set on the live database, never here. Safe to run again.

begin;
set local lock_timeout = '5s';

alter table public.schedule_people add column if not exists here_days smallint[]
  check (here_days is null or (cardinality(here_days) between 1 and 7 and here_days <@ '{1,2,3,4,5,6,7}'::smallint[]));
comment on column public.schedule_people.here_days is 'Weekdays this person is here, 1 Monday to 7 Sunday; null: every day of their stay';

create or replace function private.schedule_here(p_day date)
 returns table (profile_id uuid, name text, until date, arriving boolean)
 language sql stable security definer set search_path to ''
as $$
  select o.profile_id,
         coalesce(nullif(trim(sp.board_name), ''), nullif(trim(u.first_name), ''), nullif(trim(o.first_name), ''), u.username, 'Guest') as name,
         o.until,
         not exists (select 1 from private.on_site_on(p_day - 1) y
                      where coalesce(y.profile_id, y.person_id) = coalesce(o.profile_id, o.person_id)) as arriving
    from private.on_site_on(p_day) o
    left join public.user_profiles u on u.id = o.profile_id
    left join public.schedule_people sp on sp.profile_id = o.profile_id
   where not o.is_child
     -- here only on some weekdays (schedule_people.here_days): the other days they aren't
     and (sp.here_days is null or extract(isodow from p_day)::int = any (sp.here_days))
     -- away (schedule_days_off.kind): not on site those days, whatever the stay says
     and not exists (select 1 from public.schedule_days_off a
                      where (a.kind = 'away' or sp.here_days is not null) and p_day between a.starts_on and a.ends_on
                        and (a.profile_id = o.profile_id
                             or lower(trim(a.name)) = lower(coalesce(nullif(trim(sp.board_name), ''), nullif(trim(u.first_name), ''), o.first_name))))
$$;
revoke all on function private.schedule_here(date) from public, anon, authenticated;

create or replace function private.schedule_eaters(p_day date)
 returns table (profile_id uuid, name text, is_child boolean)
 language sql stable security definer set search_path to ''
as $$
  select o.profile_id, coalesce(nullif(trim(sp.board_name), ''), nullif(trim(u.first_name), ''), nullif(trim(o.first_name), ''), u.username, 'Guest'),
         o.is_child
    from private.on_site_on(p_day) o
    left join public.user_profiles u on u.id = o.profile_id
    left join public.schedule_people sp on sp.profile_id = o.profile_id
   where (sp.here_days is null or extract(isodow from p_day)::int = any (sp.here_days))
     and not exists (select 1 from public.schedule_days_off a
                      where (a.kind = 'away' or sp.here_days is not null) and p_day between a.starts_on and a.ends_on
                        and (a.profile_id = o.profile_id
                             or lower(trim(a.name)) = lower(coalesce(nullif(trim(sp.board_name), ''), nullif(trim(u.first_name), ''), o.first_name))))
$$;
revoke all on function private.schedule_eaters(date) from public, anon, authenticated;

create or replace function public.tier_counts()
 returns table (on_site int, members int)
 language sql stable security definer set search_path to ''
as $$
  select (select count(*)::int from private.schedule_eaters(private.community_today())),
         (select count(*)::int from public.user_profiles
           where approved and role in ('joining', 'member', 'circle_lead', 'project_lead', 'advisor', 'admin')
             and not exists (select 1 from public.presence t where t.profile_id = user_profiles.id and t.presence = 'test'))
   where private.tiers_on()
$$;
revoke all on function public.tier_counts() from public;
grant execute on function public.tier_counts() to anon, authenticated;

create or replace function public.people_on_site()
 returns table (id uuid, first_name text, last_name text, avatar_url text, username text, shown boolean, is_me boolean)
 language plpgsql stable security definer set search_path to ''
as $$
declare
  v_me uuid := (select auth.uid());
  v_team boolean;
  v_tier text;
begin
  if v_me is null or not private.tiers_on() then return; end if;
  v_team := private.tiers_team();
  v_tier := private.tier_of(v_me);
  if not v_team and v_tier not in ('on_site', 'extended') then return; end if;
  return query
    select o.profile_id,
           coalesce(nullif(trim(up.first_name), ''), o.first_name),
           coalesce(up.last_name, o.last_name),
           case when v_team or coalesce(up.show_to_members, false) or v_tier = 'on_site' or o.profile_id = v_me
                then up.avatar_url end,
           case when v_team or coalesce(up.show_to_members, false) or o.profile_id = v_me then up.username end,
           coalesce(up.show_to_members, false) and coalesce(up.approved, false),
           o.profile_id = v_me
      from private.on_site_now() o
      left join public.user_profiles up on up.id = o.profile_id
     where not o.is_child
       -- Away today, or not one of their days
       and (o.profile_id is null or exists (select 1 from private.schedule_here(private.community_today()) h where h.profile_id = o.profile_id))
     order by 2, 3;
end $$;
revoke all on function public.people_on_site() from public, anon;
grant execute on function public.people_on_site() to authenticated;

-- On WhatsApp and in AI apps the team can set it too
update private.hub_tables set cols = array_append(cols, 'here_days') where name = 'schedule_people' and not 'here_days' = any (cols);

notify pgrst, 'reload schema';
commit;
