-- Natural building crew (25 Dec 2026): Tuesdays and Fridays 9:30-12:30, people chosen by name by its leaders.
-- auto_fill false and per_day 0: the fill never puts anyone in it, and an empty cell shows "+" (not red "Open").
-- The unused "Building crew" row (added 23 Dec, size 0, never filled) becomes it, so there's one building crew.
-- Safe to run again.
begin;
update public.schedule_duties d
   set name = 'Natural building crew', times = '9h30–12h30', days = '{2,5}', per_day = 0, auto_fill = false,
       hours = 3, note = 'Leaders choose the people by name'
 where d.name = 'Building crew'
   and not exists (select 1 from public.schedule_slots s where s.duty_id = d.id)
   and not exists (select 1 from public.schedule_duties x where x.name = 'Natural building crew');
insert into public.schedule_duties (name, section, times, days, per_day, auto_fill, hours, note, sort, active)
select 'Natural building crew', 'crew', '9h30–12h30', '{2,5}', 0, false, 3, 'Leaders choose the people by name', 48, true
 where not exists (select 1 from public.schedule_duties where name = 'Natural building crew');
select name, section, times, days, per_day, auto_fill, hours, active from public.schedule_duties where name ilike '%building%';
commit;
