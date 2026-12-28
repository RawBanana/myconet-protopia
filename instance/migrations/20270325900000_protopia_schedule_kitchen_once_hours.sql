-- Protopia: the weekly schedule after Roux's feedback of 27 Dec 2026 (run after 20270301900000).
--
--   1. Nobody cooks and cleans on the same day ("we could never have someone cooking and cleaning on the same day";
--      Mira had both). The kitchen = the meals and the crews the rota fills (the kitchen cleaning crew). One kitchen
--      duty a day per person: the pick never gives a second, and the rules move a second one (not a regular duty) to
--      someone else. This replaces "never two meals in one day", which it includes.
--   2. The rota keeps to each person's hours a week (Lena signed up for 5 and got far more): it gives nobody more
--      meal and crew hours in a week than their hours, counting their regular duties. Unfillable seats stay open.
--   3. Which hours: schedule_settings.hours_basis. 'fuller' (the default; "put people in for more and then let them ask
--      for less"): a person's own number, else the larger of their stay's hours and their stay type's. 'signed_up':
--      their own number, else their stay's, else their type's. Either way the plan shows what they signed up for, and
--      their own number (Plan the week) lowers it in one step.
-- Safe to run again.

alter table public.schedule_settings add column if not exists hours_basis text not null default 'fuller'
  check (hours_basis in ('fuller', 'signed_up'));

-- The kitchen: meals, and the crews the rota fills
create or replace function private.schedule_kitchen(p_duty uuid)
 returns boolean language sql stable security definer set search_path to ''
as $$
  select coalesce((select d.section = 'meal' or (d.section = 'crew' and d.auto_fill) from public.schedule_duties d where d.id = p_duty), false)
$$;
revoke all on function private.schedule_kitchen(uuid) from public, anon, authenticated;

-- Hours a week someone gives the rota, where that number comes from, and what they signed up for (their stay's hours)
drop function if exists private.schedule_week_hours(uuid, date);
create function private.schedule_week_hours(p_profile uuid, p_day date)
 returns table (hours numeric, source text, signed_up numeric) language sql stable security definer set search_path to ''
as $$
  select case when own.h is not null then own.h
              when basis.b = 'fuller' then coalesce(greatest(stay.h, rule.h), stay.h, rule.h, 0)
              else coalesce(stay.h, rule.h, 0) end,
         case when own.h is not null then 'person'
              when stay.h is null and rule.h is null then 'none'
              when stay.h is null then 'type'
              when rule.h is null then 'stay'
              when basis.b = 'fuller' and rule.h > stay.h then 'type'
              else 'stay' end,
         stay.h
    from (select (select sp.hours_per_week from public.schedule_people sp where sp.profile_id = p_profile) as h) own,
         (select (select nullif(s.hours_per_week, 0)::numeric from public.stays s join public.stay_people p on p.stay_id = s.id
                   where p.profile_id = p_profile
                     -- the team's and staff's stay hours are their own work, not the rota's
                     and private.schedule_type_of(p_profile, p_day) not in ('team', 'staff')
                     and s.stage in ('confirmed', 'deposit_paid', 'fully_paid', 'arriving', 'on_site')
                     and s.check_in <= p_day and s.check_out > p_day
                   order by s.check_out desc limit 1) as h) stay,
         (select (select r.hours_per_week from public.schedule_type_rules r where r.stay_type = private.schedule_type_of(p_profile, p_day)) as h) rule,
         (select coalesce((select hours_basis from public.schedule_settings limit 1), 'fuller') as b) basis
$$;
revoke all on function private.schedule_week_hours(uuid, date) from public, anon, authenticated;

-- Meal and crew hours someone already has in a week (regular duties too)
create or replace function private.schedule_hours_given(p_profile uuid, p_week date)
 returns numeric language sql stable security definer set search_path to ''
as $$
  select coalesce(sum(private.schedule_duty_hours(s.duty_id)), 0)
    from public.schedule_slots s join public.schedule_duties x on x.id = s.duty_id
   where s.week_start = p_week and s.profile_id = p_profile and x.section in ('meal', 'crew')
$$;
revoke all on function private.schedule_hours_given(uuid, date) from public, anon, authenticated;

-- Room in someone's week for one more seat of a duty
create or replace function private.schedule_hours_left(p_profile uuid, p_day date, p_week date, p_duty uuid)
 returns boolean language sql stable security definer set search_path to ''
as $$
  select private.schedule_hours_given(p_profile, p_week) + private.schedule_duty_hours(p_duty)
         <= (select wh.hours from private.schedule_week_hours(p_profile, p_day) wh)
$$;
revoke all on function private.schedule_hours_left(uuid, date, date, uuid) from public, anon, authenticated;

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

create or replace function private.schedule_enforce(p_week date, p_from date)
 returns int language plpgsql security definer set search_path to ''
as $$
declare
  s record;
  v_made int := 0;
  v_n int;
begin
  if to_regclass('public.schedule_type_rules') is null then return 0; end if;
  -- Type rules, caps and hours: the rota's slots past someone's limit go to someone else (latest first)
  for s in
    with rota as (
      select sl.*, x.section,
             row_number() over (partition by sl.profile_id order by sl.day, x.sort) as nth,
             sum(private.schedule_duty_hours(sl.duty_id)) over (partition by sl.profile_id order by sl.day, x.sort rows unbounded preceding)
               + coalesce((select sum(private.schedule_duty_hours(g.duty_id)) from public.schedule_slots g join public.schedule_duties gx on gx.id = g.duty_id
                            where g.week_start = p_week and g.profile_id = sl.profile_id and gx.section in ('meal', 'crew')
                              and (g.source = 'regular' or exists (select 1 from public.schedule_regulars rg where rg.profile_id = g.profile_id and rg.duty_id = g.duty_id))), 0) as hours_so_far
        from public.schedule_slots sl join public.schedule_duties x on x.id = sl.duty_id
       where sl.week_start = p_week and sl.profile_id is not null and x.section in ('meal', 'crew')
         -- a duty that is someone's regular is the team's own choice for them (Xenia is staff, yet cooks): the rules leave it be
         and sl.source <> 'regular'
         and not exists (select 1 from public.schedule_regulars g where g.profile_id = sl.profile_id and g.duty_id = sl.duty_id)
    )
    select r.* from rota r
     left join public.schedule_people pp on pp.profile_id = r.profile_id
     left join public.schedule_type_rules tr on tr.stay_type = private.schedule_type_of(r.profile_id, r.day)
     where r.day >= p_from and r.source = 'auto'
       and (not coalesce(pp.in_rota, tr.in_rota, true)
            or (coalesce(pp.sections, tr.sections) is not null and not (r.section = any(coalesce(pp.sections, tr.sections))))
            or r.nth > coalesce(pp.max_per_week, tr.max_per_week, 1000)
            or r.hours_so_far > (select wh.hours from private.schedule_week_hours(r.profile_id, r.day) wh))
     order by r.day desc
  loop
    delete from public.schedule_slots where id = s.id;
    insert into public.schedule_slots (day, week_start, duty_id, profile_id, name, source)
    select s.day, p_week, s.duty_id, k.profile_id, k.name, 'auto' from private.schedule_pick(s.day, s.duty_id, p_week, 1) k
    on conflict do nothing;
    get diagnostics v_n = row_count; v_made := v_made + v_n;
  end loop;

  -- Two kitchen duties in one day (two meals, or cooking and cleaning): the later one, if not a regular duty or set
  -- by hand, goes to someone else
  for s in
    select sl.* from public.schedule_slots sl join public.schedule_duties x on x.id = sl.duty_id
     where sl.week_start = p_week and sl.day >= p_from and sl.source = 'auto' and private.schedule_kitchen(sl.duty_id)
       and not exists (select 1 from public.schedule_regulars g where g.profile_id = sl.profile_id and g.duty_id = sl.duty_id)
     order by sl.day, x.sort desc
  loop
    continue when not exists (select 1 from public.schedule_slots y
                               where y.day = s.day and y.id <> s.id and private.schedule_kitchen(y.duty_id)
                                 and (y.profile_id = s.profile_id or lower(y.name) = lower(s.name)));
    continue when not exists (select 1 from public.schedule_slots me where me.id = s.id);
    delete from public.schedule_slots where id = s.id;
    insert into public.schedule_slots (day, week_start, duty_id, profile_id, name, source)
    select s.day, p_week, s.duty_id, k.profile_id, k.name, 'auto' from private.schedule_pick(s.day, s.duty_id, p_week, 1) k
    on conflict do nothing;
    get diagnostics v_n = row_count; v_made := v_made + v_n;
  end loop;

  -- The same duty two days running: the rota's slot (not one set by hand or a regular) goes to someone else
  for s in
    select sl.* from public.schedule_slots sl join public.schedule_duties x on x.id = sl.duty_id
     where sl.week_start = p_week and sl.day >= p_from and sl.source = 'auto' and x.section in ('meal', 'crew')
     order by sl.day
  loop
    continue when not exists (select 1 from public.schedule_slots y
                               where y.duty_id = s.duty_id and y.day in (s.day - 1, s.day + 1) and y.id <> s.id
                                 and (y.profile_id = s.profile_id or lower(y.name) = lower(s.name)));
    delete from public.schedule_slots where id = s.id;
    insert into public.schedule_slots (day, week_start, duty_id, profile_id, name, source)
    select s.day, p_week, s.duty_id, k.profile_id, k.name, 'auto' from private.schedule_pick(s.day, s.duty_id, p_week, 1) k
    on conflict do nothing;
    get diagnostics v_n = row_count; v_made := v_made + v_n;
  end loop;
  return v_made;
end $$;
revoke all on function private.schedule_enforce(date, date) from public, anon, authenticated;

-- ── The plan for a week ──────────────────────────────────────────────────────
create or replace function private.schedule_week_plan(p_week date)
 returns jsonb language plpgsql stable security definer set search_path to ''
as $$
declare
  v_days jsonb := '[]'::jsonb;
  v_day date;
  v_dow int;
  v_rota text[];
  v_here int; v_hands int; v_hours numeric; v_need numeric; v_free_sum numeric := 0; v_free_days int := 0;
  v_arr jsonb; v_left jsonb;
  v_crews jsonb;
begin
  for v_day in select g::date from generate_series(p_week, p_week + 6, interval '1 day') g loop
    v_dow := extract(isodow from v_day)::int;
    with h as (
      select x.profile_id, x.name,
             coalesce(sp.in_rota, tr.in_rota, true) and not private.schedule_is_off(v_day, x.profile_id, x.name) as rota,
             (select wh.hours from private.schedule_week_hours(x.profile_id, v_day) wh) as week_hours
        from private.schedule_here(v_day) x
        left join public.schedule_people sp on sp.profile_id = x.profile_id
        left join public.schedule_type_rules tr on tr.stay_type = private.schedule_type_of(x.profile_id, v_day)
    )
    select count(distinct lower(name)), count(distinct lower(name)) filter (where rota),
           round(coalesce(sum(case when rota then week_hours / 7 end), 0), 1),
           coalesce(array_agg(distinct lower(name)) filter (where rota), '{}')
      into v_here, v_hands, v_hours, v_rota from h;
    -- the meals and the cleaning: every seat of a duty the rota fills, less seats held by someone outside those hands
    -- (staff on their regular duty), whose hours aren't counted above
    select coalesce(sum(private.schedule_seats(d.id, v_day) * private.schedule_duty_hours(d.id)), 0)
      into v_need from public.schedule_duties d where d.active and d.auto_fill and v_dow = any(d.days);
    v_need := greatest(v_need - coalesce((select sum(private.schedule_duty_hours(d.id)) from public.schedule_slots s
                                            join public.schedule_duties d on d.id = s.duty_id
                                           where s.day = v_day and d.auto_fill and not (lower(s.name) = any(v_rota))), 0), 0);
    select coalesce(jsonb_agg(distinct x.name), '[]') into v_arr from private.schedule_here(v_day) x where x.arriving;
    select coalesce(jsonb_agg(distinct y.name), '[]') into v_left
      from private.schedule_here(v_day - 1) y
     where not exists (select 1 from private.schedule_here(v_day) z where lower(z.name) = lower(y.name));
    v_days := v_days || jsonb_build_object('day', v_day, 'here', v_here, 'hands', v_hands, 'hours', v_hours,
                                           'essential', v_need, 'free', greatest(v_hours - v_need, 0),
                                           'arriving', v_arr, 'leaving', v_left);
    v_free_sum := v_free_sum + greatest(v_hours - v_need, 0); v_free_days := v_free_days + 1;
  end loop;

  -- Crews people are put on by name, with this week's size and a suggestion. The hours left on an average day are
  -- handed out a seat at a time, each to the crew whose step weighs most for the seats it has (the step that is now 3,
  -- next 2, any other 1; a crew's 2nd seat counts half, its 3rd a third), at most 3 a crew, while the hours last
  with st as (select * from private.schedule_step_states()),
  crews as (
    select d.id, d.name, d.per_day, private.schedule_duty_hours(d.id) as hours, d.days, c.size, c.note,
           coalesce(c.step_id, (select b.id from public.brain_steps b where b.initiative_id = c.initiative_id order by b.sort limit 1)) as step_id,
           coalesce(c.initiative_id, (select b.initiative_id from public.brain_steps b where b.id = c.step_id)) as initiative_id
      from public.schedule_duties d
      left join public.schedule_crew_weeks c on c.duty_id = d.id and c.week_start = p_week
     where d.active and d.section = 'crew' and not d.auto_fill
  ),
  w as (
    select cr.*, st.title as step_title, st.state,
           case st.state when 'now' then 3 when 'next' then 2 else 1 end as weight,
           (select i.title from public.initiatives i where i.id = cr.initiative_id) as project
      from crews cr left join st on st.step_id = cr.step_id
  ),
  seat as (
    select w.id, sum(w.hours) over (order by w.weight::numeric / k desc, k, w.name rows unbounded preceding) as used
      from w cross join generate_series(1, 3) k
  ),
  sug as (
    select w.id, (select count(*) from seat where seat.id = w.id and seat.used <= v_free_sum / greatest(v_free_days, 1))::int as n from w
  )
  select coalesce(jsonb_agg(jsonb_build_object(
           'duty_id', w.id, 'name', w.name, 'size', w.size, 'per_day', w.per_day, 'hours', w.hours, 'days', w.days, 'note', w.note,
           'step_id', w.step_id, 'step', w.step_title, 'state', w.state, 'initiative_id', w.initiative_id, 'project', w.project,
           'suggested', (select sug.n from sug where sug.id = w.id)
         ) order by w.weight desc, w.name), '[]')
    into v_crews from w;

  return jsonb_build_object(
    'week', p_week,
    'status', (select status from public.schedule_weeks where week_start = p_week),
    -- who gives how many hours a week, and where that number comes from (on the week's first day they're here)
    'hours_basis', (select coalesce(hours_basis, 'fuller') from public.schedule_settings limit 1),
    'people', (select coalesce(jsonb_agg(jsonb_build_object('profile_id', q.profile_id, 'name', q.name, 'type', q.t, 'hours', q.hours, 'source', q.source, 'signed_up', q.signed_up, 'given', q.given) order by q.hours desc, q.name), '[]')
                 from (select distinct on (lower(x.name)) x.profile_id, x.name, private.schedule_type_of(x.profile_id, g::date) as t, wh.hours, wh.source, wh.signed_up,
                              private.schedule_hours_given(x.profile_id, p_week) as given
                         from generate_series(p_week, p_week + 6, interval '1 day') g
                         cross join lateral private.schedule_here(g::date) x
                         cross join lateral private.schedule_week_hours(x.profile_id, g::date) wh
                        where x.profile_id is not null
                          and coalesce((select sp.in_rota from public.schedule_people sp where sp.profile_id = x.profile_id),
                                       (select r.in_rota from public.schedule_type_rules r where r.stay_type = private.schedule_type_of(x.profile_id, g::date)), true)
                        order by lower(x.name), g) q),
    'days', v_days,
    'free_a_day', round(v_free_sum / greatest(v_free_days, 1), 1),
    'crews', v_crews,
    'steps', (select coalesce(jsonb_agg(jsonb_build_object('id', s.step_id, 'title', s.title, 'state', s.state, 'initiative_id', s.initiative_id)), '[]')
                from private.schedule_step_states() s where s.state <> 'done'));
end $$;
revoke all on function private.schedule_week_plan(date) from public, anon, authenticated;

