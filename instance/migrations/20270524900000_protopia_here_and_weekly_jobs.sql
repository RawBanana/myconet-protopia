-- Who's here, the same everywhere (Roux, 1 Jan 2027), on top of 20270523900000.
--
--   public.schedule_people_on(day, all)   with p_all also who has a stay but isn't here that day (time away, or not one of
--                                         their weekdays), so the team can set anyone's weekdays and People can say Away.
--                                         New columns: here, back (the next day they're here, within a month), here_days.
--                                         Without p_all it lists who is here, as before
--   private.brain_value                   the brain's "People on site" counts as the kitchen does: nobody who is away
--
--
-- And jobs by the week (Roux, 1 Jan 2027: most jobs apart from cooking and cleaning are weekly; the portal gives them out
-- each week and varies them, and the board shows that person on each day):
--
--   schedule_duties.weekly_from           the Monday from which a job goes by the week (null: day by day)
--   private.schedule_week_jobs            one person per place for all its days: who is here for them, has the fewest jobs that
--                                         week and didn't have it the week before. Only days they can't do go to someone else.
--                                         Regulars, sign-ups and cells set by hand come first
--   private.schedule_fill                 does those jobs first, then meals and crews day by day as before. From a week
--                                         before it starts, or once published, whoever has a job keeps it
--   private.schedule_may                  someone's most turns a week counts a job the portal gave them as one
--   public.schedule_sign_up(duty, week, on)   the person who asks takes the days still open on a job, or gives them back
--   Roles with days go by the week from 4 January.
--
-- Safe to run again.

begin;
set local lock_timeout = '5s';

drop function if exists public.schedule_people_on(date);
create or replace function public.schedule_people_on(p_day date, p_all boolean default false)
 returns table (profile_id uuid, name text, until date, ongoing boolean, has_stay boolean, stay_type text, type_set text,
                in_rota boolean, max_per_week smallint, own_in_rota boolean, own_max smallint, board_name text,
                light boolean, own_light boolean, sections text[], own_sections text[], avoid_duties text[],
                here boolean, back date, here_days smallint[])
 language sql stable security definer set search_path to ''
as $$
  with here as materialized (select distinct x.profile_id from private.schedule_here(p_day) x where x.profile_id is not null),
  booked as (
    select p.profile_id, s.ongoing, s.check_out, st.guest_type
      from public.stays s join public.stay_people p on p.stay_id = s.id left join public.stay_staff st on st.stay_id = s.id
     where p.profile_id is not null and s.check_in <= p_day and s.check_out > p_day
       and s.stage in ('confirmed', 'deposit_paid', 'fully_paid', 'arriving', 'on_site')
  )
  select h.profile_id,
         coalesce(nullif(trim(sp.board_name), ''), nullif(trim(u.first_name), ''), nullif(trim(h.first_name), ''), u.username, 'Guest'),
         h.until,
         coalesce((select b.ongoing from booked b where b.profile_id = h.profile_id order by b.check_out desc limit 1), h.until is null),
         exists (select 1 from booked b where b.profile_id = h.profile_id),
         private.schedule_type_of(h.profile_id, p_day),
         case when sp.stay_type is not null then 'person'
              when exists (select 1 from booked b where b.profile_id = h.profile_id and b.guest_type is not null) then 'stay'
              when exists (select 1 from booked b where b.profile_id = h.profile_id) then 'guessed'
              else 'no_stay' end,
         coalesce(sp.in_rota, r.in_rota, true),
         coalesce(sp.max_per_week, r.max_per_week),
         sp.in_rota, sp.max_per_week, sp.board_name,
         coalesce(sp.light, r.light, false), sp.light,
         coalesce(sp.sections, r.sections, '{meal,crew,role}'), sp.sections, coalesce(sp.avoid_duties, '{}'),
         w.here,
         case when not w.here then (select g::date from generate_series(p_day + 1, p_day + 31, interval '1 day') g
                                     where exists (select 1 from private.schedule_here(g::date) x where x.profile_id = h.profile_id)
                                     order by g limit 1) end,
         sp.here_days
    from private.on_site_on(p_day) h
    cross join lateral (select exists (select 1 from here where here.profile_id = h.profile_id) as here) w
    left join public.user_profiles u on u.id = h.profile_id
    left join public.schedule_people sp on sp.profile_id = h.profile_id
    left join public.schedule_type_rules r on r.stay_type = private.schedule_type_of(h.profile_id, p_day)
   where (select private.stays_host()) and h.profile_id is not null and not h.is_child and (p_all or w.here)
   order by 2
$$;
revoke all on function public.schedule_people_on(date, boolean) from public, anon;
grant execute on function public.schedule_people_on(date, boolean) to authenticated;

update private.hub_actions set about = 'who can be on the schedule on a day; with p_all true also who has a stay but isn''t here that day (here false, back: their next day here). here_days: the weekdays someone is here, 1 Monday to 7 Sunday, empty for every day'
 where name = 'schedule_people_on';

do $$
declare
  v_def text := pg_get_functiondef('private.brain_value(text)'::regprocedure);
  v_old constant text := 'from private.on_site_on(today);';
begin
  if position('from private.schedule_eaters(today);' in v_def) > 0 then return; end if;
  if (length(v_def) - length(replace(v_def, v_old, ''))) / length(v_old) <> 1 then
    raise exception 'private.brain_value doesn''t count people on site the way this change expects';
  end if;
  execute replace(v_def, v_old, 'from private.schedule_eaters(today);');
end $$;

-- ── Jobs by the week ──
alter table public.schedule_regulars add column if not exists signed_up boolean not null default false;
do $$
begin
  if exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'schedule_duties' and column_name = 'weekly_from') then return; end if;
  alter table public.schedule_duties add column weekly_from date check (extract(isodow from weekly_from) = 1);
  -- The hospitality team is a team, not one person's job, and a job with no days (as needed) has no week to fill
  update public.schedule_duties set weekly_from = '2027-01-04'
   where section = 'role' and cardinality(days) > 0 and name <> 'Hospitality team';
end $$;
comment on column public.schedule_duties.weekly_from is 'The Monday from which one person has this job for a whole week; null: day by day';
comment on column public.schedule_regulars.signed_up is 'They took the job for a week themselves (starts_on to ends_on)';

do $$
declare
  v_def text := pg_get_functiondef('private.schedule_pick(date, uuid, date, int)'::regprocedure);
  v_old text := 'where d.id = p_duty and p_n > 0';
begin
  if position('weekly_from' in v_def) = 0 then
    if (length(v_def) - length(replace(v_def, v_old, ''))) / length(v_old) <> 1 then
      raise exception 'private.schedule_pick isn''t the way this change expects';
    end if;
    execute replace(v_def, v_old, v_old || '
     -- a job for the week isn''t given out by the day (private.schedule_week_jobs does it)
     and (d.weekly_from is null or p_week < d.weekly_from)');
  end if;
  v_def := pg_get_functiondef('private.schedule_may(uuid, date, text, date)'::regprocedure);
  v_old := 'x.section in (''meal'', ''crew'')) >= v_max';
  if position('weekly_from' in v_def) = 0 then
    if (length(v_def) - length(replace(v_def, v_old, ''))) / length(v_old) <> 1 then
      raise exception 'private.schedule_may isn''t the way this change expects';
    end if;
    execute replace(v_def, v_old, 'x.section in (''meal'', ''crew''))
                          -- a job the portal gave them for the week is one turn
                          + (select count(distinct s.duty_id) from public.schedule_slots s join public.schedule_duties x on x.id = s.duty_id
                              where s.week_start = p_week and s.profile_id = p_profile and s.source = ''auto'' and x.section = ''role'' and p_week >= x.weekly_from) >= v_max');
  end if;
end $$;

-- p_keep: who had which job before the week was filled again ([{duty, profile}]); they come first
create or replace function private.schedule_week_jobs(p_week date, p_from date, p_keep jsonb default '[]')
 returns integer
 language plpgsql security definer set search_path to ''
as $$
declare
  d record;
  k record;
  v_from date := greatest(p_week, p_from);
  v_need date[];
  v_here jsonb;
  v_made int := 0;
  v_n int;
begin
  -- Who can do which days: here, not their first day, not off. Read once, each job asks for it again
  select coalesce(jsonb_agg(jsonb_build_object('day', g::date, 'id', h.profile_id, 'name', left(trim(h.name), 60))), '[]') into v_here
    from generate_series(v_from, p_week + 6, interval '1 day') g, private.schedule_here(g::date) h
   where h.profile_id is not null and not h.arriving and not private.schedule_is_off(g::date, h.profile_id, h.name);

  -- Nobody on it on a day they can't: away since, or their first day after all
  delete from public.schedule_slots s using public.schedule_duties x
   where x.id = s.duty_id and p_week >= x.weekly_from and s.week_start = p_week and s.day >= v_from and s.profile_id is not null
     and not exists (select 1 from jsonb_to_recordset(v_here) h(day date, id uuid) where h.day = s.day and h.id = s.profile_id)
     and (s.source <> 'hand' or private.schedule_is_off(s.day, s.profile_id, s.name) or not exists (select 1 from private.schedule_here(s.day) h where h.profile_id = s.profile_id));

  -- Regulars and who signed up, on all jobs before anyone is picked: it counts for who has one already
  insert into public.schedule_slots (day, week_start, duty_id, profile_id, name, source)
  select g::date, p_week, x.id, r.profile_id, trim(r.name), 'regular'
    from public.schedule_duties x join public.schedule_regulars r on r.duty_id = x.id
    cross join generate_series(v_from, p_week + 6, interval '1 day') g
   where x.active and p_week >= x.weekly_from
     and extract(isodow from g)::int = any (x.days) and extract(isodow from g)::int = any (r.days)
     and (r.starts_on is null or r.starts_on <= g::date) and (r.ends_on is null or r.ends_on > g::date)
     and not private.schedule_is_off(g::date, r.profile_id, r.name)
     and (r.profile_id is null or exists (select 1 from jsonb_to_recordset(v_here) h(day date, id uuid) where h.day = g::date and h.id = r.profile_id))
     and not exists (select 1 from public.schedule_slots s where s.day = g::date and s.duty_id = x.id and s.source = 'hand')
  on conflict do nothing;
  get diagnostics v_made = row_count;

  for d in select x.* from public.schedule_duties x where x.active and p_week >= x.weekly_from order by cardinality(x.days) desc, x.sort, x.name loop
    for v_n in 1 .. 20 loop
      -- Days with a place left. A day the team set by hand is theirs
      select array_agg(g::date order by g) into v_need
        from generate_series(v_from, p_week + 6, interval '1 day') g
       where extract(isodow from g)::int = any (d.days)
         and not exists (select 1 from public.schedule_slots s where s.day = g::date and s.duty_id = d.id and s.source = 'hand')
         and (select count(*) from public.schedule_slots s where s.day = g::date and s.duty_id = d.id) < private.schedule_seats(d.id, g::date);
      exit when v_need is null;

      select c.id, c.name, c.days into k
        from (select h.id, max(h.name) as name, array_agg(h.day order by h.day) as days
                from jsonb_to_recordset(v_here) h(day date, id uuid, name text)
               where h.day = any (v_need)
                 and not exists (select 1 from public.schedule_slots s where s.day = h.day and s.duty_id = d.id and (s.profile_id = h.id or lower(s.name) = lower(h.name)))
                 -- someone here on two accounts is picked once
                 and not exists (select 1 from jsonb_to_recordset(v_here) h2(day date, id uuid, name text) where h2.day = h.day and lower(h2.name) = lower(h.name) and h2.id < h.id)
               group by h.id) c
       cross join lateral (
         select (select count(distinct s.duty_id) from public.schedule_slots s join public.schedule_duties x on x.id = s.duty_id
                  where s.week_start = p_week and x.section = 'role' and (s.profile_id = c.id or lower(s.name) = lower(c.name))) as jobs,
                exists (select 1 from public.schedule_slots s where s.week_start = p_week - 7 and s.duty_id = d.id and (s.profile_id = c.id or lower(s.name) = lower(c.name))) as last_week,
                exists (select 1 from jsonb_to_recordset(p_keep) q(duty uuid, profile uuid) where q.duty = d.id and q.profile = c.id)
                  or exists (select 1 from public.schedule_slots s where s.week_start = p_week and s.duty_id = d.id and s.profile_id = c.id and s.source = 'auto') as has_it
       ) w
       where private.schedule_may(c.id, c.days[1], d.section, p_week) or w.has_it
       order by w.has_it desc,
         coalesce((select d.name = any (sp.avoid_duties) from public.schedule_people sp where sp.profile_id = c.id), false),
         coalesce(private.schedule_light(c.id, c.days[1]), false),
         -- nobody gets a second job while someone who is here for most of its days has none, except to vary the jobs: who had
         -- it last week takes another one
         w.jobs + case when 2 * cardinality(c.days) > cardinality(v_need) then 0 else 1 end + case when w.last_week then 1 else 0 end,
         w.last_week, cardinality(c.days) desc,
         -- then who had it, or any job, least in the last two months
         (select count(distinct s.week_start) from public.schedule_slots s where s.duty_id = d.id and s.profile_id = c.id and s.week_start between p_week - 56 and p_week - 7),
         (select count(distinct (s.week_start, s.duty_id)) from public.schedule_slots s join public.schedule_duties x on x.id = s.duty_id
           where x.section = 'role' and s.profile_id = c.id and s.week_start between p_week - 56 and p_week - 7),
         md5(c.id::text || p_week::text || d.id::text)
       limit 1;
      exit when not found;

      insert into public.schedule_slots (day, week_start, duty_id, profile_id, name, source)
      select x, p_week, d.id, k.id, k.name, 'auto' from unnest(k.days) x
      on conflict do nothing;
      v_made := v_made + cardinality(k.days);
    end loop;
  end loop;
  return v_made;
end $$;
revoke all on function private.schedule_week_jobs(date, date, jsonb) from public, anon, authenticated;

-- As in 20270515900000, with the jobs for the week first
do $$
declare
  v_def text := pg_get_functiondef('private.schedule_fill(date, date)'::regprocedure);
  v_cut text;
begin
  if position('schedule_week_jobs' in v_def) > 0 then return; end if;
  foreach v_cut in array array['  v_cover int;', '  -- A cell with a hand slot keeps everything in it', '  for v_day in select g::date from generate_series(v_from, p_week + 6, interval ''1 day'') g loop', 'where active and v_dow = any(days) order by sort, name'] loop
    if (length(v_def) - length(replace(v_def, v_cut, ''))) / length(v_cut) <> 1 then
      raise exception 'private.schedule_fill isn''t the way this change expects: %', v_cut;
    end if;
  end loop;
  v_def := replace(v_def, '  v_cover int;', '  v_cover int;
  v_keep jsonb := ''[]'';');
  v_def := replace(v_def, '  -- A cell with a hand slot keeps everything in it', '  -- Within a week of its start, or when it is published, whoever has a job for the week keeps it
  if v_from > p_week or p_week <= private.community_today() + 7 or exists (select 1 from public.schedule_weeks w where w.week_start = p_week and w.status = ''published'') then
    select coalesce(jsonb_agg(distinct jsonb_build_object(''duty'', s.duty_id, ''profile'', s.profile_id)), ''[]'') into v_keep
      from public.schedule_slots s join public.schedule_duties x on x.id = s.duty_id
     where s.week_start = p_week and s.source = ''auto'' and s.profile_id is not null and p_week >= x.weekly_from;
  end if;
  -- A cell with a hand slot keeps everything in it');
  v_def := replace(v_def, '  for v_day in select g::date from generate_series(v_from, p_week + 6, interval ''1 day'') g loop', '  v_made := private.schedule_week_jobs(p_week, v_from, v_keep);
  for v_day in select g::date from generate_series(v_from, p_week + 6, interval ''1 day'') g loop');
  v_def := replace(v_def, 'where active and v_dow = any(days) order by sort, name', 'where active and v_dow = any(days) and (weekly_from is null or p_week < weekly_from) order by sort, name');
  execute v_def;

  -- The drafts from the first week on: only the jobs, meals and crews stay as they are until the next fill
  delete from public.schedule_slots s using public.schedule_duties x
   where x.id = s.duty_id and s.week_start >= x.weekly_from and s.source = 'auto';
  perform private.schedule_week_jobs(w.week_start, w.week_start) from (select week_start from public.schedule_weeks where week_start >= '2027-01-04' order by week_start) w;
end $$;

create or replace function public.schedule_sign_up(p_duty uuid, p_week date, p_on boolean default true)
 returns integer
 language plpgsql security definer set search_path to ''
as $$
declare
  v_me uuid := (select auth.uid());
  v_today date := private.community_today();
  v_week date := p_week - (extract(isodow from p_week)::int - 1);
  v_from date := greatest(v_week, v_today);
  d public.schedule_duties;
  v_name text;
  v_days date[];
begin
  if v_me is null then raise exception 'Sign in first' using errcode = '28000'; end if;
  if p_duty is null or p_week is null then raise exception 'Which job, and which week?' using errcode = '22023'; end if;
  if v_week + 6 < v_today then raise exception 'That week is over' using errcode = '22023'; end if;
  if v_week > v_today + 7 * 13 then raise exception 'That week is too far ahead' using errcode = '22023'; end if;
  select * into d from public.schedule_duties where id = p_duty and active;
  if d.id is null or d.weekly_from is null or v_week < d.weekly_from then
    raise exception 'This job isn''t for a whole week' using errcode = '22023';
  end if;
  -- Two people tapping at once: one after the other
  perform pg_advisory_xact_lock(hashtextextended('schedule_sign_up' || p_duty || v_week, 0));

  if not p_on then
    if not exists (select 1 from public.schedule_regulars g where g.duty_id = d.id and g.profile_id = v_me and g.signed_up and g.starts_on < v_week + 7 and g.ends_on > v_from) then
      raise exception 'You didn''t sign up for this. To swap it, ask the team' using errcode = '22023';
    end if;
    -- Days already done stay
    delete from public.schedule_regulars g where g.duty_id = d.id and g.profile_id = v_me and g.signed_up and g.starts_on >= v_from and g.starts_on < v_week + 7;
    update public.schedule_regulars g set ends_on = v_from where g.duty_id = d.id and g.profile_id = v_me and g.signed_up and g.starts_on < v_from and g.ends_on > v_from;
    with gone as (delete from public.schedule_slots s where s.duty_id = d.id and s.profile_id = v_me and s.week_start = v_week and s.day >= v_from and s.source = 'regular' returning s.day)
    select coalesce(array_agg(day order by day), '{}') into v_days from gone;
    return cardinality(v_days);
  end if;

  -- The days still open, when they're here, not off, and it isn't their first day
  select coalesce(array_agg(g::date order by g), '{}'), max(h.name) into v_days, v_name
    from generate_series(v_from, v_week + 6, interval '1 day') g
    join lateral (select x.name from private.schedule_here(g::date) x where x.profile_id = v_me and not x.arriving limit 1) h on true
   where extract(isodow from g)::int = any (d.days)
     and not private.schedule_is_off(g::date, v_me, h.name)
     and not exists (select 1 from public.schedule_slots s where s.day = g::date and s.duty_id = d.id and s.profile_id = v_me)
     and (select count(*) from public.schedule_slots s where s.day = g::date and s.duty_id = d.id) < private.schedule_seats(d.id, g::date);
  if cardinality(v_days) = 0 then
    if not exists (select 1 from generate_series(v_from, v_week + 6, interval '1 day') g, private.schedule_here(g::date) x where x.profile_id = v_me and not x.arriving) then
      raise exception 'You''re not here that week' using errcode = '22023';
    end if;
    raise exception 'Nothing is open on this job on the days you''re here' using errcode = '22023';
  end if;

  insert into public.schedule_weeks (week_start) values (v_week) on conflict (week_start) do nothing;
  insert into public.schedule_regulars (duty_id, profile_id, name, days, starts_on, ends_on, signed_up, updated_by)
  values (d.id, v_me, left(trim(v_name), 60), (select array_agg(extract(isodow from x)::smallint order by x) from unnest(v_days) x), v_from, v_week + 7, true, v_me);
  insert into public.schedule_slots (day, week_start, duty_id, profile_id, name, source, created_by)
  select x, v_week, d.id, v_me, left(trim(v_name), 60), 'regular', v_me from unnest(v_days) x
  on conflict do nothing;
  return cardinality(v_days);
end $$;
revoke all on function public.schedule_sign_up(uuid, date, boolean) from public, anon;
grant execute on function public.schedule_sign_up(uuid, date, boolean) to authenticated;

insert into private.hub_actions (name, fn, about, looks, ask, after, who) values
  ('job_sign_up', 'public.schedule_sign_up', 'the person who writes takes the days still open on a job for a week (p_week is its Monday), such as the chickens or sweeping. p_on false gives it back. Jobs: schedule_duties with weekly_from', false, false, null, 'member')
on conflict (name) do update set fn = excluded.fn, about = excluded.about, looks = excluded.looks, ask = excluded.ask, who = excluded.who;

notify pgrst, 'reload schema';
commit;
