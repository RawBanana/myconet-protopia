-- What holds the place together while people come and go (Roux, 23 and 26 Dec 2026: "the ebb and flow of people coming
-- here and leaving here"; "find the gaps in the … network … that keeps us together … and tighten that up").
--
--   Leaving   Everything someone holds (tasks, bigger tasks, projects, steps, dates, core team roles, circles) is found
--             in one place from ten days before they leave until it's passed on. One tap gives a thing to someone else or
--             puts it back for anyone; everything can be undone. Someone may also keep theirs and help from afar.
--             Turns on the schedule need nothing: the schedule covers whoever isn't here by itself.
--   Arriving  Everyone here sees who comes and goes this week. One person says "I'll welcome them" for each arrival.
--   Asking    What the living brain asks, handovers and stopped jobs reach people on Today and in the bell (ties_now).
--   Running   Every timed job, the messages waiting to go out and the portal's own daily runs are watched. When one stops,
--             admins see it, and the first team number gets one WhatsApp message about it.
--
-- Safe to run again.

begin;
set local lock_timeout = '5s';

-- ── Leaving ──────────────────────────────────────────────────────────────────
-- Everything passed on or put back, so it can be undone
create table if not exists public.handovers (
  id         uuid primary key default gen_random_uuid(),
  kind       text not null check (kind in ('task', 'big_task', 'project', 'step', 'date')),
  ref_id     uuid not null,
  title      text not null,
  from_id    uuid not null references public.user_profiles(id) on delete cascade,
  -- null: put back, for anyone to take
  to_id      uuid references public.user_profiles(id) on delete set null,
  at         timestamptz not null default now(),
  by_id      uuid references public.user_profiles(id) on delete set null,
  undone_at  timestamptz
);
create index if not exists handovers_from on public.handovers (from_id, at desc);
-- "They keep it and help from afar": asked again only after another stay
create table if not exists public.handover_kept (
  profile_id uuid primary key references public.user_profiles(id) on delete cascade,
  at         timestamptz not null default now(),
  by_id      uuid references public.user_profiles(id) on delete set null
);

-- ── Arriving ─────────────────────────────────────────────────────────────────
create table if not exists public.welcomes (
  stay_id    uuid primary key references public.stays(id) on delete cascade,
  profile_id uuid not null references public.user_profiles(id) on delete cascade,
  at         timestamptz not null default now()
);

-- ── Running ──────────────────────────────────────────────────────────────────
create table if not exists public.system_pulse (
  key          text primary key,
  -- What people notice when it stops
  means        text not null,
  -- How long it may be silent
  every        interval not null,
  last_ok      timestamptz not null default now(),
  broken_since timestamptz,
  detail       text,
  told_at      timestamptz
);

-- Nobody reads or writes these tables directly: the functions below decide who sees what
do $$
declare t text;
begin
  foreach t in array array['handovers', 'handover_kept', 'welcomes', 'system_pulse'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant all on public.%I to service_role', t);
  end loop;
  foreach t in array array['handovers', 'handover_kept', 'welcomes'] loop
    perform private.watch_for_portal(t);
  end loop;
end $$;

-- ── Who is leaving, or has left ──────────────────────────────────────────────
-- From ten days before their last day here until four months after. Not someone with another stay booked, a test account,
-- or anyone who keeps theirs. leaves_on is the day they go; gone: that day has passed
create or replace function private.people_leaving()
 returns table (profile_id uuid, leaves_on date, gone boolean)
 language sql stable security definer set search_path to ''
as $$
  with today as (select private.community_today() as d),
  booked as (
    select sp.profile_id, s.check_in, s.check_out from public.stays s join public.stay_people sp on sp.stay_id = s.id
     where sp.profile_id is not null and s.stage in ('confirmed', 'deposit_paid', 'fully_paid', 'arriving', 'on_site', 'left')
       and s.check_out is not null
  ),
  said as (select p.profile_id, p.presence, p.starts_on, p.ends_on from public.presence p),
  here as (select o.profile_id from private.on_site_now() o where o.profile_id is not null),
  -- Their last day: of the stays that have begun, and the team's word
  last as (
    select x.profile_id, max(x.until) as until from (
      select b.profile_id, b.check_out as until from booked b, today where b.check_in <= today.d
      union all
      select s.profile_id, s.ends_on from said s, today where s.presence = 'on_site' and s.starts_on <= today.d and s.ends_on is not null
    ) x group by 1
  )
  select l.profile_id, l.until, l.until <= today.d and not exists (select 1 from here where here.profile_id = l.profile_id)
    from last l cross join today
    left join public.handover_kept k on k.profile_id = l.profile_id
   where l.until between today.d - 120 and today.d + 10
     and (k.profile_id is null or k.at < (l.until - 11)::timestamptz)
     -- here with no last day (the team's word), or coming back within the month: nothing to pass on
     and not exists (select 1 from said s where s.profile_id = l.profile_id
                      and (s.presence = 'test' or (s.presence = 'on_site' and s.ends_on is null)))
     and not exists (select 1 from booked b where b.profile_id = l.profile_id and b.check_out > l.until
                      and b.check_in <= greatest(l.until, today.d) + 30)
$$;
revoke all on function private.people_leaving() from public, anon, authenticated;

-- Everything one person holds. act: can be passed on from the handover page; roles and circles are changed on their own page
create or replace function private.holds(p uuid)
 returns table (kind text, ref_id uuid, title text, href text, act boolean, due date)
 language sql stable security definer set search_path to ''
as $$
  select 'project', i.id, i.title, '/operations?tab=projects', true, i.target_date from public.initiatives i
   where i.lead_user_id = p and i.status in ('planned', 'active')
  union all
  select 'step', b.id, b.title, '/order', true, null from public.brain_steps b where b.lead_id = p and not b.parked
  union all
  select 'date', y.id, y.title, '/calendar/year', true, y.starts_on from public.year_items y
   where y.lead_id = p and y.status <> 'dropped' and coalesce(y.ends_on, private.community_today()) >= private.community_today()
  union all
  select 'big_task', c.id, c.title, '/operations/' || c.id, true, c.deadline::date from public.projects c
   where c.lead_user_id = p and c.status not in ('done', 'paused')
  union all
  select 'task', d.id, d.title, case when d.project_id is null then '/operations?task=' || d.id else '/operations/' || d.project_id || '?task=' || d.id end,
         true, d.due_date from public.deliverables d
   where d.assignee_id = p and d.status in ('backlog', 'in_progress', 'review')
  union all
  select 'role', r.id, r.name || case when x.part = 'lead' then '' else ' (backup)' end, '/circles/core-team', false, null
    from public.core_role_people x join public.core_roles r on r.id = x.role_id where x.profile_id = p
  union all
  select 'circle', null, c.name, '/circles', false, null from public.user_profiles u
    cross join lateral unnest(u.lead_circles) l(slug) join public.circles c on c.slug = l.slug
   where u.id = p and c.archived_at is null
$$;
revoke all on function private.holds(uuid) from public, anon, authenticated;

create or replace function private.first_name(p uuid)
 returns text language sql stable security definer set search_path to ''
as $$ select coalesce(nullif(btrim(u.first_name), ''), u.username, 'Someone') from public.user_profiles u where u.id = p $$;
revoke all on function private.first_name(uuid) from public, anon, authenticated;

-- The handover page: yourself, and for the team everyone who is leaving or left and still holds something
create or replace function public.handover_board()
 returns jsonb language plpgsql stable security definer set search_path to ''
as $$
declare me uuid := (select auth.uid()); team boolean := coalesce((select private.year_team()), false);
begin
  if me is null then return '[]'; end if;
  return (select coalesce(jsonb_agg(jsonb_build_object('id', l.profile_id, 'name', private.first_name(l.profile_id), 'me', l.profile_id = me,
            'leaves_on', l.leaves_on, 'gone', l.gone, 'items', coalesce(h.items, '[]'), 'moved', coalesce(m.moved, '[]')) order by (l.profile_id = me) desc, l.leaves_on desc), '[]')
    from private.people_leaving() l
    left join lateral (select jsonb_agg(jsonb_build_object('kind', x.kind, 'id', x.ref_id, 'title', x.title, 'href', x.href, 'act', x.act, 'due', x.due)
             order by array_position(array['role', 'circle', 'project', 'step', 'date', 'big_task', 'task'], x.kind), x.due nulls last, x.title) as items
           from private.holds(l.profile_id) x) h on true
    left join lateral (select jsonb_agg(jsonb_build_object('log', o.id, 'kind', o.kind, 'title', o.title, 'to', case when o.to_id is not null then private.first_name(o.to_id) end) order by o.at desc) as moved
           from (select * from public.handovers o where o.from_id = l.profile_id and o.undone_at is null and o.at > now() - interval '14 days' order by o.at desc limit 60) o) m on true
   where (team or l.profile_id = me) and (h.items is not null or m.moved is not null));
end $$;

-- Who holds one thing now, and changing it only while that is still so
create or replace function private.handover_set(p_kind text, p_ref uuid, p_from uuid, p_to uuid)
 returns text language plpgsql security definer set search_path to ''
as $$
declare v text;
begin
  if p_kind = 'task' then
    update public.deliverables set assignee_id = p_to where id = p_ref and assignee_id is not distinct from p_from
       and nullif(btrim(assignee_name), '') is null and status <> 'done' returning title into v;
  elsif p_kind = 'big_task' then
    update public.projects set lead_user_id = p_to where id = p_ref and lead_user_id is not distinct from p_from returning title into v;
  elsif p_kind = 'project' then
    update public.initiatives set lead_user_id = p_to where id = p_ref and lead_user_id is not distinct from p_from returning title into v;
  elsif p_kind = 'step' then
    update public.brain_steps set lead_id = p_to where id = p_ref and lead_id is not distinct from p_from returning title into v;
  elsif p_kind = 'date' then
    update public.year_items set lead_id = p_to where id = p_ref and lead_id is not distinct from p_from returning title into v;
  end if;
  return v;
end $$;
revoke all on function private.handover_set(text, uuid, uuid, uuid) from public, anon, authenticated;

-- Passes things on. p_items: [{kind, id}]; p_to null puts them back. The team may for anyone who is leaving, everyone else for themselves
create or replace function public.handover_give(p_from uuid, p_to uuid, p_items jsonb)
 returns int language plpgsql security definer set search_path to ''
as $$
declare me uuid := (select auth.uid()); r record; v text; n int := 0;
begin
  if me is null or not (p_from = me or coalesce((select private.year_team()), false)) then
    raise exception 'Only the team can pass on someone else''s work' using errcode = '42501';
  end if;
  if not exists (select 1 from private.people_leaving() l where l.profile_id = p_from) then
    raise exception 'They aren''t leaving. Change it on the task or the project instead' using errcode = 'P0001';
  end if;
  if p_to is not null and (p_to = p_from or not private.accepted_person(p_to)
      or exists (select 1 from private.people_leaving() l where l.profile_id = p_to and l.gone)) then
    raise exception 'Choose someone who is part of the community now' using errcode = 'P0001';
  end if;
  for r in select distinct x->>'kind' as kind, (x->>'id')::uuid as id from jsonb_array_elements(p_items) x limit 200 loop
    v := private.handover_set(r.kind, r.id, p_from, p_to);
    if v is not null then
      insert into public.handovers (kind, ref_id, title, from_id, to_id, by_id) values (r.kind, r.id, v, p_from, p_to, me);
      n := n + 1;
    end if;
  end loop;
  if n = 0 then raise exception 'Someone already changed this' using errcode = 'P0001'; end if;
  return n;
end $$;

create or replace function public.handover_undo(p_log uuid)
 returns void language plpgsql security definer set search_path to ''
as $$
declare me uuid := (select auth.uid()); h public.handovers;
begin
  select * into h from public.handovers where id = p_log and undone_at is null for update;
  if h.id is null or me is null or not (h.from_id = me or coalesce((select private.year_team()), false)) then
    raise exception 'There is nothing to undo' using errcode = 'P0002';
  end if;
  if private.handover_set(h.kind, h.ref_id, h.to_id, h.from_id) is null then
    raise exception 'Someone changed it since. Change it where it is instead' using errcode = 'P0001';
  end if;
  update public.handovers set undone_at = now() where id = h.id;
end $$;

-- They keep what they hold and help from afar (or not any more)
create or replace function public.handover_keep(p_person uuid, p_keep boolean default true)
 returns void language plpgsql security definer set search_path to ''
as $$
declare me uuid := (select auth.uid());
begin
  if me is null or not (p_person = me or coalesce((select private.year_team()), false)) then
    raise exception 'Only the team can say this for someone else' using errcode = '42501';
  end if;
  if p_keep then
    insert into public.handover_kept (profile_id, by_id) values (p_person, me) on conflict (profile_id) do update set at = now(), by_id = me;
  else
    delete from public.handover_kept where profile_id = p_person;
  end if;
end $$;

-- ── Coming and going ─────────────────────────────────────────────────────────
-- Arrivals from yesterday to a week ahead, and departures from today, one line a stay, first names of adults. For the
-- same people who see who is here (private.accepted_person)
create or replace function private.comings()
 returns table (stay_id uuid, way text, day date, names text, host_id uuid)
 language sql stable security definer set search_path to ''
as $$
  with today as (select private.community_today() as d),
  s as (
    select s.id, s.check_in, s.check_out,
           array_agg(distinct coalesce(nullif(btrim(u.first_name), ''), nullif(btrim(sp.first_name), ''), 'A guest')) filter (where not coalesce(sp.is_child, false)) as who,
           array_agg(sp.profile_id) filter (where sp.profile_id is not null) as ids
      from public.stays s join public.stay_people sp on sp.stay_id = s.id left join public.user_profiles u on u.id = sp.profile_id, today
     where s.stage in ('confirmed', 'deposit_paid', 'fully_paid', 'arriving', 'on_site')
       and (s.check_in between today.d - 1 and today.d + 7 or s.check_out between today.d and today.d + 7)
     group by s.id
    having not coalesce(bool_or(exists (select 1 from public.presence t where t.profile_id = sp.profile_id and t.presence = 'test')), false)
  )
  select s.id, w.way, w.day, array_to_string(s.who, ' and '), wl.profile_id
    from s cross join today cross join lateral (values ('in', s.check_in), ('out', s.check_out)) w(way, day)
    left join public.welcomes wl on wl.stay_id = s.id and w.way = 'in'
   where s.who is not null
     and case w.way when 'in' then w.day between today.d - 1 and today.d + 7 else w.day between today.d and today.d + 7 end
     -- another stay right before or after: moving room, not coming or going
     and not exists (select 1 from public.stays o join public.stay_people op on op.stay_id = o.id
                      where o.id <> s.id and op.profile_id = any (s.ids)
                        and o.stage in ('confirmed', 'deposit_paid', 'fully_paid', 'arriving', 'on_site', 'left')
                        and case w.way when 'in' then o.check_in < w.day and o.check_out >= w.day - 1 else o.check_out > w.day and o.check_in <= w.day + 1 end)
     -- already living here before the stay began
     and not (w.way = 'in' and exists (select 1 from public.presence t where t.profile_id = any (s.ids) and t.presence = 'on_site' and t.starts_on < w.day
                                        and (t.ends_on is null or t.ends_on >= w.day)))
     and not (w.way = 'out' and exists (select 1 from public.presence t where t.profile_id = any (s.ids) and t.presence = 'on_site'
                                         and (t.ends_on is null or t.ends_on > w.day)))
$$;
revoke all on function private.comings() from public, anon, authenticated;

-- "I'll welcome them": the first to say so. Undo is your own; the team can take anyone's off
create or replace function public.welcome_take(p_stay uuid, p_take boolean default true)
 returns void language plpgsql security definer set search_path to ''
as $$
declare me uuid := (select auth.uid()); v uuid;
begin
  if not coalesce(private.accepted_person(me), false) or not exists (select 1 from private.comings() c where c.stay_id = p_stay and c.way = 'in') then
    raise exception 'This arrival isn''t open any more' using errcode = '42501';
  end if;
  if p_take then
    insert into public.welcomes (stay_id, profile_id) values (p_stay, me) on conflict (stay_id) do nothing;
    select profile_id into v from public.welcomes where stay_id = p_stay;
    if v <> me then raise exception '% is already welcoming them', private.first_name(v) using errcode = 'P0001'; end if;
  else
    delete from public.welcomes where stay_id = p_stay and (profile_id = me or coalesce((select private.year_team()), false));
  end if;
end $$;

-- ── Is everything running? ───────────────────────────────────────────────────
-- The longest a job may go without a good run, from its own timetable
create or replace function private.pulse_patience(p_schedule text)
 returns interval language sql immutable set search_path to ''
as $$
  select case
    when p_schedule ~ '^\* \* ' then interval '15 minutes'
    when p_schedule ~ '^(\d+-\d+|\*)/\d+ \* ' then greatest(interval '15 minutes', 4 * make_interval(mins => substring(p_schedule from '/(\d+)')::int))
    when p_schedule ~ '^\d+ \* ' then interval '3 hours'
    when p_schedule ~ '^\d+ \d+ \* \* \*$' then interval '26 hours'
    else interval '8 days' end
$$;

-- What people notice when a job stops, in words
create or replace function private.pulse_means(p_job text)
 returns text language sql immutable set search_path to ''
as $$
  select coalesce((select m from (values
    ('protopia-whatsapp-rules', 'WhatsApp messages aren''t being picked up'),
    ('protopia-whatsapp-captures', 'What the team says on WhatsApp may get lost'),
    ('protopia-whatsapp-team-daily', 'The morning task lists aren''t going out on WhatsApp'),
    ('protopia-whatsapp-team-auto', 'Nobody is asked whether the beds are ready'),
    ('protopia-whatsapp-community-invite', 'Arriving guests don''t get the community link'),
    ('protopia-whatsapp-bed', 'Arriving guests aren''t told their bed'),
    ('protopia-weekly-schedule', 'The next weeks of the schedule aren''t being filled'),
    ('protopia-brain-think', 'The living brain''s numbers are old'),
    ('protopia-brain-daily', 'The living brain didn''t have its daily look'),
    ('protopia-data-gaps', 'Missing facts aren''t being found'),
    ('protopia-data-gaps-next', 'The next question isn''t being sent on WhatsApp'),
    ('protopia-supply-daily', 'Delivery days aren''t being planned ahead'),
    ('protopia-supply-lists', 'New shopping items aren''t put on a delivery'),
    ('myconet-meetings-sweep', 'New meetings aren''t being read'),
    ('myconet-board-review', 'Meeting notes aren''t compared with the board'),
    ('portal-daily', 'Stays aren''t moving on: payment reminders, arrivals and departures'),
    ('portal-invites', 'Calendar invites aren''t going out'),
    ('portal-brain', 'The living brain didn''t have its daily look'),
    ('whatsapp-out', 'WhatsApp messages are stuck and not going out'),
    ('whatsapp-in', 'People write on WhatsApp and nothing picks it up')) v(k, m) where k = p_job), 'The timed job "' || p_job || '" stopped')
$$;

-- The portal's own daily runs say they finished
create or replace function public.pulse_beat(p_key text, p_every_hours int, p_ok boolean default true, p_detail text default null)
 returns void language sql security definer set search_path to ''
as $$
  insert into public.system_pulse as s (key, means, every, last_ok, detail)
  values (left(p_key, 60), private.pulse_means(p_key), make_interval(hours => greatest(p_every_hours, 1)), now(), left(p_detail, 300))
  on conflict (key) do update set last_ok = case when p_ok then now() else s.last_ok end, detail = left(p_detail, 300), every = excluded.every, means = excluded.means
$$;
revoke all on function public.pulse_beat(text, int, boolean, text) from public, anon, authenticated;
grant execute on function public.pulse_beat(text, int, boolean, text) to service_role;

create or replace function private.pulse_check()
 returns int language plpgsql security definer set search_path to ''
as $$
declare
  r record; v_from bigint; v_to text; v_text text; n int; v_hour int;
begin
  -- 1. The database's timed jobs. Two days of runs are some 10,000 rows, read by their key
  select greatest(coalesce(max(runid), 0) - 12000, 0) into v_from from cron.job_run_details;
  for r in
    select j.jobname as key, private.pulse_patience(j.schedule) as every, d.ok, d.said
      from cron.job j left join (
        select x.jobid, max(x.start_time) filter (where x.status = 'succeeded') as ok,
               (array_agg(left(x.return_message, 300) order by x.runid desc) filter (where x.status = 'failed'))[1] as said
          from cron.job_run_details x where x.runid > v_from group by 1) d on d.jobid = j.jobid
     where j.active and j.jobname is not null and j.jobname <> 'protopia-pulse'
  loop
    -- Seen for the first time without a run: its clock starts now
    insert into public.system_pulse (key, means, every, last_ok) values (r.key, private.pulse_means(r.key), r.every, coalesce(r.ok, now())) on conflict (key) do nothing;
    update public.system_pulse set means = private.pulse_means(r.key), every = r.every, last_ok = greatest(last_ok, r.ok), detail = r.said where key = r.key;
  end loop;
  -- A job someone took away or switched off isn't watched any more
  delete from public.system_pulse s where s.key !~ '^(portal|whatsapp)-' and not exists (select 1 from cron.job j where j.jobname = s.key and j.active);

  -- 2. WhatsApp messages waiting more than ten minutes: to go out, or to be picked up by the assistant
  for r in
    select 'whatsapp-out' as key, (select count(*) from public.whatsapp_messages m where m.direction = 'outbound' and m.status = 'queued'
                                      and m.created_at between now() - interval '1 day' and now() - interval '10 minutes') as stuck
    union all
    select 'whatsapp-in', (select count(*) from public.whatsapp_auto_queue q where q.checked_at is null
                                      and q.queued_at between now() - interval '1 day' and now() - interval '10 minutes')
  loop
    insert into public.system_pulse as s (key, means, every) values (r.key, private.pulse_means(r.key), interval '15 minutes')
    on conflict (key) do update set last_ok = case when r.stuck = 0 then now() else s.last_ok end, means = excluded.means,
      detail = case when r.stuck > 0 then r.stuck || ' waiting' end;
  end loop;

  -- 3. Stopped, or going again
  update public.system_pulse set broken_since = null where broken_since is not null and now() - last_ok <= every;
  update public.system_pulse set broken_since = last_ok where broken_since is null and now() - last_ok > every;

  -- 4. One WhatsApp message to the team's first number for what's new, by day, at most once a day for the same thing.
  -- What breaks within six hours of the last message waits and goes in the next one, so never more than three a day
  v_hour := extract(hour from now() at time zone coalesce((select timezone from public.whatsapp_team_settings where id), 'America/Costa_Rica'));
  select count(*), string_agg(means, '. ' order by key) into n, v_text from public.system_pulse
   where broken_since is not null and (told_at is null or (told_at < broken_since and told_at < now() - interval '1 day'));
  if n > 0 and v_hour between 7 and 20 and not exists (select 1 from public.system_pulse where told_at > now() - interval '6 hours') then
    begin
      select regexp_replace(s.handoff_numbers->'admin'->>0, '\D', '', 'g') into v_to from public.whatsapp_ai_settings s where s.id;
      if v_to is not null and private.whatsapp_team_may_send(v_to) then
        v_text := left('The portal needs a look. ' || v_text || '. Today in the portal says since when.', 900);
        perform private.whatsapp_team_queue(gen_random_uuid(), v_to, v_text, 'protopia_team_alert', 'en', array[v_text]);
      end if;
    exception when others then raise warning 'pulse: %', sqlerrm;
    end;
    update public.system_pulse set told_at = now() where broken_since is not null and (told_at is null or (told_at < broken_since and told_at < now() - interval '1 day'));
  end if;
  return (select count(*) from public.system_pulse where broken_since is not null);
end $$;
revoke all on function private.pulse_check(), private.pulse_patience(text), private.pulse_means(text) from public, anon, authenticated;
select cron.schedule('protopia-pulse', '4-59/10 * * * *', 'select private.pulse_check()');

-- ── All of it for one person, for Today and the bell. A rule's number stays open until it's better, so only the brain's
-- own suggestions count as asks ─────────────────────────
create or replace function public.ties_now()
 returns jsonb language plpgsql stable security definer set search_path to ''
as $$
declare me uuid := (select auth.uid()); team boolean := coalesce((select private.year_team()), false); adm boolean := coalesce((select private.my_role()) = 'admin', false);
begin
  if me is null then return '{}'; end if;
  return jsonb_build_object(
    'comings', case when private.accepted_person(me) then (select coalesce(jsonb_agg(jsonb_build_object('stay', c.stay_id, 'way', c.way, 'day', c.day, 'names', c.names,
                 'host', case when c.host_id is not null then private.first_name(c.host_id) end, 'mine', coalesce(c.host_id = me, false)) order by c.day, c.way, c.names), '[]') from private.comings() c) else '[]' end,
    'leaving', (select coalesce(jsonb_agg(jsonb_build_object('id', l.profile_id, 'name', private.first_name(l.profile_id), 'me', l.profile_id = me, 'leaves_on', l.leaves_on, 'gone', l.gone, 'n', h.n) order by l.leaves_on desc), '[]')
                  from private.people_leaving() l cross join lateral (select count(*) as n from private.holds(l.profile_id)) h
                 where h.n > 0 and (team or l.profile_id = me)),
    'asks', case when team then (select count(*) from public.brain_signals where status = 'open' and source <> 'rule') else 0 end,
    'broken', case when adm then (select coalesce(jsonb_agg(jsonb_build_object('key', p.key, 'means', p.means, 'since', p.broken_since) order by p.broken_since), '[]')
                 from public.system_pulse p where p.broken_since is not null) else '[]' end);
end $$;

revoke all on function public.handover_board(), public.handover_give(uuid, uuid, jsonb), public.handover_undo(uuid), public.handover_keep(uuid, boolean),
  public.welcome_take(uuid, boolean), public.ties_now() from public, anon;
grant execute on function public.handover_board(), public.handover_give(uuid, uuid, jsonb), public.handover_undo(uuid), public.handover_keep(uuid, boolean),
  public.welcome_take(uuid, boolean), public.ties_now() to authenticated;

-- ── The living brain counts it ───────────────────────────────────────────────
create or replace function private.brain_measure_held_by_gone()
 returns numeric language sql stable security definer set search_path to ''
as $$ select count(*) from private.people_leaving() l cross join lateral private.holds(l.profile_id) h where l.gone $$;
create or replace function private.brain_measure_arrivals_no_host()
 returns numeric language sql stable security definer set search_path to ''
as $$ select count(*) from private.comings() c where c.way = 'in' and c.host_id is null and c.day between private.community_today() and private.community_today() + 3 $$;
create or replace function private.brain_measure_jobs_stopped()
 returns numeric language sql stable security definer set search_path to ''
as $$ select count(*) from public.system_pulse where broken_since is not null $$;
revoke all on function private.brain_measure_held_by_gone(), private.brain_measure_arrivals_no_host(), private.brain_measure_jobs_stopped() from public, anon, authenticated;

insert into public.brain_measures (key, label, unit, better, admin_only, link, sort, hint) values
  ('held_by_gone',     'Work still with people who left', '', 'down', false, '/handover',  96, 'Tasks, projects, roles and dates whose person has gone home.'),
  ('arrivals_no_host', 'Arrivals nobody welcomes yet',    '', 'down', false, '/dashboard', 35, 'Arriving in the next three days, with nobody who said "I''ll welcome them".'),
  ('jobs_stopped',     'Parts of the portal that stopped','', 'down', true,  '/dashboard', 200, 'Timed jobs and messages that should have run and didn''t.')
on conflict (key) do update set label = excluded.label, unit = excluded.unit, better = excluded.better, admin_only = excluded.admin_only,
  link = excluded.link, sort = excluded.sort, hint = excluded.hint;
insert into public.brain_rules (key, measure, op, threshold, title, why, action) values
  ('held_by_gone', 'held_by_gone', '>=', 1, 'Things still with people who left: {value}',
   'Nobody moves them until someone who is here has them.', '{"kind":"link","href":"/handover","label":"Pass them on"}')
on conflict (key) do nothing;

commit;

select private.pulse_check();
notify pgrst, 'reload schema';
