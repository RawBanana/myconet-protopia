-- Protopia: staff and nicknames (Roux, 21 Dec 2026).
--
--   - Nicknames: a profile's first name is the name everyone sees, so a nickname goes there. The real name, for stays,
--     agreements and the team, goes in public.profile_real_names: only the person and the team (admins and the
--     hospitality lead) can read or change it. Edit profile has both.
--   - Staff live or work here without a stay: they are marked on site (public.presence) with stay type 'staff'
--     (schedule_people), so they show under "On site now", are never asked about a booking, and the rota keeps them
--     only on the duties set for them.
--   - The people added and marked on 21 Dec were applied by hand on the live database and are kept out of this public
--     repository, because they name real people.
-- Safe to run again.

create table if not exists public.profile_real_names (
  profile_id uuid primary key references public.user_profiles(id) on delete cascade,
  first_name text check (length(trim(first_name)) between 1 and 80),
  last_name  text check (length(trim(last_name)) <= 80),
  updated_at timestamptz not null default now()
);
alter table public.profile_real_names enable row level security;
drop policy if exists profile_real_names_read on public.profile_real_names;
create policy profile_real_names_read on public.profile_real_names for select to authenticated
  using (profile_id = (select auth.uid()) or coalesce((select private.stays_host()), false));
drop policy if exists profile_real_names_write on public.profile_real_names;
create policy profile_real_names_write on public.profile_real_names for all to authenticated
  using (profile_id = (select auth.uid()) or coalesce((select private.stays_host()), false))
  with check (profile_id = (select auth.uid()) or coalesce((select private.stays_host()), false));
grant select, insert, update, delete on public.profile_real_names to authenticated;
