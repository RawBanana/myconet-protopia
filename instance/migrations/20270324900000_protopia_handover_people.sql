-- Who can be picked on /handover: the people handover_give accepts (part of the community now, and not gone). For the
-- team, and for someone who is leaving themselves. Until this runs, the page offers everyone, as before.
create or replace function public.handover_people()
 returns table (id uuid, name text) language plpgsql stable security definer set search_path to ''
as $$
declare me uuid := (select auth.uid());
begin
  if me is null or not (coalesce((select private.year_team()), false)
      or exists (select 1 from private.people_leaving() l where l.profile_id = me)) then
    return;
  end if;
  return query
    select u.id, coalesce(nullif(btrim(concat_ws(' ', nullif(btrim(u.first_name), ''), nullif(btrim(u.last_name), ''))), ''), u.username)
      from public.user_profiles u
     where private.accepted_person(u.id)
       and not exists (select 1 from private.people_leaving() l where l.profile_id = u.id and l.gone)
       and not exists (select 1 from public.presence t where t.profile_id = u.id and t.presence = 'test')
     order by 2;
end $$;
revoke all on function public.handover_people() from public, anon;
grant execute on function public.handover_people() to authenticated;

notify pgrst, 'reload schema';
