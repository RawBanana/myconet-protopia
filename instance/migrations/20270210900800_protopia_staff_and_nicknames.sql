-- Protopia: staff and nicknames (Roux, 21 Dec 2026).
--
--   - Nicknames: a profile's first name is the name everyone sees, so a nickname goes there ("Papa Pitta"). The real
--     name, for stays, agreements and the team, goes in public.profile_real_names: only the person and the team
--     (admins and the hospitality lead) can read or change it. Edit profile has both.
--   - Staff live or work here without a stay: they are marked on site (public.presence) with stay type 'staff'
--     (schedule_people), so they show under "On site now", are never asked about a booking, and the rota keeps them
--     only on the duties set for them (Xenia's breakfast and lunch). Marcos (gardener, account made 15 Dec) joins Xenia.
--   - Jeremy Akers, known as Papa Pitta, arrived 21 Dec: account (placeholder email), on site from today, volunteer.
-- Run after 20270210900000–0700. Safe to run again.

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

-- Papa Pitta (Jeremy Akers)
do $$
declare v_id uuid;
begin
  select u.id into v_id from public.user_profiles u
   where lower(trim(u.first_name)) in ('papa pitta', 'jeremy') or u.username in ('papapitta', 'jeremy')
   order by u.created_at limit 1;
  if v_id is null then
    v_id := gen_random_uuid();
    insert into auth.users (id, instance_id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
    values (v_id, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
            'papapitta.portal@protopia.community', '{"provider":"email","providers":["email"]}',
            '{"first_name":"Papa Pitta"}', now(), now());
  end if;
  update public.user_profiles set first_name = 'Papa Pitta', last_name = null where id = v_id;
  insert into public.profile_real_names (profile_id, first_name, last_name) values (v_id, 'Jeremy', 'Akers')
  on conflict (profile_id) do update set first_name = excluded.first_name, last_name = excluded.last_name, updated_at = now();
  insert into public.presence (profile_id, presence, starts_on, ends_on, note, set_at)
  values (v_id, 'on_site', date '2026-12-21', null, 'Arrived 21 Dec 2026 (Roux)', now())
  on conflict (profile_id) do nothing;
  insert into public.schedule_people (profile_id, stay_type, note)
  values (v_id, 'volunteer', 'Volunteer, arrived 21 Dec (Roux)')
  on conflict (profile_id) do update set stay_type = 'volunteer', note = excluded.note, updated_at = now();
end $$;

-- Staff: Xenia and Marcos, on site, stay type staff
insert into public.schedule_people (profile_id, stay_type, note)
select u.id, 'staff', case when lower(u.first_name) like 'marc%' then 'Staff: gardener (Roux, 21 Dec)'
                           else 'Staff: cooks breakfast and lunch on weekdays (Roux, 21 Dec)' end
  from public.user_profiles u
 where u.username = 'xenia' or u.id = 'c9e10370-e712-46ca-8f90-bbc50ed29bf9'
on conflict (profile_id) do update set stay_type = 'staff', note = excluded.note, updated_at = now();

insert into public.presence (profile_id, presence, starts_on, ends_on, note, set_at)
select u.id, 'on_site', date '2026-12-21', null, 'Staff (Roux, 21 Dec 2026)', now()
  from public.user_profiles u
 where u.username = 'xenia' or u.id = 'c9e10370-e712-46ca-8f90-bbc50ed29bf9'
on conflict (profile_id) do update set presence = 'on_site', ends_on = null, note = excluded.note, set_at = now()
  where public.presence.presence <> 'on_site';

-- GoTrue reads these as text and fails on null (as in 0600)
do $$
declare c record;
begin
  for c in select column_name from information_schema.columns
            where table_schema = 'auth' and table_name = 'users' and data_type in ('character varying', 'text')
              and column_name in ('confirmation_token', 'recovery_token', 'email_change_token_new', 'email_change',
                                  'email_change_token_current', 'phone_change', 'phone_change_token', 'reauthentication_token')
  loop
    execute format('update auth.users set %I = '''' where %I is null and email like ''%%.portal@protopia.community''',
                   c.column_name, c.column_name);
  end loop;
end $$;

-- The rest of this week and the weeks ahead with Papa Pitta in (from tomorrow: nobody is on the rota on arrival day)
select private.schedule_fill(date '2026-12-21', greatest(date '2026-12-22', private.community_today()));
select private.schedule_sweep();
