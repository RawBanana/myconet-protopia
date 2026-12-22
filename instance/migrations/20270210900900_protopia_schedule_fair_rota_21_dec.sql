-- Protopia: Roux, 21 Dec 2026 night: the rota's rules, so the team isn't cooking all week. Run 20270210900000 and
-- 20270210900200 again first (they add the rules below to the rota's pick).
--
--   Rules now in the rota for everyone:
--   - Never two meals in one day (no lunch and dinner)
--   - Never the same duty two days running
--   - Volunteers first; the core team (type team) only gets what's left
--   - A seat nobody can take under these rules stays empty on the board, for the team to fill in person
--   Per type and per person (Team setup › People and stay types, editable):
--   - Core team (team): at most 2 meal or crew slots a week (Roux, Jimena, Marius, Alex)
--   - Lewis: at most 3 (as before); Jimena 2 (as before)
--   - Gonzo works here: lunch only when nobody else can (schedule_people.avoid_duties)
--   This week from tomorrow is made again by these rules: the cells filled by hand on 21 Dec (from the board) are
--   taken back, apart from Monday's, and the regulars (Xenia's breakfast and lunch, the roles) stay.
-- Safe to run again.

update public.schedule_type_rules set max_per_week = 2, note = 'Core team: few shifts, they run the place (Roux, 21 Dec)'
 where stay_type = 'team';

-- Alex is core team too, when he's here
insert into public.schedule_people (profile_id, stay_type, note)
select u.id, 'team', 'Core team (Roux, 21 Dec)' from public.user_profiles u
 where u.id::text like '9bbb3541%'
on conflict (profile_id) do update set stay_type = 'team', note = excluded.note, updated_at = now();

-- Gonzo: not lunch unless nobody else can
insert into public.schedule_people (profile_id, avoid_duties, note)
select u.id, '{Lunch}', 'Works here: lunch only when nobody else can (Roux, 21 Dec)' from public.user_profiles u
 where u.username = 'alonso'
on conflict (profile_id) do update set avoid_duties = excluded.avoid_duties, note = excluded.note, updated_at = now();

-- This week from tomorrow: by the rules, not by the hand-filled board
delete from public.schedule_slots s using public.schedule_duties d
 where d.id = s.duty_id and d.section in ('meal', 'crew') and s.source = 'hand'
   and s.week_start = date '2026-12-21' and s.day >= greatest(date '2026-12-22', private.community_today());

select private.schedule_fill(date '2026-12-21', greatest(date '2026-12-22', private.community_today()));
select private.schedule_sweep();
