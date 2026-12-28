-- A stay's row is read by the team and by the person who booked it. People travelling with them read what they need
-- of it through stays_with_me(): dates, place and where it stands. Safe to run again. No data changes.
-- Way back: create the policy "stays: own, or the team" again with private.my_stay(id), as in 20270104000000_stays.sql.
begin;

create or replace function private.my_booking(p_stay uuid)
 returns boolean language sql stable security definer set search_path to ''
as $$
  select (select auth.uid()) is not null and exists (
    select 1 from public.stays s where s.id = p_stay and s.booker_id = (select auth.uid())
    union all
    select 1 from public.stay_people p where p.stay_id = p_stay and p.is_booker and p.profile_id = (select auth.uid())
  )
$$;
revoke all on function private.my_booking(uuid) from public, anon;
grant execute on function private.my_booking(uuid) to authenticated, service_role;

create or replace function public.stays_with_me()
 returns table (id uuid, stage text, check_in date, check_out date, item_id uuid, hold_until timestamptz, booker_id uuid, booked_before boolean, currency text)
 language sql stable security definer set search_path to ''
as $$
  select s.id, s.stage, s.check_in, s.check_out, s.item_id, s.hold_until, s.booker_id, s.booked_before, s.currency
    from public.stays s
   where exists (select 1 from public.stay_people p where p.stay_id = s.id and p.profile_id = (select auth.uid()))
$$;
revoke all on function public.stays_with_me() from public, anon;
grant execute on function public.stays_with_me() to authenticated, service_role;

drop policy if exists "stays: own, or the team" on public.stays;
create policy "stays: own, or the team" on public.stays for select to authenticated
  using ((select private.stays_host()) or (select private.my_booking(id)));

commit;
