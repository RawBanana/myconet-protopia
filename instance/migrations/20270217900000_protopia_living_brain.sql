-- Protopia: the living brain (Roux, 22 Dec 2026: "it's an order of events rather than a program. What do we do to get
-- here, then to get there"; "build out the living brain so that it evolves and learns how Protopia runs").
--
--   brain_steps      the order of events towards the vision, one after another. A step can hold a project
--   brain_checks     what has to be true for a step: a live number ("beds filled" at least 60) or something ticked by hand
--   brain_measures   the numbers the brain can read, in words; private.brain_value(key) reads one from the portal's own data
--   brain_readings   each number once a day, so the brain knows what changed
--   brain_rules      what the brain watches for. Editable. A "No" makes a rule wait longer each time; a "Yes" resets it
--   brain_signals    what it noticed and proposes. Nothing happens until someone says yes; a yes can be undone
--   brain_notes      what people told it, sorted into facts, decisions, lessons, risks, ideas and questions
--
-- How it learns: every hour private.brain_think() reads the numbers, closes proposals that no longer hold and raises new
-- ones. Two weeks after a yes it compares the number then and now, and keeps the result as a lesson.
-- Once a day it asks the portal (/api/brain/sweep) to read the new notes and meetings with AI.
--
-- Who: the team (private.year_team(): admins, circle and task leads, the hospitality lead). Money: admins only.
-- The page: /brain. Safe to run again.

begin;

-- ── The order of events ──────────────────────────────────────────────────────
create table if not exists public.brain_steps (
  id             uuid primary key default gen_random_uuid(),
  sort           int not null default 1000,
  title          text not null check (length(btrim(title)) between 1 and 120),
  why            text check (length(why) <= 600),
  -- What becomes possible once this is true
  unlocks        text check (length(unlocks) <= 300),
  lead_id        uuid references public.user_profiles(id) on delete set null,
  -- "Project" on screen
  initiative_id  uuid references public.initiatives(id) on delete set null,
  parked         boolean not null default false,
  created_at     timestamptz not null default now(),
  created_by     uuid default auth.uid() references public.user_profiles(id) on delete set null,
  updated_at     timestamptz not null default now(),
  updated_by     uuid references public.user_profiles(id) on delete set null
);
create table if not exists public.brain_measures (
  key         text primary key check (key ~ '^[a-z0-9_]{2,40}$'),
  label       text not null check (length(label) between 1 and 80),
  unit        text not null default '' check (length(unit) <= 12),
  hint        text check (length(hint) <= 300),
  better      text not null default 'up' check (better in ('up', 'down')),
  admin_only  boolean not null default false,
  link        text check (link ~ '^/'),
  sort        int not null default 100
);
create table if not exists public.brain_checks (
  id        uuid primary key default gen_random_uuid(),
  step_id   uuid not null references public.brain_steps(id) on delete cascade,
  label     text not null check (length(btrim(label)) between 1 and 160),
  measure   text references public.brain_measures(key) on update cascade on delete cascade,
  op        text not null default '>=' check (op in ('>=', '<=')),
  target    numeric,
  -- For a check ticked by hand
  done_at   timestamptz,
  done_by   uuid references public.user_profiles(id) on delete set null,
  sort      int not null default 100,
  check ((measure is null) = (target is null)),
  check (measure is null or done_at is null)
);
create index if not exists brain_checks_step on public.brain_checks (step_id);
create table if not exists public.brain_readings (
  day      date not null,
  measure  text not null references public.brain_measures(key) on update cascade on delete cascade,
  value    numeric not null,
  primary key (measure, day)
);

-- ── What it was told, and what it noticed ────────────────────────────────────
create table if not exists public.brain_notes (
  id          uuid primary key default gen_random_uuid(),
  body        text not null check (length(btrim(body)) between 1 and 12000),
  -- told: as someone said it, not sorted yet (sorted_at) or already taken apart into the notes under it
  kind        text not null default 'told' check (kind in ('told', 'fact', 'decision', 'lesson', 'risk', 'idea', 'question')),
  status      text not null default 'kept' check (status in ('kept', 'dropped')),
  source      text not null default 'person' check (source in ('person', 'talk', 'meeting', 'brain')),
  parent_id   uuid references public.brain_notes(id) on delete cascade,
  step_id     uuid references public.brain_steps(id) on delete set null,
  sorted_at   timestamptz,
  created_at  timestamptz not null default now(),
  created_by  uuid default auth.uid() references public.user_profiles(id) on delete set null,
  updated_at  timestamptz not null default now()
);
create index if not exists brain_notes_recent on public.brain_notes (created_at desc);
create table if not exists public.brain_rules (
  key         text primary key check (key ~ '^[a-z0-9_]{2,40}$'),
  measure     text not null references public.brain_measures(key) on update cascade on delete cascade,
  op          text not null check (op in ('>=', '<=')),
  threshold   numeric not null,
  -- {value} is the number now
  title       text not null check (length(title) between 1 and 160),
  why         text check (length(why) <= 600),
  -- { "kind": "task", "title": …, "circle": …, "notes": … } | { "kind": "duty", … } | { "kind": "link", "href": … }
  action      jsonb not null check (action->>'kind' in ('task', 'duty', 'step', 'note', 'link')),
  is_on       boolean not null default true,
  said_yes    int not null default 0,
  said_no     int not null default 0,
  -- "No"s since the last yes: each one doubles the wait
  no_streak   int not null default 0,
  quiet_until timestamptz,
  updated_at  timestamptz not null default now(),
  updated_by  uuid references public.user_profiles(id) on delete set null
);
create table if not exists public.brain_signals (
  id          uuid primary key default gen_random_uuid(),
  rule_key    text references public.brain_rules(key) on update cascade on delete set null,
  source      text not null default 'rule' check (source in ('rule', 'ai', 'talk')),
  title       text not null check (length(btrim(title)) between 1 and 200),
  why         text check (length(why) <= 800),
  action      jsonb not null check (action->>'kind' in ('task', 'duty', 'step', 'note', 'link')),
  status      text not null default 'open' check (status in ('open', 'yes', 'no', 'cleared')),
  measure     text references public.brain_measures(key) on update cascade on delete set null,
  value_then  numeric,
  created_at  timestamptz not null default now(),
  decided_at  timestamptz,
  decided_by  uuid references public.user_profiles(id) on delete set null,
  -- What a yes made, so it can be taken back
  made_table  text check (made_table in ('deliverables', 'schedule_duties', 'brain_steps', 'brain_notes')),
  made_id     uuid,
  -- When the brain compared the number after a yes, and the lesson it kept
  learned_at  timestamptz
);
create unique index if not exists brain_signals_one_open on public.brain_signals (rule_key) where status = 'open';
create index if not exists brain_signals_recent on public.brain_signals (created_at desc);

create or replace function private.brain_touch()
 returns trigger language plpgsql set search_path to ''
as $$ begin new.updated_at := now(); return new; end $$;
create or replace function private.brain_touch_by()
 returns trigger language plpgsql set search_path to ''
as $$ begin new.updated_at := now(); new.updated_by := coalesce((select auth.uid()), new.updated_by); return new; end $$;
drop trigger if exists brain_steps_touch on public.brain_steps;
create trigger brain_steps_touch before update on public.brain_steps for each row execute function private.brain_touch_by();
drop trigger if exists brain_notes_touch on public.brain_notes;
create trigger brain_notes_touch before update on public.brain_notes for each row execute function private.brain_touch();

-- ── Who may do what ──────────────────────────────────────────────────────────
do $$
declare t text;
begin
  foreach t in array array['brain_steps', 'brain_measures', 'brain_checks', 'brain_readings', 'brain_notes', 'brain_rules', 'brain_signals'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant select on public.%I to authenticated', t);
    execute format('grant all on public.%I to service_role', t);
    execute format('drop policy if exists "brain: the team reads" on public.%I', t);
  end loop;
  foreach t in array array['brain_steps', 'brain_checks', 'brain_notes', 'brain_rules', 'brain_signals'] loop
    execute format('create policy "brain: the team reads" on public.%I for select to authenticated using ((select private.year_team()))', t);
  end loop;
  -- The team builds the order of events and the notes; signals change only through brain_decide and brain_undo
  foreach t in array array['brain_steps', 'brain_checks', 'brain_notes'] loop
    execute format('grant insert, update, delete on public.%I to authenticated', t);
    execute format('drop policy if exists "brain: the team changes" on public.%I', t);
    execute format('create policy "brain: the team changes" on public.%I for all to authenticated using ((select private.year_team())) with check ((select private.year_team()))', t);
  end loop;
end $$;
-- Money and other admin numbers stay with admins, in the readings too
create policy "brain: the team reads" on public.brain_measures for select to authenticated
  using ((select private.year_team()) and (not admin_only or (select private.my_role()) = 'admin'));
create policy "brain: the team reads" on public.brain_readings for select to authenticated
  -- Only readings of measures this person may read: brain_measures' own policy leaves out the admins' ones
  using ((select private.year_team()) and measure in (select m.key from public.brain_measures m));
grant update on public.brain_rules to authenticated;
drop policy if exists "brain: admins change what it watches" on public.brain_rules;
create policy "brain: admins change what it watches" on public.brain_rules for update to authenticated
  using ((select private.my_role()) = 'admin') with check ((select private.my_role()) = 'admin');

-- ── The numbers ──────────────────────────────────────────────────────────────
-- One number from the portal's own data, or null when it can't be read (a module that isn't there yet)
create or replace function private.brain_value(p_key text)
 returns numeric language plpgsql stable security definer set search_path to ''
as $$
declare
  today date := private.community_today();
  v numeric;
  -- Stays that hold a place
  booked constant text[] := array['confirmed', 'deposit_paid', 'fully_paid', 'arriving', 'on_site'];
begin
  case p_key
    when 'people_on_site' then
      select count(*) into v from private.on_site_on(today);
    when 'beds_filled_30' then
      with item as (select id from public.booking_items where category = 'accommodation' and is_active and not ('campsite' = any (coalesce(tags, '{}')))),
      held as (
        select s.item_id, s.check_in as a, s.check_out as z from public.stays s where s.item_id is not null and s.stage = any (booked)
        union all
        select b.item_id, private.booking_day(b.starts_at), private.booking_day(b.ends_at) from public.bookings b
         where b.status = 'confirmed' and not exists (select 1 from public.stays s where s.booking_id = b.id)
      )
      select round(100.0 * count(distinct (held.item_id, n.d)) / nullif((select count(*) from item) * 30, 0)) into v
        from (select today + g as d from generate_series(0, 29) g) n
        join held on held.a <= n.d and held.z > n.d and held.item_id in (select id from item);
    when 'arrivals_30' then
      select count(*) into v from public.stays where stage = any (booked) and check_in between today and today + 30;
    when 'camping_places' then
      select count(*) into v from public.booking_items where category = 'accommodation' and is_active and name ilike '%camp%';
    when 'requests_waiting' then
      select count(*) into v from public.stays where stage in ('new', 'lead') and stage_changed_at < now() - interval '2 days';
    when 'rota_covered_7' then
      with need as (
        select n.d, u.id, u.per_day from (select today + g as d from generate_series(0, 6) g) n
          join public.schedule_duties u on u.active and u.auto_fill and extract(isodow from n.d)::int = any (u.days)
      )
      select round(100.0 * sum(least(need.per_day, (select count(*) from public.schedule_slots s where s.duty_id = need.id and s.day = need.d)))
                   / nullif(sum(need.per_day), 0)) into v from need;
    when 'crews' then
      select count(*) into v from public.schedule_duties where active and section = 'crew';
    when 'roles_led' then
      select round(100.0 * count(*) filter (where exists (select 1 from public.core_role_people p where p.role_id = r.id and p.part = 'lead'))
                   / nullif(count(*), 0)) into v from public.core_roles r;
    when 'projects_led' then
      select round(100.0 * count(lead_user_id) / nullif(count(*), 0)) into v from public.initiatives where status in ('planned', 'active');
    when 'projects_dated' then
      select round(100.0 * count(target_date) / nullif(count(*), 0)) into v from public.initiatives where status in ('planned', 'active');
    when 'tasks_done_7' then
      select count(*) into v from public.deliverables where status = 'done' and updated_at > now() - interval '7 days';
    when 'tasks_unowned' then
      select count(*) into v from public.deliverables
       where status in ('backlog', 'in_progress', 'review') and assignee_id is null and coalesce(assignee_name, '') = '' and people = '{}';
    when 'tasks_stuck' then
      select count(*) into v from public.deliverables where status = 'in_progress' and updated_at < now() - interval '21 days';
    when 'guest_questions' then
      select count(*) into v from public.whatsapp_ai_questions where status = 'open';
    when 'guest_reply_rate' then
      -- Of the days we wrote to someone in the last two weeks, how often they wrote back within two days
      with ours as (
        select m.contact_phone, date_trunc('day', m.created_at) as d, max(m.created_at) as at from public.whatsapp_messages m
         where m.direction = 'outbound' and m.created_at between now() - interval '16 days' and now() - interval '2 days'
           and not exists (select 1 from public.whatsapp_team_people t where t.phone = regexp_replace(m.contact_phone, '\D', '', 'g'))
         group by 1, 2
      )
      select round(100.0 * count(*) filter (where exists (select 1 from public.whatsapp_messages r
                     where r.contact_phone = ours.contact_phone and r.direction = 'inbound' and r.created_at > ours.at and r.created_at <= ours.at + interval '2 days'))
                   / nullif(count(*), 0)) into v from ours;
    when 'reply_minutes' then
      -- The middle wait between someone's message and our next one, last two weeks
      with asked as (
        select m.contact_phone, m.created_at as at,
               lag(m.direction) over (partition by m.contact_phone order by m.created_at) as before
          from public.whatsapp_messages m where m.created_at > now() - interval '14 days'
      )
      select round((percentile_cont(0.5) within group (order by extract(epoch from o.at - a.at) / 60))::numeric) into v
        from (select asked.*, (select m.direction from public.whatsapp_messages m where m.contact_phone = asked.contact_phone and m.created_at = asked.at limit 1) as direction from asked) a
        cross join lateral (select min(m.created_at) as at from public.whatsapp_messages m
                             where m.contact_phone = a.contact_phone and m.direction = 'outbound' and m.created_at > a.at) o
       where a.direction = 'inbound' and a.before is distinct from 'inbound' and o.at is not null;
    when 'events_unready' then
      select count(*) into v from public.year_items
       where status in ('held', 'confirmed') and starts_on between today and today + 90
         and (people is null or coalesce(btrim(price), '') = '' or (lead_id is null and coalesce(btrim(lead_name), '') = ''));
    when 'programs_ahead' then
      select count(*) into v from public.year_items
       where status in ('held', 'confirmed') and layer <> 'open_space' and ends_on >= today and starts_on <= today + 180;
    when 'money_in_30' then
      -- Only money an admin has checked, in the community's own currency
      select coalesce(sum(amount), 0) into v from public.stay_payments
       where checked_at > now() - interval '30 days' and currency = 'USD';
    -- A measure another part of the portal brings: its own private.brain_measure_<key>()
    else
      if to_regprocedure('private.brain_measure_' || p_key || '()') is null then return null; end if;
      execute format('select private.%I()', 'brain_measure_' || p_key) into v;
  end case;
  return v;
exception when undefined_table or undefined_column or undefined_function then return null;
end $$;
revoke all on function private.brain_value(text) from public, anon, authenticated;

insert into public.brain_measures (key, label, unit, better, admin_only, link, sort, hint) values
  ('people_on_site',   'People on site',              '',    'up',   false, '/schedule',              10, 'Everyone here tonight: stays, room bookings and the team.'),
  ('beds_filled_30',   'Beds filled, next 30 nights', '%',   'up',   false, '/admin/bookings',        20, 'Booked nights out of all the nights every bed and room could be used. Campsites are counted apart.'),
  ('arrivals_30',      'Arrivals, next 30 days',      '',    'up',   false, '/admin/bookings',        30, 'Booked stays that start in the next 30 days.'),
  ('money_in_30',      'Stay payments, last 30 days', 'USD', 'up',   true,  '/admin/bookings',        40, 'Payments for stays an admin has checked. Not the whole income.'),
  ('requests_waiting', 'Requests waiting over 2 days','',    'down', false, '/admin/bookings',        50, 'New stay requests nobody has moved for two days.'),
  ('camping_places',   'Camping places to book',      '',    'up',   false, '/admin/bookings',        60, 'Active places with "camp" in their name.'),
  ('rota_covered_7',   'Rota covered, next 7 days',   '%',   'up',   false, '/schedule',              70, 'Meal and crew seats with a name, out of all the seats.'),
  ('crews',            'Crews on the schedule',       '',    'up',   false, '/schedule',              80, 'Active crews, such as cleaning, farm and building.'),
  ('roles_led',        'Core team roles with a lead', '%',   'up',   false, '/circles/core-team',     90, null),
  ('projects_led',     'Projects with a lead',        '%',   'up',   false, '/operations?tab=projects', 100, 'Planned and active projects.'),
  ('projects_dated',   'Projects with an end date',   '%',   'up',   false, '/operations?tab=projects', 110, 'Planned and active projects.'),
  ('tasks_done_7',     'Tasks finished, last 7 days', '',    'up',   false, '/operations',            120, null),
  ('tasks_unowned',    'Open tasks with nobody',      '',    'down', false, '/operations',            130, null),
  ('tasks_stuck',      'Tasks stuck for 3 weeks',     '',    'down', false, '/operations',            140, 'In progress, and not touched for 21 days.'),
  ('guest_questions',  'Guest questions unanswered',  '',    'down', false, '/admin/whatsapp/ai',     150, 'Questions the WhatsApp assistant couldn''t answer and passed to the team.'),
  ('guest_reply_rate', 'Guests who write back',       '%',   'up',   false, '/admin/inbox',           160, 'On WhatsApp, within two days of our message. Shows whether our messages help people.'),
  ('reply_minutes',    'Our reply time on WhatsApp',  'min', 'down', false, '/admin/inbox',           170, 'The middle wait over the last two weeks.'),
  ('programs_ahead',   'Programs in the next 6 months','',   'up',   false, '/calendar/year',         180, 'Held or confirmed.'),
  ('events_unready',   'Events soon with gaps',       '',    'down', false, '/calendar/year',         190, 'In the next 90 days and missing a lead, a number of people or a price.')
on conflict (key) do update set label = excluded.label, unit = excluded.unit, better = excluded.better, admin_only = excluded.admin_only,
  link = excluded.link, sort = excluded.sort, hint = excluded.hint;

-- What the brain watches. Kept as people left it when this runs again
insert into public.brain_rules (key, measure, op, threshold, title, why, action) values
  ('guest_questions', 'guest_questions', '>=', 5, '{value} guest questions are waiting for an answer',
   'Each answer goes to the guest, and teaches the WhatsApp assistant so it can answer the next person itself.',
   '{"kind":"link","href":"/admin/whatsapp/ai","label":"Answer them"}'),
  ('requests_waiting', 'requests_waiting', '>=', 1, '{value} stay requests have waited more than 2 days',
   'People who hear back quickly are likelier to come.', '{"kind":"link","href":"/admin/bookings","label":"Open Bookings"}'),
  ('beds_empty', 'beds_filled_30', '<=', 50, 'Only {value}% of the beds are filled for the next 30 nights',
   'Filling the space we already have is the quickest way to more income and more hands.',
   '{"kind":"task","title":"Fill the beds for the next 30 nights","circle":"marketing-and-communications","notes":"Post the free beds, write to people who asked before, and check the listings are up to date."}'),
  ('rota_gaps', 'rota_covered_7', '<=', 90, 'The rota is {value}% covered for the next 7 days',
   'Open seats fall on whoever is around. Ask at the next morning meeting.', '{"kind":"link","href":"/schedule","label":"Open Schedule"}'),
  ('projects_no_lead', 'projects_led', '<=', 70, 'Only {value}% of our projects have a lead',
   'A project moves when one person holds it.', '{"kind":"link","href":"/operations?tab=projects","label":"Choose leads"}'),
  ('roles_no_lead', 'roles_led', '<=', 80, 'Only {value}% of the core team roles have a lead',
   'Direction reaches people through the leads.', '{"kind":"link","href":"/circles/core-team","label":"Open Core team"}'),
  ('tasks_unowned', 'tasks_unowned', '>=', 40, '{value} open tasks have nobody on them',
   'Give them a person, park them in Later or delete them.', '{"kind":"link","href":"/operations","label":"Open the board"}'),
  ('tasks_stuck', 'tasks_stuck', '>=', 5, '{value} tasks have been in progress for 3 weeks without a change',
   'They may be done, blocked or forgotten.', '{"kind":"link","href":"/operations","label":"Open the board"}'),
  ('events_unready', 'events_unready', '>=', 1, '{value} events in the next 90 days still have gaps',
   'Each one needs a lead, a number of people and a price before people can say yes.', '{"kind":"link","href":"/calendar/year","label":"Open the year"}'),
  ('slow_replies', 'reply_minutes', '>=', 120, 'Half of the people who write on WhatsApp wait {value} minutes or more',
   'Quick answers keep a conversation going.', '{"kind":"link","href":"/admin/inbox","label":"Open the inbox"}')
on conflict (key) do nothing;

-- ── Thinking: every hour ─────────────────────────────────────────────────────
create or replace function private.brain_think()
 returns void language plpgsql security definer set search_path to ''
as $$
declare
  today date := private.community_today();
  m record; r record; s record;
  v numeric;
begin
  -- 1. Read the numbers. The day's last reading is the one that stays
  for m in select key from public.brain_measures loop
    v := private.brain_value(m.key);
    if v is not null then
      insert into public.brain_readings as b (day, measure, value) values (today, m.key, v)
      on conflict (measure, day) do update set value = excluded.value where b.value is distinct from excluded.value;
    end if;
  end loop;

  -- 2. What it watches for: raise it once, keep its number current, and close it when it no longer holds
  for r in select b.*, x.value from public.brain_rules b join public.brain_readings x on x.measure = b.measure and x.day = today loop
    if r.is_on and (case r.op when '>=' then r.value >= r.threshold else r.value <= r.threshold end) then
      update public.brain_signals set title = replace(r.title, '{value}', trim_scale(r.value)::text), why = r.why, action = r.action
       where rule_key = r.key and status = 'open'
         and (title, why, action) is distinct from (replace(r.title, '{value}', trim_scale(r.value)::text), r.why, r.action);
      if (r.quiet_until is null or r.quiet_until < now())
         and not exists (select 1 from public.brain_signals where rule_key = r.key and status = 'open') then
        insert into public.brain_signals (rule_key, source, title, why, action, measure, value_then)
        values (r.key, 'rule', replace(r.title, '{value}', trim_scale(r.value)::text), r.why, r.action, r.measure, r.value);
      end if;
    else
      update public.brain_signals set status = 'cleared', decided_at = now() where rule_key = r.key and status = 'open';
    end if;
  end loop;

  -- 3. Two weeks after a yes: did the number move? Kept as a lesson. It says what happened, not what caused it
  for s in
    select g.id, g.title, g.decided_at, g.value_then, d.label, d.unit, d.better, x.value from public.brain_signals g
      join public.brain_measures d on d.key = g.measure and not d.admin_only
      join public.brain_readings x on x.measure = g.measure and x.day = today
     where g.status = 'yes' and g.learned_at is null and g.value_then is not null and g.decided_at < now() - interval '14 days'
  loop
    insert into public.brain_notes (body, kind, source, sorted_at, created_by)
    values (format('%s: %s went from %s to %s in the two weeks after we said yes to "%s". %s',
        to_char(today, 'FMDD Mon YYYY'), s.label, trim_scale(s.value_then) || s.unit, trim_scale(s.value) || s.unit, s.title,
        case when s.value = s.value_then then 'No change: try something else.'
             when (s.value > s.value_then) = (s.better = 'up') then 'It got better.' else 'It got worse: look again.' end),
      'lesson', 'brain', now(), null);
    update public.brain_signals set learned_at = now() where id = s.id;
  end loop;
end $$;
revoke all on function private.brain_think() from public, anon, authenticated;

-- Think now, from the page
create or replace function public.brain_think_now()
 returns void language plpgsql security definer set search_path to ''
as $$
begin
  if not (select private.year_team()) then raise exception 'Only the team can do this.' using errcode = '42501'; end if;
  perform private.brain_think();
end $$;
revoke all on function public.brain_think_now() from public, anon;
grant execute on function public.brain_think_now() to authenticated;

-- ── Yes, no and undo ─────────────────────────────────────────────────────────
create or replace function public.brain_decide(p_id uuid, p_yes boolean)
 returns jsonb language plpgsql security definer set search_path to ''
as $$
declare
  me uuid := (select auth.uid());
  g public.brain_signals;
  a jsonb;
  v_table text; v_made uuid;
begin
  if not (select private.year_team()) then raise exception 'Only the team can answer the brain.' using errcode = '42501'; end if;
  select * into g from public.brain_signals where id = p_id for update;
  if g.id is null then raise exception 'That proposal is gone.' using errcode = 'P0002'; end if;
  if g.status <> 'open' then raise exception 'Someone already answered this one.' using errcode = 'P0001'; end if;
  a := g.action;
  if p_yes then
    if a->>'kind' = 'task' then
      insert into public.deliverables (title, notes, circle, initiative_id, status, source, created_by)
      values (left(a->>'title', 200), nullif(a->>'notes', ''),
              (select slug from public.circles where slug = a->>'circle'),
              (select id from public.initiatives where id::text = a->>'project'), 'backlog', 'agent', me)
      returning id into v_made;
      v_table := 'deliverables';
    elsif a->>'kind' = 'duty' then
      if not coalesce((select private.my_role()) = 'admin' or (select private.stays_host()), false) then
        raise exception 'Only admins and the hospitality lead change the schedule.' using errcode = '42501';
      end if;
      -- Never filled automatically: people are put on it by name
      insert into public.schedule_duties (name, section, times, days, per_day, auto_fill, circle, skills, sort, updated_by)
      values (left(a->>'title', 60), 'crew', left(nullif(a->>'times', ''), 60),
              coalesce((select array_agg(d::smallint) from jsonb_array_elements_text(a->'days') d), '{1,2,3,4,5}'),
              coalesce((a->>'per_day')::smallint, 2), false, (select slug from public.circles where slug = a->>'circle'),
              coalesce((select array_agg(x) from jsonb_array_elements_text(a->'skills') x), '{}'), 45, me)
      returning id into v_made;
      v_table := 'schedule_duties';
    elsif a->>'kind' = 'step' then
      insert into public.brain_steps (sort, title, why, created_by)
      values (coalesce((select max(sort) from public.brain_steps), 0) + 10, left(a->>'title', 120), left(nullif(a->>'why', ''), 600), me)
      returning id into v_made;
      v_table := 'brain_steps';
    elsif a->>'kind' = 'note' then
      insert into public.brain_notes (body, kind, source, sorted_at, created_by)
      values (a->>'body', coalesce(nullif(a->>'note_kind', ''), 'fact'), 'brain', now(), me)
      returning id into v_made;
      v_table := 'brain_notes';
    end if;
  end if;
  update public.brain_signals set status = case when p_yes then 'yes' else 'no' end, decided_at = now(), decided_by = me,
         made_table = v_table, made_id = v_made where id = g.id;
  -- A no waits 14 days, then 28, 56 … at most half a year. After a yes it may come back in two weeks if nothing changed
  update public.brain_rules set
      said_yes = said_yes + (p_yes)::int, said_no = said_no + (not p_yes)::int,
      no_streak = case when p_yes then 0 else no_streak + 1 end,
      quiet_until = now() + case when p_yes then interval '14 days' else least(interval '14 days' * power(2, least(no_streak, 4)), interval '182 days') end
    where key = g.rule_key;
  return jsonb_build_object('made', v_table, 'id', v_made);
end $$;

create or replace function public.brain_undo(p_id uuid)
 returns void language plpgsql security definer set search_path to ''
as $$
declare g public.brain_signals; n int;
begin
  if not (select private.year_team()) then raise exception 'Only the team can answer the brain.' using errcode = '42501'; end if;
  select * into g from public.brain_signals where id = p_id for update;
  if g.id is null or g.status not in ('yes', 'no') then raise exception 'There is nothing to undo.' using errcode = 'P0002'; end if;
  if g.made_table = 'schedule_duties' and not coalesce((select private.my_role()) = 'admin' or (select private.stays_host()), false) then
    raise exception 'Only admins and the hospitality lead change the schedule.' using errcode = '42501';
  end if;
  -- Only while nobody has worked on it: what people did since is never thrown away
  if g.made_table = 'deliverables' then
    delete from public.deliverables where id = g.made_id and status = 'backlog' and assignee_id is null and people = '{}';
  elsif g.made_table = 'schedule_duties' then
    delete from public.schedule_duties d where d.id = g.made_id
      and not exists (select 1 from public.schedule_slots s where s.duty_id = d.id) and not exists (select 1 from public.schedule_regulars s where s.duty_id = d.id);
  elsif g.made_table = 'brain_steps' then
    delete from public.brain_steps d where d.id = g.made_id and not exists (select 1 from public.brain_checks c where c.step_id = d.id);
  elsif g.made_table = 'brain_notes' then
    delete from public.brain_notes where id = g.made_id;
  end if;
  get diagnostics n = row_count;
  if g.made_table is not null and n = 0 and (case g.made_table
      when 'deliverables' then exists (select 1 from public.deliverables where id = g.made_id)
      when 'schedule_duties' then exists (select 1 from public.schedule_duties where id = g.made_id)
      when 'brain_steps' then exists (select 1 from public.brain_steps where id = g.made_id) else false end) then
    raise exception 'Someone has already worked on it. Change it where it is instead.' using errcode = 'P0001';
  end if;
  update public.brain_signals set status = 'cleared' where rule_key = g.rule_key and status = 'open';
  update public.brain_signals set status = 'open', decided_at = null, decided_by = null, made_table = null, made_id = null where id = g.id;
  update public.brain_rules set quiet_until = null,
         said_yes = greatest(0, said_yes - (g.status = 'yes')::int), said_no = greatest(0, said_no - (g.status = 'no')::int),
         no_streak = greatest(0, no_streak - (g.status = 'no')::int)
   where key = g.rule_key;
end $$;

-- The order, saved in one go
create or replace function public.brain_order(p_ids uuid[])
 returns void language plpgsql security definer set search_path to ''
as $$
begin
  if not (select private.year_team()) then raise exception 'Only the team can change the order.' using errcode = '42501'; end if;
  update public.brain_steps s set sort = o.n * 10 from unnest(p_ids) with ordinality as o(id, n) where s.id = o.id and s.sort <> o.n * 10;
end $$;

-- The numbers now, and a week ago (or the oldest reading since)
create or replace function public.brain_now()
 returns table (key text, label text, unit text, hint text, better text, link text, value numeric, before numeric, before_day date)
 language sql stable security definer set search_path to ''
as $$
  select m.key, m.label, m.unit, m.hint, m.better, m.link, n.value, w.value, w.day
    from public.brain_measures m
    left join lateral (select r.value, r.day from public.brain_readings r where r.measure = m.key order by r.day desc limit 1) n on true
    left join lateral (select r.value, r.day from public.brain_readings r where r.measure = m.key and r.day < n.day and r.day >= n.day - 7 order by r.day limit 1) w on true
   where (select private.year_team()) and (not m.admin_only or (select private.my_role()) = 'admin')
   order by m.sort
$$;
revoke all on function public.brain_decide(uuid, boolean), public.brain_undo(uuid), public.brain_order(uuid[]), public.brain_now() from public, anon;
grant execute on function public.brain_decide(uuid, boolean), public.brain_undo(uuid), public.brain_order(uuid[]), public.brain_now() to authenticated;

-- ── Every hour, and once a day with AI ───────────────────────────────────────
-- The AI part runs in the portal (/api/brain/sweep), called with the meeting agent's address and key from Vault. Until
-- the page is live there, the call answers 404 and nothing else happens
create or replace function private.brain_daily()
 returns void language plpgsql security definer set search_path to ''
as $$
declare v_url text; v_key text;
begin
  select decrypted_secret into v_url from vault.decrypted_secrets where name = 'myconet_url';
  select decrypted_secret into v_key from vault.decrypted_secrets where name = 'meetings_sweep_secret';
  if v_url is null or v_key is null then return; end if;
  perform net.http_post(
    url := rtrim(v_url, '/') || '/api/brain/sweep',
    headers := jsonb_build_object('content-type', 'application/json', 'x-sweep-key', v_key),
    body := '{}'::jsonb, timeout_milliseconds := 180000);
end $$;
revoke all on function private.brain_daily() from public, anon, authenticated;
select cron.schedule('protopia-brain-think', '7 * * * *', 'select private.brain_think()');
-- 05:20 in Costa Rica
select cron.schedule('protopia-brain-daily', '20 11 * * *', 'select private.brain_daily()');

-- Pages open on /brain update by themselves (20270218900000_protopia_live_updates.sql). Readings are left out: they
-- change every hour for every number
do $$
declare t text;
begin
  if to_regprocedure('private.watch_for_portal(text)') is not null then
    foreach t in array array['brain_steps', 'brain_checks', 'brain_notes', 'brain_rules', 'brain_signals'] loop
      perform private.watch_for_portal(t);
    end loop;
  end if;
end $$;

commit;

select private.brain_think();
notify pgrst, 'reload schema';
