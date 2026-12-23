-- Protopia: Roux, 22 Dec 2026: brunch is breakfast and lunch together, so at weekends there is no lunch (and no
-- breakfast). Lunch runs Monday to Friday. This week's Saturday and Sunday lunch slots go, and the people freed take
-- the seats still open (weekend dinners and crews); everything else on the board stays as it is. The rota's rules
-- hold (one meal a day, never the same duty two days running, volunteers first, core team at most 2).
-- Run after 20270210900900. Safe to run again.

update public.schedule_duties set days = '{1,2,3,4,5}' where name = 'Lunch';
update public.schedule_duties set days = '{1,2,3,4,5}' where name = 'Breakfast';

delete from public.schedule_slots s using public.schedule_duties d
 where d.id = s.duty_id and d.name in ('Lunch', 'Breakfast') and extract(isodow from s.day) in (6, 7)
   and s.day >= greatest(date '2026-12-22', private.community_today());

-- Seats still open from tomorrow, this week and next: filled by the rota, nothing else moved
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
