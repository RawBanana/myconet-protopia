-- Protopia: traffic lights (Roux, 29 Dec 2026): the main numbers as green, amber and red, by part and by circle, each one
-- opening down to what is behind it.
--
--   brain_lights       what is on the board: which number, from where it's green and from where amber, whose circles it is.
--                      counted  a number the living brain counts every hour (brain_measures)
--                      number   nobody can count it yet: the team types it in, and until then it says "Not measured yet"
--                      tick     something that has to happen every so often: green while someone ticked it in time
--                      circle   counted for each circle apart (late, nobody on it, stuck, a lead)
--   brain_light_marks  the numbers typed in and the ticks, one a day
--
-- The limits are suggestions until someone changes or keeps them (suggested). Who: the team (private.year_team());
-- admin_only ones stay with admins. The page: /lights. Needs 20270217900000 (the living brain). Safe to run again.

begin;

create table if not exists public.brain_lights (
  key         text primary key default 'own_' || replace(gen_random_uuid()::text, '-', '') check (key ~ '^[a-z0-9_]{2,40}$'),
  how         text not null check (how in ('counted', 'number', 'tick', 'circle')),
  measure     text unique references public.brain_measures(key) on update cascade on delete cascade,
  part        text not null check (part in ('incubator', 'stays', 'daily', 'work', 'people', 'year', 'money', 'portal')),
  circles     text[] not null default '{}',
  -- Empty for a counted number: its own name and hint are used
  label       text check (length(btrim(label)) between 1 and 80),
  hint        text check (length(hint) <= 300),
  unit        text not null default '' check (length(unit) <= 12),
  better      text not null default 'up' check (better in ('up', 'down')),
  green       numeric,
  amber       numeric,
  -- A tick is due again after so many days; a number typed in is asked for again after so many
  every_days  int check (every_days between 1 and 400),
  -- Before this day the light is off: it's too early to say
  starts_on   date,
  -- One of the few that decide the colour of its part
  main        boolean not null default false,
  admin_only  boolean not null default false,
  suggested   boolean not null default true,
  is_on       boolean not null default true,
  sort        int not null default 1000,
  updated_at  timestamptz not null default now(),
  updated_by  uuid references public.user_profiles(id) on delete set null,
  check ((how = 'counted') = (measure is not null)),
  check (measure is not null or label is not null),
  check (how <> 'tick' or every_days is not null)
);
create table if not exists public.brain_light_marks (
  light    text not null references public.brain_lights(key) on update cascade on delete cascade,
  day      date not null,
  value    numeric,
  note     text check (length(note) <= 300),
  by_id    uuid default auth.uid() references public.user_profiles(id) on delete set null,
  at       timestamptz not null default now(),
  primary key (light, day)
);

-- Whoever sets the limits makes them the team's own
create or replace function private.brain_lights_touch()
 returns trigger language plpgsql set search_path to ''
as $$
begin
  new.updated_at := now();
  if (select auth.uid()) is not null then
    new.updated_by := (select auth.uid());
    if tg_op = 'INSERT' or (new.green, new.amber, new.every_days) is distinct from (old.green, old.amber, old.every_days) then new.suggested := false; end if;
  end if;
  return new;
end $$;
drop trigger if exists brain_lights_touch on public.brain_lights;
create trigger brain_lights_touch before insert or update on public.brain_lights for each row execute function private.brain_lights_touch();
create or replace function private.brain_light_marks_touch()
 returns trigger language plpgsql set search_path to ''
as $$ begin new.at := now(); new.by_id := coalesce((select auth.uid()), new.by_id); return new; end $$;
drop trigger if exists brain_light_marks_touch on public.brain_light_marks;
create trigger brain_light_marks_touch before insert or update on public.brain_light_marks for each row execute function private.brain_light_marks_touch();

alter table public.brain_lights enable row level security;
alter table public.brain_light_marks enable row level security;
revoke all on public.brain_lights, public.brain_light_marks from anon, authenticated;
grant select, insert, update on public.brain_lights to authenticated;
grant select, insert, update, delete on public.brain_light_marks to authenticated;
grant all on public.brain_lights, public.brain_light_marks to service_role;
drop policy if exists "lights: the team reads" on public.brain_lights;
create policy "lights: the team reads" on public.brain_lights for select to authenticated
  using ((select private.year_team()) and (not admin_only or (select private.my_role()) = 'admin'));
drop policy if exists "lights: the team adds" on public.brain_lights;
create policy "lights: the team adds" on public.brain_lights for insert to authenticated
  with check ((select private.year_team()) and (not admin_only or (select private.my_role()) = 'admin'));
drop policy if exists "lights: the team changes" on public.brain_lights;
create policy "lights: the team changes" on public.brain_lights for update to authenticated
  using ((select private.year_team()) and (not admin_only or (select private.my_role()) = 'admin'))
  with check ((select private.year_team()) and (not admin_only or (select private.my_role()) = 'admin'));
-- brain_lights' own policy leaves out the admins' ones
drop policy if exists "light marks: the team" on public.brain_light_marks;
create policy "light marks: the team" on public.brain_light_marks for all to authenticated
  using ((select private.year_team()) and light in (select l.key from public.brain_lights l))
  with check ((select private.year_team()) and light in (select l.key from public.brain_lights l where l.how in ('number', 'tick')));

-- ── Three numbers the brain didn't count yet ─────────────────────────────────
-- Late as the board says it: past its day, and still to do or in progress
create or replace function private.brain_measure_tasks_late()
 returns numeric language sql stable security definer set search_path to ''
as $$ select count(*)::numeric from public.deliverables where status in ('backlog', 'in_progress') and due_date < private.community_today() $$;
create or replace function private.brain_measure_incubator_tasks_late()
 returns numeric language sql stable security definer set search_path to ''
as $$
  select count(*)::numeric from public.deliverables d
   where d.status in ('backlog', 'in_progress') and d.due_date < private.community_today()
     and exists (select 1 from public.initiatives i left join public.projects c on c.id = d.project_id
                  where i.title = 'Incubator month' and i.id in (d.initiative_id, c.initiative_id))
$$;
create or replace function private.brain_measure_incubator_interest()
 returns numeric language sql stable security definer set search_path to ''
as $$ select count(*)::numeric from public.year_interest i join public.year_items y on y.id = i.item_id where y.title = 'Incubator month' $$;
revoke all on function private.brain_measure_tasks_late(), private.brain_measure_incubator_tasks_late(), private.brain_measure_incubator_interest()
  from public, anon, authenticated;
insert into public.brain_measures (key, label, unit, better, admin_only, link, sort, hint) values
  ('tasks_late',           'Late tasks',                             '', 'down', false, '/operations',               135, 'Past their day, and still to do or in progress.'),
  ('incubator_tasks_late', 'Late incubator tasks',                   '', 'down', false, '/operations?tab=projects',  186, 'Tasks of the project “Incubator month” that are past their day.'),
  ('incubator_interest',   'People interested in the incubator month', '', 'up', false, '/calendar/year',            185, 'Everyone who signed up for it.')
on conflict (key) do nothing;

-- ── What's on the board. Kept as people left it when this runs again ─────────
insert into public.brain_lights (key, how, measure, part, circles, label, hint, unit, better, green, amber, every_days, starts_on, main, admin_only, sort)
select v.key, v.how, v.measure, v.part, v.circles::text[], v.label, v.hint, coalesce(v.unit, ''), coalesce(v.better, 'up'), v.green, v.amber, v.every_days, v.starts_on::date, v.main,
       coalesce((select m.admin_only from public.brain_measures m where m.key = v.measure), false), v.sort
  from (values
  -- key, how, measure, part, circles, label, hint, unit, better, green, amber, every_days, starts_on, main, sort
  ('incubator_interest',    'counted', 'incubator_interest',   'incubator', '{incubator,marketing-and-communications}', null, null, null, 'up', 20, 10, null::int, '2027-02-01', true, 10),
  ('incubator_places',      'number', null, 'incubator', '{incubator,hospitality}', 'Places confirmed with a deposit', 'The portal can count this once a booking can be marked as an incubator place.', '', 'up', 8, 5, 14, '2027-02-01', true, 20),
  ('incubator_waiting',     'number', null, 'incubator', '{incubator}', 'Sign-ups waiting over 3 days', 'The portal can count this once a sign-up can be marked as answered.', '', 'down', 0, 2, 7, '2027-01-06', true, 30),
  ('incubator_tasks_late',  'counted', 'incubator_tasks_late', 'incubator', '{incubator}', null, null, null, 'down', 0, 2, null, null, true, 40),
  ('incubator_plans',       'number', null, 'incubator', '{incubator}', 'People with a guide and a written plan', 'Comes from the participants’ own projects, which aren’t built yet.', '%', 'up', 100, 80, 14, '2027-03-02', false, 50),
  ('incubator_checkins',    'number', null, 'incubator', '{incubator}', 'Weekly check-in and hour of help given', 'Of everyone in the incubator, this week.', '%', 'up', 90, 70, 8, '2027-03-05', false, 60),
  ('incubator_working',     'number', null, 'incubator', '{incubator}', 'People with something that works', 'Something that can be used or shown. Everyone by the showing at the end.', '%', 'up', 60, 40, 8, '2027-03-12', false, 70),
  ('incubator_recommend',   'number', null, 'incubator', '{incubator}', 'Would recommend the incubator', 'From the last talk with each person.', '%', 'up', 80, 60, 180, '2027-03-31', false, 80),
  ('incubator_paying',      'number', null, 'incubator', '{incubator}', 'Businesses with a paying customer', 'Asked at the end of June and of September.', '%', 'up', 50, 25, 100, '2027-06-30', false, 90),

  ('beds_filled_30',        'counted', 'beds_filled_30',       'stays', '{hospitality,marketing-and-communications}', null, null, null, 'up', 60, 40, null, null, true, 110),
  ('requests_waiting',      'counted', 'requests_waiting',     'stays', '{hospitality}', null, null, null, 'down', 0, 2, null, null, true, 120),
  ('arrivals_no_host',      'counted', 'arrivals_no_host',     'stays', '{hospitality,space-holding}', null, null, null, 'down', 0, 1, null, null, true, 130),
  ('arrivals_30',           'counted', 'arrivals_30',          'stays', '{hospitality,marketing-and-communications}', null, null, null, 'up', 15, 8, null, null, false, 140),
  ('guest_questions',       'counted', 'guest_questions',      'stays', '{hospitality}', null, null, null, 'down', 3, 8, null, null, false, 150),
  ('reply_minutes',         'counted', 'reply_minutes',        'stays', '{hospitality}', null, null, null, 'down', 60, 120, null, null, false, 160),
  ('guest_reply_rate',      'counted', 'guest_reply_rate',     'stays', '{hospitality,marketing-and-communications}', null, null, null, 'up', 50, 30, null, null, false, 170),
  ('camping_listings',      'counted', 'camping_listings',     'stays', '{marketing-and-communications}', null, null, null, 'up', 10, 4, null, null, false, 180),
  ('camping_enquiries_30',  'counted', 'camping_enquiries_30', 'stays', '{marketing-and-communications,hospitality}', null, null, null, 'up', 10, 4, null, null, false, 190),
  ('camping_nights_30',     'counted', 'camping_nights_30',    'stays', '{hospitality}', null, null, null, 'up', 40, 15, null, null, false, 195),

  ('rota_covered_7',        'counted', 'rota_covered_7',       'daily', '{kitchen,cleaning,space-holding}', null, null, null, 'up', 95, 85, null, null, true, 210),
  ('town_hall',             'tick',    null,                   'daily', '{space-holding,community-management}', 'Town Hall held', 'Every Sunday.', '', 'up', null, null, 7, null, false, 220),
  ('planning_7',            'counted', 'planning_7',           'daily', '{vision-circle}', null, null, null, 'up', 1, 1, null, null, false, 230),
  ('fire_check',            'tick',    null,                   'daily', '{infrastructure}', 'Fire points and smoke alarms checked', 'Extinguishers in place and in date, alarms tested.', '', 'up', null, null, 31, null, false, 240),
  ('first_aid_check',       'tick',    null,                   'daily', '{space-holding,infrastructure}', 'First aid kits checked', 'Complete and in date.', '', 'up', null, null, 31, null, false, 250),

  ('tasks_late',            'counted', 'tasks_late',           'work', '{}', null, null, null, 'down', 5, 15, null, null, true, 310),
  ('tasks_unowned',         'counted', 'tasks_unowned',        'work', '{}', null, null, null, 'down', 20, 40, null, null, true, 320),
  ('projects_led',          'counted', 'projects_led',         'work', '{vision-circle}', null, null, null, 'up', 90, 70, null, null, true, 330),
  ('projects_dated',        'counted', 'projects_dated',       'work', '{vision-circle}', null, null, null, 'up', 80, 50, null, null, false, 340),
  ('tasks_stuck',           'counted', 'tasks_stuck',          'work', '{}', null, null, null, 'down', 5, 10, null, null, false, 350),
  ('tasks_done_7',          'counted', 'tasks_done_7',         'work', '{}', null, null, null, 'up', 15, 8, null, null, false, 360),

  ('roles_led',             'counted', 'roles_led',            'people', '{vision-circle}', null, null, null, 'up', 100, 80, null, null, true, 410),
  ('held_by_gone',          'counted', 'held_by_gone',         'people', '{community-management}', null, null, null, 'down', 0, 5, null, null, true, 420),
  ('roles_uncovered_60',    'counted', 'roles_uncovered_60',   'people', '{vision-circle}', null, null, null, 'down', 0, 1, null, null, false, 430),
  ('roles_backed_up',       'counted', 'roles_backed_up',      'people', '{vision-circle}', null, null, null, 'up', 80, 50, null, null, false, 440),

  ('events_unready',        'counted', 'events_unready',       'year', '{space-holding}', null, null, null, 'down', 0, 1, null, null, true, 510),
  ('programs_ahead',        'counted', 'programs_ahead',       'year', '{vision-circle,space-holding}', null, null, null, 'up', 4, 2, null, null, false, 520),
  ('dates_to_decide',       'counted', 'dates_to_decide',      'year', '{vision-circle}', null, null, null, 'down', 0, 1, null, null, false, 530),

  -- No limits for income: only the team knows what it needs
  ('money_in_30',           'counted', 'money_in_30',          'money', '{financial-circle}', null, null, null, 'up', null, null, null, null, true, 610),
  ('camping_income_30',     'counted', 'camping_income_30',    'money', '{financial-circle}', null, null, null, 'up', null, null, null, null, false, 620),
  ('shopping_priced',       'counted', 'shopping_priced',      'money', '{financial-circle,kitchen}', null, null, null, 'up', 80, 50, null, null, false, 630),

  ('jobs_stopped',          'counted', 'jobs_stopped',         'portal', '{}', null, null, null, 'down', 0, 0, null, null, true, 710),
  ('data_gaps',             'counted', 'data_gaps',            'portal', '{community-management}', null, null, null, 'down', 5, 20, null, null, false, 720),

  -- For each circle apart
  ('circle_led',            'circle', null, 'work', '{}', 'A lead',         'Someone leads this circle.',                       '', 'up',   1, 1, null, null, true, 910),
  ('circle_late',           'circle', null, 'work', '{}', 'Late',           'Tasks past their day, still to do or in progress.', '', 'down', 0, 2, null, null, true, 920),
  ('circle_unowned',        'circle', null, 'work', '{}', 'Unassigned',     'Open tasks without a person.',                     '', 'down', 2, 6, null, null, true, 930),
  ('circle_stuck',          'circle', null, 'work', '{}', 'Stuck',          'In progress, and not touched for 21 days.',        '', 'down', 0, 2, null, null, true, 940)
  ) as v(key, how, measure, part, circles, label, hint, unit, better, green, amber, every_days, starts_on, main, sort)
 where v.measure is null or exists (select 1 from public.brain_measures m where m.key = v.measure)
on conflict do nothing;

-- ── The board, in one read ───────────────────────────────────────────────────
create or replace function public.brain_lights_now()
 returns jsonb language plpgsql stable security definer set search_path to ''
as $$
declare adm boolean := coalesce((select private.my_role()) = 'admin', false); today date := private.community_today();
begin
  if not coalesce((select private.year_team()), false) then return null; end if;
  return jsonb_build_object('today', today,
    'lights', (select coalesce(jsonb_agg(jsonb_build_object(
        'key', l.key, 'how', l.how, 'measure', l.measure, 'part', l.part, 'circles', l.circles, 'label', coalesce(l.label, m.label), 'hint', coalesce(l.hint, m.hint),
        'unit', case when l.measure is null then l.unit else m.unit end, 'better', case when l.measure is null then l.better else m.better end,
        'green', l.green, 'amber', l.amber, 'every_days', l.every_days, 'starts_on', l.starts_on, 'main', l.main, 'admin_only', l.admin_only,
        'suggested', l.suggested, 'is_on', l.is_on, 'link', m.link, 'value', n.value, 'day', n.day, 'before', w.value, 'before_day', w.day) order by l.sort, l.key), '[]')
      from public.brain_lights l left join public.brain_measures m on m.key = l.measure
      -- The last reading, or the last thing typed in or ticked; then the one about a week before
      left join lateral (select * from (select r.value, r.day from public.brain_readings r where r.measure = l.measure
                          union all select k.value, k.day from public.brain_light_marks k where k.light = l.key) x order by x.day desc limit 1) n on true
      left join lateral (select r.value, r.day from public.brain_readings r where r.measure = l.measure and r.day < n.day and r.day >= n.day - 7 order by r.day limit 1) w on true
     where l.how <> 'circle' and (adm or not (l.admin_only or coalesce(m.admin_only, false)))),
    'rules', (select coalesce(jsonb_agg(to_jsonb(l) - 'updated_by' order by l.sort), '[]') from public.brain_lights l where l.how = 'circle'),
    'circles', (select coalesce(jsonb_agg(jsonb_build_object('slug', c.slug, 'name', c.name,
        'circle_led', (select count(*) from public.user_profiles u where c.slug = any (u.lead_circles)),
        'circle_late', coalesce(t.late, 0), 'circle_unowned', coalesce(t.unowned, 0), 'circle_stuck', coalesce(t.stuck, 0)) order by c.sort_order, c.name), '[]')
      from public.circles c left join (
        select d.circle, count(*) filter (where d.status in ('backlog', 'in_progress') and d.due_date < today) as late,
               count(*) filter (where d.status in ('backlog', 'in_progress', 'review') and d.assignee_id is null and coalesce(d.assignee_name, '') = '' and d.people = '{}') as unowned,
               count(*) filter (where d.status = 'in_progress' and d.updated_at < now() - interval '21 days') as stuck
          from public.deliverables d where d.circle is not null group by 1) t on t.circle = c.slug
     where c.archived_at is null));
end $$;

-- What is behind a number, one by one. Runs as the person asking: they see only what they may read anyway
create or replace function public.brain_behind(p_key text, p_today date, p_circle text default null)
 returns table (title text, line text, day date, href text)
 language sql stable security invoker set search_path to ''
as $$
  select * from (
    select d.title, d.circle, d.due_date, '/operations?task=' || d.id from public.deliverables d
     where (p_circle is null or d.circle = p_circle) and case
       when p_key in ('tasks_late', 'circle_late') then d.status in ('backlog', 'in_progress') and d.due_date < p_today
       when p_key = 'incubator_tasks_late' then d.status in ('backlog', 'in_progress') and d.due_date < p_today
         and exists (select 1 from public.initiatives i left join public.projects c on c.id = d.project_id where i.title = 'Incubator month' and i.id in (d.initiative_id, c.initiative_id))
       when p_key in ('tasks_unowned', 'circle_unowned') then d.status in ('backlog', 'in_progress', 'review') and d.assignee_id is null and coalesce(d.assignee_name, '') = '' and d.people = '{}'
       when p_key in ('tasks_stuck', 'circle_stuck') then d.status = 'in_progress' and d.updated_at < now() - interval '21 days'
       when p_key = 'tasks_done_7' then d.status = 'done' and d.updated_at > now() - interval '7 days'
       else false end
    union all
    select i.title, null, i.target_date, '/operations/projects/' || i.id from public.initiatives i
     where i.status in ('planned', 'active') and case p_key when 'projects_led' then i.lead_user_id is null when 'projects_dated' then i.target_date is null else false end
    union all
    select r.name, null, null, '/circles/core-team' from public.core_roles r
     where case p_key when 'roles_led' then not exists (select 1 from public.core_role_people p where p.role_id = r.id and p.part = 'lead')
       when 'roles_backed_up' then (select count(*) from public.core_role_people p where p.role_id = r.id and p.part = 'backup') < r.backups_wanted else false end
    union all
    select y.title, case when p_key = 'events_unready' then 'Still open: ' || concat_ws(', ', case when y.people is null then 'number of people' end,
             case when coalesce(btrim(y.price), '') = '' then 'price' end, case when y.lead_id is null and coalesce(btrim(y.lead_name), '') = '' then 'lead' end) end,
           case when p_key = 'dates_to_decide' then y.decide_by else y.starts_on end, '/calendar/year' from public.year_items y
     where case p_key
       when 'events_unready' then y.status in ('held', 'confirmed') and y.starts_on between p_today and p_today + 90
         and (y.people is null or coalesce(btrim(y.price), '') = '' or (y.lead_id is null and coalesce(btrim(y.lead_name), '') = ''))
       when 'programs_ahead' then y.status in ('held', 'confirmed') and y.layer <> 'open_space' and y.ends_on >= p_today and y.starts_on <= p_today + 180
       when 'dates_to_decide' then y.status in ('idea', 'held') and y.decide_by < p_today else false end
    union all
    select coalesce((select nullif(btrim(p.first_name), '') from public.stay_people p where p.stay_id = s.id and p.is_booker limit 1), 'A guest') || ', ' || s.ref, null, s.check_in, '/admin/stays/' || s.id
      from public.stays s
     where case p_key when 'requests_waiting' then s.stage in ('new', 'lead') and s.stage_changed_at < now() - interval '2 days'
       when 'arrivals_30' then s.stage in ('confirmed', 'deposit_paid', 'fully_paid', 'arriving', 'on_site') and s.check_in between p_today and p_today + 30 else false end
  ) x(title, line, day, href) order by x.day nulls last, x.title limit 60
$$;
revoke all on function public.brain_lights_now(), public.brain_behind(text, date, text) from public, anon;
grant execute on function public.brain_lights_now(), public.brain_behind(text, date, text) to authenticated;
revoke all on function private.brain_lights_touch(), private.brain_light_marks_touch() from public, anon, authenticated;

do $$
begin
  if to_regprocedure('private.watch_for_portal(text)') is not null then
    perform private.watch_for_portal('brain_lights');
    perform private.watch_for_portal('brain_light_marks');
  end if;
end $$;

commit;

select private.brain_think();
notify pgrst, 'reload schema';
