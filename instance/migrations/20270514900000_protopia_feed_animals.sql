-- Protopia: feeding the dog and the two cats is a daily role, with its card, and roles are shared out fairly.
-- Roux, 31 Dec 2026: the animals need feeding every day, twice a day, with a role card for it.
--
--   1. The rota may put volunteers on roles too (they could only get meals and crews, so a role without its regular person
--      always went to the one person whose own settings include roles). Editable in Team setup, as before.
--   2. private.schedule_pick: for a role, whoever has the fewest roles that day and that week comes first. Meals and crews
--      are picked as before (20270325900000).
--   3. The duty "Feed the dog and cats": one person a day, both feedings, filled by the rota.
--   4. Its role card, a public page of the Playbook like the other ten (20270403900000).
-- Needs 20270325900000 and 20270403900000. Safe to run again.

update public.schedule_type_rules set sections = '{meal,crew,role}' where stay_type = 'volunteer' and sections = '{meal,crew}';

create or replace function private.schedule_pick(p_day date, p_duty uuid, p_week date, p_n int)
 returns table (profile_id uuid, name text)
 language plpgsql stable security definer set search_path to ''
as $$
begin
  return query
  select h.profile_id, h.name
    from private.schedule_here(p_day) h, public.schedule_duties d
   where d.id = p_duty and p_n > 0
     and h.profile_id is not null and not h.arriving
     -- never the same duty two days running (Roux, 21 Dec): not the day before, not the day after
     and not exists (select 1 from public.schedule_slots s
                      where s.duty_id = d.id and (s.day = p_day - 1 or (s.day = p_day + 1 and s.week_start = p_week))
                        and (s.profile_id = h.profile_id or lower(s.name) = lower(h.name)))
     -- one kitchen duty a day: never two meals, never cooking and cleaning (Roux, 21 and 27 Dec)
     and (not private.schedule_kitchen(d.id)
          or not exists (select 1 from public.schedule_slots s
                          where s.day = p_day and private.schedule_kitchen(s.duty_id)
                            and (s.profile_id = h.profile_id or lower(s.name) = lower(h.name))))
     -- within their hours a week (27 Dec)
     and (d.section not in ('meal', 'crew') or private.schedule_hours_left(h.profile_id, p_day, p_week, d.id))
     -- someone here on two accounts is picked once
     and not exists (select 1 from private.schedule_here(p_day) h2
                      where lower(h2.name) = lower(h.name) and h2.profile_id < h.profile_id and not h2.arriving)
     and not private.schedule_is_off(p_day, h.profile_id, h.name)
     and private.schedule_may(h.profile_id, p_day, d.section, p_week)
     and not exists (select 1 from public.schedule_slots s
                      where s.day = p_day and s.duty_id = d.id and (s.profile_id = h.profile_id or lower(s.name) = lower(h.name)))
   order by
     -- a duty this person avoids (schedule_people.avoid_duties) only when nobody else can take it
     coalesce((select d.name = any(sp.avoid_duties) from public.schedule_people sp where sp.profile_id = h.profile_id), false),
     -- the light rota (by person or by type, set in Team setup; the core team by default) only after everyone else
     coalesce(private.schedule_light(h.profile_id, p_day), false),
     -- a role: whoever has the fewest roles that day, then that week, so they don't pile up on one person
     case when d.section = 'role' then (select count(*) from public.schedule_slots s join public.schedule_duties x on x.id = s.duty_id
       where s.day = p_day and x.section = 'role' and (s.profile_id = h.profile_id or lower(s.name) = lower(h.name))) else 0 end,
     case when d.section = 'role' then (select count(*) from public.schedule_slots s join public.schedule_duties x on x.id = s.duty_id
       where s.week_start = p_week and x.section = 'role' and (s.profile_id = h.profile_id or lower(s.name) = lower(h.name))) else 0 end,
     -- by profile or by name: one person with two accounts is still one person
     (select count(*) from public.schedule_slots s join public.schedule_duties x on x.id = s.duty_id
       where s.day = p_day and (s.profile_id = h.profile_id or lower(s.name) = lower(h.name)) and x.section in ('meal', 'crew')),
     (select count(*) from public.schedule_slots s
       where s.day = p_day - 1 and s.duty_id = d.id and (s.profile_id = h.profile_id or lower(s.name) = lower(h.name))),
     -- whoever has given the smallest share of their hours this week first
     private.schedule_hours_given(h.profile_id, p_week) / greatest((select wh.hours from private.schedule_week_hours(h.profile_id, p_day) wh), 1),
     md5(h.profile_id::text || p_day::text || d.id::text)
   limit greatest(p_n, 0);
end $$;
revoke all on function private.schedule_pick(date, uuid, date, int) from public, anon, authenticated;

insert into public.schedule_duties (name, section, times, note, days, per_day, cover, auto_fill, sort, active, skills, circle)
select 'Feed the dog and cats', 'role', 'Twice a day, every day',
       'One dog and two cats. The food is in the kitchen, inside one of the big tables, labelled dog food and cat food.',
       '{1,2,3,4,5,6,7}', 1, 1, true, 111, true, '{}', (select slug from public.circles where slug = 'farming')
 where not exists (select 1 from public.schedule_duties where name = 'Feed the dog and cats');

insert into public.playbook_pages (slug, section, title, summary, audience, sort, body) values
  ('role-feed-animals', 'Role cards', 'Feed the dog and cats', '1 person, every day, twice a day.', 'everyone', 101, $pb$## When

- **Every day:** twice a day

## Who

- One dog
- Two cats

> The house agreement not to feed animals still goes for everyone who doesn’t have this role.

## What to do

1. Get the food from the kitchen. It is inside one of the big tables, labelled “dog food” and “cat food”.
2. Feed the dog with the dog food.
3. Feed both cats with the cat food.
4. Do it again later the same day. They eat twice a day, every day.$pb$)
on conflict (slug) do nothing;
