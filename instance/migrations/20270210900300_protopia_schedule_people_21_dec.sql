-- Protopia: who is here and what kind of stay they have, as Roux said on 21 Dec 2026 (after 20270210900000, 0100, 0200).
-- Stay dates and rooms are in the beds thread's script (/mnt/project-files/beds/), not here.
--
--   Roux       core team (and a nomad), ongoing, here to the end of March
--   Jimena     core team and a volunteer, ongoing (latest May); does ops and sales, so a lighter rota: 2 a week
--   Alban      core team, the owner, always on site
--   Sebastián, Shiva, Ava   volunteers
--   Lewis      volunteer, fewer hours (content work): 3 a week
--   Odette     guest, no cleaning: guests are off the rota
--   Xenia      staff (cooks, some cleaning): only her regular duties
--   Marius     core team (will run the art program), here for the next 4–6 months
--   RJ         volunteer, leaves Saturday 26 Dec
--   Ciara      left this morning, 21 Dec
--   Lynne, Gonzo (real name Alonso), Xenia: no portal account yet
-- Safe to run again.

-- ── Rules per stay type ──────────────────────────────────────────────────────
update public.schedule_type_rules set in_rota = false, note = 'Guests have no cleaning or cooking (Roux, 21 Dec)' where stay_type = 'guest';
update public.schedule_type_rules set in_rota = false, note = 'Staff do their regular duties only (Xenia)' where stay_type = 'staff';
update public.schedule_type_rules set in_rota = false, note = 'People here for an event' where stay_type = 'event';

-- ── Stay types on the stays ──────────────────────────────────────────────────
insert into public.stay_staff (stay_id, guest_type)
select s.id, v.t
  from (values ('androux', 'team'), ('jimena', 'team'), ('sebastin', 'volunteer'), ('shiva', 'volunteer'),
               ('ava', 'volunteer'), ('ava2', 'volunteer'), ('lewis', 'volunteer'), ('odette', 'guest')) v(username, t)
  join public.user_profiles u on u.username = v.username
  join public.stay_people p on p.profile_id = u.id
  join public.stays s on s.id = p.stay_id
 where s.stage in ('confirmed', 'deposit_paid', 'fully_paid', 'arriving', 'on_site') and s.check_out > date '2026-12-21'
on conflict (stay_id) do update set guest_type = excluded.guest_type, updated_at = now();

-- Ongoing: no fixed end (check_out is the latest they'd leave; the beds thread sets the dates)
update public.stays s set ongoing = true
  from public.stay_people p join public.user_profiles u on u.id = p.profile_id
 where p.stay_id = s.id and u.username in ('androux', 'jimena')
   and s.stage in ('confirmed', 'deposit_paid', 'fully_paid', 'arriving', 'on_site') and s.check_out > date '2026-12-21';

-- ── People with no stay, and each person's own word ──────────────────────────
insert into public.schedule_people (profile_id, stay_type, max_per_week, note)
select u.id, v.t, v.max, v.note
  from (values ('albangeci', 'team', null::smallint, 'Owner, core team, always on site'),
               ('mariuspeters', 'team', null, 'Core team, will run the art program; here 4–6 months (Roux, 21 Dec)'),
               ('rj', 'volunteer', null, 'Leaves Sat 26 Dec'),
               ('jimena', null, 2, 'Core team: ops and sales, lighter rota'),
               ('lewis', null, 3, 'Fewer volunteer hours: content work')) v(username, t, max, note)
  join public.user_profiles u on u.username = v.username
on conflict (profile_id) do update
  set stay_type = coalesce(excluded.stay_type, public.schedule_people.stay_type),
      max_per_week = coalesce(excluded.max_per_week, public.schedule_people.max_per_week),
      note = excluded.note, updated_at = now();

-- ── Who is here ──────────────────────────────────────────────────────────────
-- Ciara left this morning
insert into public.presence_log (profile_id, presence, note)
select p.profile_id, null, 'Left 21 Dec 2026 (Roux)' from public.presence p join public.user_profiles u on u.id = p.profile_id
 where u.username = 'ciara' and p.presence = 'on_site';
delete from public.presence p using public.user_profiles u where u.id = p.profile_id and u.username = 'ciara';

-- RJ: here until Saturday 26 Dec (his last night is the 25th)
update public.presence p set ends_on = date '2026-12-26', note = 'Here until Sat 26 Dec 2026 (Roux, 21 Dec)'
  from public.user_profiles u where u.id = p.profile_id and u.username = 'rj';
update public.presence p set note = 'Here 4–6 months from Dec 2026 (Roux, 21 Dec); no stay in the portal yet'
  from public.user_profiles u where u.id = p.profile_id and u.username = 'mariuspeters';

-- ── This week again ──────────────────────────────────────────────────────────
-- From tomorrow: Ciara's and RJ's places, Odette's crew (guests are off the rota) and Jimena's and Lewis's slots over
-- their weekly most go to others; the drafts ahead follow

select private.schedule_fill(date '2026-12-21', greatest(date '2026-12-22', private.community_today()));
select private.schedule_sweep();
