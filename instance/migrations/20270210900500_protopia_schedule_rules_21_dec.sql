-- Protopia: Roux's rules after looking at the week, 21 Dec 2026 evening (after 20270210900000–0400; run 0000 and 0200
-- again first: they now count one person with two accounts as one, count every meal and crew slot towards someone's
-- weekly most, and add schedule_duties.cover).
--
--   - Alban runs the place: on none of the to-dos (off the rota, and his regular role, Sweeping overlord, is taken off
--     him: the role has nobody until the team names someone)
--   - When Xenia isn't here, breakfast needs 2 people, not 1 (Breakfast: cover 2 for each regular who is off)
--   - Jimena does a lot of the infrastructure work: at most 2 meal or crew slots a week, breakfast now counted too
--   - Nobody twice on the same day (Ava was on lunch and dinner on Tuesday: two portal accounts for one person)
-- Safe to run again.

update public.schedule_duties set cover = 2 where name = 'Breakfast';

insert into public.schedule_people (profile_id, in_rota, note)
select u.id, false, 'Runs the place: on none of the to-dos (Roux, 21 Dec)' from public.user_profiles u where u.username = 'albangeci'
on conflict (profile_id) do update set in_rota = false, note = excluded.note, updated_at = now();
delete from public.schedule_regulars g using public.user_profiles u where u.id = g.profile_id and u.username = 'albangeci';
delete from public.schedule_slots s using public.user_profiles u
 where u.id = s.profile_id and u.username = 'albangeci' and s.day >= greatest(date '2026-12-22', private.community_today())
   and s.duty_id not in (select id from public.schedule_duties where section in ('meal', 'crew'));

update public.schedule_people sp set max_per_week = 2, note = 'Core team: infrastructure, ops and sales, lighter rota (Roux, 21 Dec)'
  from public.user_profiles u where u.id = sp.profile_id and u.username = 'jimena';

-- This week: Thursday's and Friday's breakfasts (Xenia off) were set by hand with one person; let the cover fill them
delete from public.schedule_slots s using public.schedule_duties d
 where s.duty_id = d.id and d.name = 'Breakfast' and s.day in (date '2026-12-24', date '2026-12-25') and s.source = 'hand';

-- The rest of this week and the drafts ahead follow (Alban's and the over-the-limit slots go to others)
select private.schedule_fill(date '2026-12-21', greatest(date '2026-12-22', private.community_today()));

-- Cells set by hand keep their hand slots, but the stand-ins the rota put in them (for Ciara, Odette and Alban) are
-- picked again now the rules above count fairly: all taken out first, then each cell gets the same number back.
do $$
declare
  v_from date := greatest(date '2026-12-22', private.community_today());
  c record;
begin
  create temp table schedule_redo on commit drop as
  select s.day, s.duty_id, count(*)::int as n from public.schedule_slots s
   where s.week_start = date '2026-12-21' and s.day >= v_from and s.source = 'auto'
     and exists (select 1 from public.schedule_slots h where h.day = s.day and h.duty_id = s.duty_id and h.source = 'hand')
   group by 1, 2;
  delete from public.schedule_slots s using schedule_redo r
   where s.day = r.day and s.duty_id = r.duty_id and s.source = 'auto';
  for c in select r.* from schedule_redo r join public.schedule_duties d on d.id = r.duty_id order by r.day, d.sort loop
    insert into public.schedule_slots (day, week_start, duty_id, profile_id, name, source)
    select c.day, date '2026-12-21', c.duty_id, k.profile_id, k.name, 'auto'
      from private.schedule_pick(c.day, c.duty_id, date '2026-12-21', c.n) k
    on conflict do nothing;
  end loop;
  drop table schedule_redo;
end $$;

select private.schedule_sweep();
