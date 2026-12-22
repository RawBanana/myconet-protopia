-- Protopia: Roux, 22 Dec 2026: Marius is core team but on the rota like a volunteer (the light rota, at most 2 a week
-- and only after the volunteers, is for Roux, Jimena and Alex). Tuesday to Sunday is filled again around him; cells
-- set by hand (Marius on Saturday's crew) stay as they are. The rota's rules hold.
-- Run after 20270210901000. Safe to run again.

insert into public.schedule_people (profile_id, stay_type, note)
select u.id, 'volunteer', 'Core team (art program), but on the rota like a volunteer (Roux, 22 Dec)'
  from public.user_profiles u where u.username = 'mariuspeters'
on conflict (profile_id) do update set stay_type = 'volunteer', max_per_week = null, note = excluded.note, updated_at = now();

select private.schedule_fill(date '2026-12-21', greatest(date '2026-12-22', private.community_today()));

-- Seats still open from tomorrow to 3 Jan: filled by the rota
do $$
declare
  v_from date := greatest(date '2026-12-22', private.community_today());
  c record;
begin
  for c in
    select x.day, d.id as duty_id, (date_trunc('week', x.day))::date as week, d.per_day - count(s.id)::int as n
      from generate_series(v_from, date '2027-01-03', interval '1 day') x(day)
      join public.schedule_duties d on d.active and d.auto_fill and extract(isodow from x.day)::int = any(d.days)
      join public.schedule_weeks w on w.week_start = (date_trunc('week', x.day))::date
      left join public.schedule_slots s on s.day = x.day and s.duty_id = d.id
     group by x.day, d.id, d.per_day, d.sort
    having d.per_day - count(s.id) > 0
     order by x.day, d.sort
  loop
    insert into public.schedule_slots (day, week_start, duty_id, profile_id, name, source)
    select c.day, c.week, c.duty_id, k.profile_id, k.name, 'auto'
      from private.schedule_pick(c.day::date, c.duty_id, c.week, c.n) k
    on conflict do nothing;
  end loop;
end $$;

select private.schedule_sweep();
