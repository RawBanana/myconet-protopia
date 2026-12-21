-- Protopia: Roux, 21 Dec 2026 evening. Run 20270210900000 and 20270210900200 again first (they add
-- schedule_people.sections: which kinds of slot someone takes, over their stay type's).
--
--   - Ava is off the schedule completely: no meals, crews or roles, from 22 Dec on (her Dorm bathroom lead days,
--     Mon Wed Fri, have nobody until the team names someone)
--   - Roux stays on the rota but doesn't do the cleaning crew: meals and roles only
-- Safe to run again.

-- Ava, every account of hers
insert into public.schedule_people (profile_id, in_rota, note)
select u.id, false, 'Off the schedule completely (Roux, 21 Dec)' from public.user_profiles u
 where u.username in ('ava', 'ava2') or lower(trim(u.first_name)) = 'ava'
on conflict (profile_id) do update set in_rota = false, note = excluded.note, updated_at = now();

delete from public.schedule_regulars g
 where lower(trim(g.name)) = 'ava'
    or g.profile_id in (select u.id from public.user_profiles u where u.username in ('ava', 'ava2') or lower(trim(u.first_name)) = 'ava');

delete from public.schedule_slots s
 where s.day >= greatest(date '2026-12-22', private.community_today())
   and (lower(trim(s.name)) = 'ava'
        or s.profile_id in (select u.id from public.user_profiles u where u.username in ('ava', 'ava2') or lower(trim(u.first_name)) = 'ava'));

-- Roux: meals and roles, no cleaning crew
insert into public.schedule_people (profile_id, sections, note)
select u.id, '{meal,role}', 'Cooks, but not on the cleaning crew (Roux, 21 Dec)' from public.user_profiles u where u.username = 'androux'
on conflict (profile_id) do update set sections = excluded.sections, note = excluded.note, updated_at = now();

delete from public.schedule_slots s using public.user_profiles u, public.schedule_duties d
 where u.id = s.profile_id and u.username = 'androux' and d.id = s.duty_id and d.section = 'crew'
   and s.day >= greatest(date '2026-12-22', private.community_today());

-- The rest of this week and the weeks ahead without them
select private.schedule_fill(date '2026-12-21', greatest(date '2026-12-22', private.community_today()));

-- Cells set by hand lost a person above: each gets someone from the rota in their place
do $$
declare
  v_from date := greatest(date '2026-12-22', private.community_today());
  c record;
begin
  for c in
    select x.day, x.duty_id, d.per_day - count(s.id)::int as n
      from (select distinct h.day, h.duty_id from public.schedule_slots h
             where h.week_start = date '2026-12-21' and h.day >= v_from and h.source = 'hand') x
      join public.schedule_duties d on d.id = x.duty_id and d.auto_fill
      left join public.schedule_slots s on s.day = x.day and s.duty_id = x.duty_id
     group by x.day, x.duty_id, d.per_day, d.sort
    having d.per_day - count(s.id) > 0
     order by x.day, d.sort
  loop
    insert into public.schedule_slots (day, week_start, duty_id, profile_id, name, source)
    select c.day, date '2026-12-21', c.duty_id, k.profile_id, k.name, 'auto'
      from private.schedule_pick(c.day, c.duty_id, date '2026-12-21', c.n) k
    on conflict do nothing;
  end loop;
end $$;

select private.schedule_sweep();
