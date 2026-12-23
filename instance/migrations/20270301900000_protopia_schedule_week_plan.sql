-- Protopia: the week's hands go where they matter most (Roux, 23 Dec 2026).
--
-- "The thing at the core of Protopia is this ebb and flow of people coming here and leaving here ... the weekly schedule
-- has bigger and smaller scale items, so we can position the time towards certain projects: one week the garden crew
-- goes from 0 to 3."
--
--   schedule_duties.hours          hours one seat takes on a day it runs (meals 2.5, the cleaning crew 1, roles 0.5,
--                                  crews people are put on by name 3), so hands become hours
--   hours a week someone gives     their own number (schedule_people.hours_per_week), else their stay's hours a week
--                                  (stays.hours_per_week, from the booking; not for team and staff), else their stay type's
--                                  (schedule_type_rules.hours_per_week: volunteer 20 and apprentice 25 from the stay
--                                  rules and Key Facts, nomad 5 from the 10% offer, team 5 as two duties a week; guests,
--                                  events and staff 0). A day gets a seventh of it
--   schedule_crew_weeks            a crew's size for one week (0 = not this week), and what that time is for: a step
--                                  in the order of events (brain_steps) or a project (initiatives). Crews people are
--                                  put on by name stay that way (auto_fill false): a size gives them open seats
--   public.schedule_week_plan      for a week: who's here each day, who arrives and leaves, hands, hours left after the
--                                  meals and the cleaning, each crew's size, and a suggested size: the hours left are
--                                  handed out a seat at a time by where each crew's step is (now 3, next 2, others 1)
--   public.schedule_crew_set       the team sets a crew's size for a week (a draft week is filled again; a published
--                                  week only shows the open seats)
--   public.schedule_week_review    afterwards: hours each crew got, and tasks done on its project that week
--   private.brain_measure_crew_hours_now   the living brain's number: last week's crew hours on the step that is now
--
-- The living brain owns the order of events and proposes crews; this file only reads brain_steps, brain_checks and
-- brain_readings. Run after 20270226900000 and 20270210900000 (which reads schedule_crew_weeks for the seats).
-- Nothing on the board changes. Safe to run again.

alter table public.schedule_duties add column if not exists hours numeric(4,2) check (hours between 0 and 24);
alter table public.schedule_duties alter column hours drop default;

-- Hours one seat takes; empty = by kind (a duty the brain adds gets the named-crew number)
create or replace function private.schedule_duty_hours(p_duty uuid)
 returns numeric language sql stable security definer set search_path to ''
as $$
  select coalesce(d.hours, case when d.section = 'meal' then 2.5 when d.section = 'crew' and d.auto_fill then 1
                                when d.section = 'crew' then 3 else 0.5 end)
    from public.schedule_duties d where d.id = p_duty
$$;
revoke all on function private.schedule_duty_hours(uuid) from public, anon, authenticated;

-- A first version (23 Dec) counted hours a day in the settings: hours now come from the people
alter table public.schedule_settings drop column if exists hours_a_day, drop column if exists light_hours_a_day;

-- Hours a week each kind of stay gives, and a person's own number over it
alter table public.schedule_type_rules add column if not exists hours_per_week numeric(4,1) check (hours_per_week between 0 and 60);
alter table public.schedule_people add column if not exists hours_per_week numeric(4,1) check (hours_per_week between 0 and 60);
update public.schedule_type_rules r set hours_per_week = v.h
  from (values ('volunteer', 20), ('apprentice', 25), ('digital_nomad', 5), ('team', 5), ('guest', 0), ('event', 0), ('staff', 0)) v(t, h)
 where r.stay_type = v.t and r.hours_per_week is null;

create or replace function private.schedule_week_hours(p_profile uuid, p_day date)
 returns table (hours numeric, source text) language sql stable security definer set search_path to ''
as $$
  select coalesce(own.h, stay.h, rule.h, 0),
         case when own.h is not null then 'person' when stay.h is not null then 'stay' when rule.h is not null then 'type' else 'none' end
    from (select (select sp.hours_per_week from public.schedule_people sp where sp.profile_id = p_profile) as h) own,
         (select (select nullif(s.hours_per_week, 0)::numeric from public.stays s join public.stay_people p on p.stay_id = s.id
                   where p.profile_id = p_profile
                     -- the team's and staff's stay hours are their own work, not the rota's
                     and private.schedule_type_of(p_profile, p_day) not in ('team', 'staff')
                     and s.stage in ('confirmed', 'deposit_paid', 'fully_paid', 'arriving', 'on_site')
                     and s.check_in <= p_day and s.check_out > p_day
                   order by s.check_out desc limit 1) as h) stay,
         (select (select r.hours_per_week from public.schedule_type_rules r where r.stay_type = private.schedule_type_of(p_profile, p_day)) as h) rule
$$;
revoke all on function private.schedule_week_hours(uuid, date) from public, anon, authenticated;

create table if not exists public.schedule_crew_weeks (
  week_start     date not null check (extract(isodow from week_start) = 1),
  -- the brain's undo deletes a crew it added: its planned sizes go with it
  duty_id        uuid not null references public.schedule_duties(id) on delete cascade,
  size           smallint not null check (size between 0 and 6),
  step_id        uuid references public.brain_steps(id) on delete set null,
  initiative_id  uuid references public.initiatives(id) on delete set null,
  note           text check (length(note) <= 200),
  set_at         timestamptz not null default now(),
  set_by         uuid references public.user_profiles(id) on delete set null,
  primary key (week_start, duty_id)
);
alter table public.schedule_crew_weeks enable row level security;
revoke all on public.schedule_crew_weeks from anon;
drop policy if exists "schedule: signed in reads" on public.schedule_crew_weeks;
create policy "schedule: signed in reads" on public.schedule_crew_weeks for select to authenticated using (true);
grant select on public.schedule_crew_weeks to authenticated;
comment on table public.schedule_crew_weeks is 'Weekly schedule: a crew''s size for one week and what the time is for (a step or a project); changed through schedule_crew_set';

-- Without the EXECUTE of 20270210900000, now the table exists
create or replace function private.schedule_seats(p_duty uuid, p_day date)
 returns int language sql stable security definer set search_path to ''
as $$
  select coalesce((select c.size from public.schedule_crew_weeks c
                    where c.duty_id = p_duty and c.week_start = p_day - (extract(isodow from p_day)::int - 1)),
                  (select d.per_day from public.schedule_duties d where d.id = p_duty))
$$;
revoke all on function private.schedule_seats(uuid, date) from public, anon, authenticated;

-- ── Where each step is in the order of events (as web/src/modules/brain/lib.ts path() works it out) ──────────
-- A check is met when ticked by hand, or when its measure's latest reading reaches the target. A path step with all its
-- checks met is done; with all its 'do' checks met it is running (being measured); the first one not under way is
-- now, the next one next.
create or replace function private.schedule_step_states()
 returns table (step_id uuid, title text, state text, initiative_id uuid)
 language plpgsql stable security definer set search_path to ''
as $$
declare
  r record;
  v_ahead int := 0;
begin
  for r in
    with met as (
      select c.step_id, c.kind,
             case when c.measure is null then c.done_at is not null
                  else coalesce((select case when c.op = '>=' then x.value >= c.target else x.value <= c.target end
                                   from public.brain_readings x where x.measure = c.measure order by x.day desc limit 1), false) end as ok
        from public.brain_checks c
    )
    select s.id, s.title, s.initiative_id,
           count(m.*) as n, count(m.*) filter (where not m.ok) as left_n,
           count(m.*) filter (where m.kind = 'do') as do_n, count(m.*) filter (where m.kind = 'do' and not m.ok) as do_left
      from public.brain_steps s left join met m on m.step_id = s.id
     where s.layer = 'path' and not s.parked
     group by s.id, s.title, s.initiative_id, s.sort
     order by s.sort, s.title
  loop
    step_id := r.id; title := r.title; initiative_id := r.initiative_id;
    if r.n > 0 and r.left_n = 0 then state := 'done';
    elsif (case when r.do_n > 0 then r.do_left = 0 else r.n > 0 and r.left_n = 0 end) then state := 'running';
    else
      v_ahead := v_ahead + 1;
      state := case v_ahead when 1 then 'now' when 2 then 'next' else 'later' end;
    end if;
    return next;
  end loop;
end $$;
revoke all on function private.schedule_step_states() from public, anon, authenticated;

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
    'people', (select coalesce(jsonb_agg(jsonb_build_object('profile_id', q.profile_id, 'name', q.name, 'type', q.t, 'hours', q.hours, 'source', q.source) order by q.hours desc, q.name), '[]')
                 from (select distinct on (lower(x.name)) x.profile_id, x.name, private.schedule_type_of(x.profile_id, g::date) as t, wh.hours, wh.source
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

create or replace function public.schedule_week_plan(p_week date)
 returns jsonb language plpgsql stable security definer set search_path to ''
as $$
begin
  if not coalesce(private.stays_host(), false) then
    raise exception 'Only admins and the hospitality lead plan the week' using errcode = '42501';
  end if;
  return private.schedule_week_plan(p_week - (extract(isodow from p_week)::int - 1));
end $$;
revoke all on function public.schedule_week_plan(date) from public, anon;
grant execute on function public.schedule_week_plan(date) to authenticated;

-- ── Setting a crew's size for a week ─────────────────────────────────────────
create or replace function private.schedule_crew_set(p_week date, p_duty uuid, p_size int, p_step uuid default null,
                                                      p_initiative uuid default null, p_note text default null, p_by uuid default null)
 returns void language plpgsql security definer set search_path to ''
as $$
declare
  v_week date := p_week - (extract(isodow from p_week)::int - 1);
  v_status text;
begin
  if p_size is null then
    delete from public.schedule_crew_weeks where week_start = v_week and duty_id = p_duty;
  else
    insert into public.schedule_crew_weeks (week_start, duty_id, size, step_id, initiative_id, note, set_at, set_by)
    values (v_week, p_duty, least(greatest(p_size, 0), 6), p_step, p_initiative, nullif(trim(p_note), ''), now(), p_by)
    on conflict (week_start, duty_id) do update
      set size = excluded.size, step_id = excluded.step_id, initiative_id = excluded.initiative_id,
          note = excluded.note, set_at = now(), set_by = excluded.set_by;
  end if;
  -- A duty the rota fills: a draft week is filled again from today. A published week keeps its slots (open seats show)
  select status into v_status from public.schedule_weeks where week_start = v_week;
  if coalesce(v_status, 'draft') = 'draft' and (select auto_fill from public.schedule_duties where id = p_duty) then
    perform private.schedule_fill(v_week, greatest(v_week, private.community_today()));
    perform private.schedule_enforce(v_week, greatest(v_week, private.community_today()));
    -- the Monday after can now follow the same duty on Sunday: the rules put that right in a draft week
    if coalesce((select status from public.schedule_weeks where week_start = v_week + 7), 'draft') = 'draft' then
      perform private.schedule_enforce(v_week + 7, v_week + 7);
    end if;
  end if;
end $$;
revoke all on function private.schedule_crew_set(date, uuid, int, uuid, uuid, text, uuid) from public, anon, authenticated;

create or replace function public.schedule_crew_set(p_week date, p_duty uuid, p_size int, p_step uuid default null,
                                                     p_initiative uuid default null, p_note text default null)
 returns void language plpgsql security definer set search_path to ''
as $$
begin
  if not coalesce(private.stays_host(), false) then
    raise exception 'Only admins and the hospitality lead change the schedule' using errcode = '42501';
  end if;
  perform private.schedule_crew_set(p_week, p_duty, p_size, p_step, p_initiative, p_note, (select auth.uid()));
end $$;
revoke all on function public.schedule_crew_set(date, uuid, int, uuid, uuid, text) from public, anon;
grant execute on function public.schedule_crew_set(date, uuid, int, uuid, uuid, text) to authenticated;

-- ── Afterwards: where the time went ──────────────────────────────────────────
create or replace function private.schedule_week_review(p_week date)
 returns jsonb language sql stable security definer set search_path to ''
as $$
  with crews as (
    select d.id, d.name, d.section, private.schedule_duty_hours(d.id) as hours, c.size,
           coalesce(c.initiative_id, (select b.initiative_id from public.brain_steps b where b.id = c.step_id)) as initiative_id,
           c.step_id,
           (select count(*) from public.schedule_slots s where s.duty_id = d.id and s.week_start = p_week) as filled,
           (select count(*) from generate_series(p_week, p_week + 6, interval '1 day') g where extract(isodow from g)::int = any(d.days)) as days_run
      from public.schedule_duties d
      left join public.schedule_crew_weeks c on c.duty_id = d.id and c.week_start = p_week
     where d.active and d.section in ('meal', 'crew')
  )
  select jsonb_build_object('week', p_week, 'crews', coalesce(jsonb_agg(jsonb_build_object(
           'duty_id', c.id, 'name', c.name, 'section', c.section,
           'seats', greatest(coalesce(c.size, (select per_day from public.schedule_duties where id = c.id)) * c.days_run, c.filled),
           'filled', c.filled, 'hours', c.filled * c.hours,
           'step', (select b.title from public.brain_steps b where b.id = c.step_id),
           'project', (select i.title from public.initiatives i where i.id = c.initiative_id),
           'tasks_done', case when c.initiative_id is null then null else
             (select count(*) from public.deliverables t where t.initiative_id = c.initiative_id and t.status = 'done'
                 and t.updated_at >= p_week and t.updated_at < p_week + 7) end
         ) order by c.section desc, c.name), '[]'))
    from crews c
   where c.filled > 0 or coalesce(c.size, 0) > 0
$$;
revoke all on function private.schedule_week_review(date) from public, anon, authenticated;

create or replace function public.schedule_week_review(p_week date)
 returns jsonb language plpgsql stable security definer set search_path to ''
as $$
begin
  if not coalesce(private.stays_host(), false) then
    raise exception 'Only admins and the hospitality lead see the review' using errcode = '42501';
  end if;
  return private.schedule_week_review(p_week - (extract(isodow from p_week)::int - 1));
end $$;
revoke all on function public.schedule_week_review(date) from public, anon;
grant execute on function public.schedule_week_review(date) to authenticated;

-- ── The living brain's number ────────────────────────────────────────────────
-- Last week's hours on crews working for the step that is now (crews linked to it, or to its project)
create or replace function private.brain_measure_crew_hours_now() returns numeric language sql stable security definer set search_path to '' as $$
  with now_step as (select s.step_id, s.initiative_id from private.schedule_step_states() s where s.state = 'now' limit 1),
       lw as (select (private.community_today() - (extract(isodow from private.community_today())::int - 1) - 7) as wk)
  select coalesce(sum(private.schedule_duty_hours(d.id)), 0)::numeric
    from public.schedule_slots sl
    join public.schedule_duties d on d.id = sl.duty_id
    join public.schedule_crew_weeks c on c.duty_id = sl.duty_id and c.week_start = sl.week_start
    cross join now_step n cross join lw
   where sl.week_start = lw.wk
     and (c.step_id = n.step_id or (n.initiative_id is not null and c.initiative_id = n.initiative_id)) $$;
revoke all on function private.brain_measure_crew_hours_now() from public, anon, authenticated;

insert into public.brain_measures (key, label, unit, hint, better, admin_only, link, sort)
values ('crew_hours_now', 'Crew hours on the step that is now, last week', 'h', 'Hours of crew seats filled last week on crews set for the step that is now (or its project).', 'up', false, '/schedule', 85)
on conflict (key) do nothing;
