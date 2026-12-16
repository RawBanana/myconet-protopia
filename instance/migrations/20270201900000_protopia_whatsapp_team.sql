-- Protopia: team check-ins on WhatsApp (Admin › WhatsApp › Team). Applied 15 Dec 2026 (Roux's OK).
--
-- The community's WhatsApp number messages team members and updates the portal from their answers:
--   - Each morning, a person who has it turned on gets their top open tasks from the Operations board (tasks assigned
--     to them, highest priority first, then the nearest due date), in English or Spanish.
--   - An admin can send anyone a question ("Vanessa, 3 people arrive tomorrow, are the beds ready?"), optionally about
--     a stay or a task.
--   - Their answer (text, or a voice note the website turns into text) is read by the brain in
--     web/src/modules/whatsapp/team/engine.ts, and public.whatsapp_team_apply() updates the tasks, records answers and
--     logs every change so an admin can undo it.
--
-- Same split as laundry and the AI assistant: the portal queues messages in whatsapp_messages (status 'queued') and
-- the Lovable website sends them and routes a team number's replies here before the booking AI sees them. A morning
-- list goes as plain text while the person's 24-hour window is open, otherwise as the approved template named in
-- whatsapp_team_settings (one line: Meta refuses line breaks in template values). Test mode is respected: while it is
-- on, only numbers in its test list get anything.
--
-- Admins read and change everything from the portal; the website (service role) calls the functions. Safe to run again.

create table if not exists public.whatsapp_team_settings (
  id                boolean primary key default true check (id),
  -- The morning lists go out only when this is on
  daily_on          boolean not null default false,
  timezone          text not null default 'America/Costa_Rica',
  -- 'apply': change the board straight away (logged, undoable). 'confirm': record what they said; an admin applies it
  apply_mode        text not null default 'apply' check (apply_mode in ('apply', 'confirm')),
  -- Used when the 24-hour window is closed. Body {{1}} = first name, {{2}} = the tasks on one line
  template_name     text not null default 'protopia_team_checkin' check (template_name ~ '^[a-z0-9_]{1,200}$'),
  -- How long a list or question still counts as open for reading answers
  open_hours        smallint not null default 36 check (open_hours between 1 and 168),
  updated_at        timestamptz not null default now(),
  updated_by        uuid references auth.users(id) on delete set null
);
insert into public.whatsapp_team_settings (id) values (true) on conflict (id) do nothing;

-- Who is on WhatsApp, at what number and in which language. Members have no phone in their profile, so it lives here.
create table if not exists public.whatsapp_team_people (
  user_id     uuid primary key references public.user_profiles(id) on delete cascade,
  phone       text not null unique check (phone ~ '^[0-9]{6,16}$'),
  language    text not null default 'en' check (language in ('en', 'es')),
  daily_tasks boolean not null default false,
  send_at     time not null default '08:45',
  -- Days of the week, 0 = Sunday (extract(dow))
  days        smallint[] not null default '{1,2,3,4,5}' check (days <@ '{0,1,2,3,4,5,6}'::smallint[]),
  how_many    smallint not null default 5 check (how_many between 1 and 10),
  updated_at  timestamptz not null default now(),
  updated_by  uuid references auth.users(id) on delete set null
);

create table if not exists public.whatsapp_team_asks (
  id             uuid primary key default gen_random_uuid(),
  kind           text not null check (kind in ('daily_tasks', 'question')),
  user_id        uuid references public.user_profiles(id) on delete set null,
  phone          text not null check (phone ~ '^[0-9]{6,16}$'),
  language       text not null default 'en' check (language in ('en', 'es')),
  -- What was sent, as text (the template's values when it went as a template)
  body           text not null check (length(body) <= 4096),
  -- The tasks in the order they were numbered (daily list), or the one task a question is about
  task_ids       uuid[] not null default '{}',
  stay_id        uuid references public.stays(id) on delete set null,
  -- The local day a daily list is for (one per person per day)
  for_date       date,
  status         text not null default 'sent' check (status in ('sent', 'answered', 'closed')),
  -- whatsapp_messages.id of what we sent and of their answer
  message_id     uuid,
  answer         text check (length(answer) <= 4000),
  answer_summary text check (length(answer_summary) <= 500),
  answered_at    timestamptz,
  created_by     uuid references auth.users(id) on delete set null,
  created_at     timestamptz not null default now()
);
create unique index if not exists whatsapp_team_asks_one_list_a_day on public.whatsapp_team_asks (user_id, for_date) where kind = 'daily_tasks';
create index if not exists whatsapp_team_asks_phone on public.whatsapp_team_asks (phone, created_at desc);

-- Every change a reply made, so an admin sees it and can undo it
create table if not exists public.whatsapp_team_changes (
  id              uuid primary key default gen_random_uuid(),
  ask_id          uuid references public.whatsapp_team_asks(id) on delete set null,
  message_id      uuid,
  deliverable_id  uuid references public.deliverables(id) on delete set null,
  field           text not null check (field in ('status', 'due_date', 'progress', 'note', 'new_task')),
  old_value       text,
  new_value       text,
  -- 'applied', or 'proposed' while apply_mode is 'confirm'
  state           text not null default 'applied' check (state in ('applied', 'proposed', 'undone', 'dismissed')),
  created_at      timestamptz not null default now(),
  decided_at      timestamptz,
  decided_by      uuid references auth.users(id) on delete set null
);
create index if not exists whatsapp_team_changes_recent on public.whatsapp_team_changes (created_at desc);

alter table public.whatsapp_team_settings enable row level security;
alter table public.whatsapp_team_people enable row level security;
alter table public.whatsapp_team_asks enable row level security;
alter table public.whatsapp_team_changes enable row level security;

drop policy if exists "admins manage whatsapp team settings" on public.whatsapp_team_settings;
create policy "admins manage whatsapp team settings" on public.whatsapp_team_settings
  for all to authenticated using (public.is_admin()) with check (public.is_admin());
drop policy if exists "admins manage whatsapp team people" on public.whatsapp_team_people;
create policy "admins manage whatsapp team people" on public.whatsapp_team_people
  for all to authenticated using (public.is_admin()) with check (public.is_admin());
drop policy if exists "admins read whatsapp team asks" on public.whatsapp_team_asks;
create policy "admins read whatsapp team asks" on public.whatsapp_team_asks
  for select to authenticated using (public.is_admin());
drop policy if exists "admins read whatsapp team changes" on public.whatsapp_team_changes;
create policy "admins read whatsapp team changes" on public.whatsapp_team_changes
  for select to authenticated using (public.is_admin());

revoke all on public.whatsapp_team_settings, public.whatsapp_team_people, public.whatsapp_team_asks, public.whatsapp_team_changes from anon;
grant all on public.whatsapp_team_settings, public.whatsapp_team_people, public.whatsapp_team_asks, public.whatsapp_team_changes to service_role;

-- ── Helpers ─────────────────────────────────────────────────────────────────────────────────────────────────────

-- Automations may message this number (test mode: only the listed numbers)
create or replace function private.whatsapp_team_may_send(p_phone text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((
    select not s.test_mode or exists (
      select 1 from jsonb_array_elements(s.test_numbers) n
      where regexp_replace(coalesce(n->>'phone', ''), '[^0-9]', '', 'g') = p_phone)
    from public.whatsapp_auto_settings s where s.id), false)
$$;

-- Their 24-hour window is open (an hour kept spare so a slow send doesn't miss it)
create or replace function private.whatsapp_team_window_open(p_phone text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.whatsapp_messages m
    where m.contact_phone in (p_phone, '+' || p_phone)
      and m.direction in ('inbound', 'incoming', 'in', 'received')
      and m.created_at > now() - interval '23 hours')
$$;

-- "Mon 22 Dec" / "lun 22 dic"
create or replace function private.whatsapp_team_date(p_date date, p_lang text)
returns text
language sql
immutable
set search_path = ''
as $$
  select case when p_lang = 'es'
    then (array['dom','lun','mar','mié','jue','vie','sáb'])[extract(dow from p_date)::int + 1] || ' ' || extract(day from p_date)::int || ' ' ||
         (array['ene','feb','mar','abr','may','jun','jul','ago','sep','oct','nov','dic'])[extract(month from p_date)::int]
    else (array['Sun','Mon','Tue','Wed','Thu','Fri','Sat'])[extract(dow from p_date)::int + 1] || ' ' || extract(day from p_date)::int || ' ' ||
         (array['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'])[extract(month from p_date)::int]
  end
$$;

-- A person's top open tasks, in the order they're numbered: priority, then started before not started, then due date
-- (none last; Alban, 15 Dec: due dates are often artificial, so they only break ties), then oldest
create or replace function private.whatsapp_team_top_tasks(p_user uuid, p_limit int)
returns table (id uuid, title text, status text, due_date date, priority text)
language sql
stable
security definer
set search_path = ''
as $$
  select d.id, d.title, d.status, d.due_date, d.priority
  from public.deliverables d
  where d.assignee_id = p_user
    and d.status in ('backlog', 'in_progress', 'review')
    and not coalesce(d.needs_review, false)
  order by case d.priority when 'high' then 0 when 'medium' then 1 when 'low' then 2 else 3 end,
           case d.status when 'in_progress' then 0 when 'review' then 1 else 2 end,
           d.due_date nulls last, d.created_at
  limit greatest(1, least(p_limit, 10))
$$;

-- The message for one person's list; null when they have nothing open
create or replace function private.whatsapp_team_daily_text(p_user uuid, p_lang text, p_limit int, p_one_line boolean)
returns text
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_name text := coalesce((select nullif(trim(first_name), '') from public.user_profiles where id = p_user), '');
  v_lines text[] := '{}';
  v_n int := 0;
  r record;
  v_today date := (now() at time zone coalesce((select timezone from public.whatsapp_team_settings where id), 'America/Costa_Rica'))::date;
begin
  for r in select * from private.whatsapp_team_top_tasks(p_user, p_limit) loop
    v_n := v_n + 1;
    v_lines := v_lines || (v_n || (case when p_one_line then ') ' else '. ' end) || left(regexp_replace(r.title, '\s+', ' ', 'g'), 80) ||
      case when r.status = 'in_progress' or r.due_date is not null then ' (' || concat_ws(', ',
        case when r.status = 'in_progress' then case when p_lang = 'es' then 'en curso' else 'in progress' end end,
        case when r.due_date < v_today then case when p_lang = 'es' then 'atrasada, ' else 'late, ' end else '' end ||
          case when r.due_date is not null then case when p_lang = 'es' then 'para el ' else 'due ' end || private.whatsapp_team_date(r.due_date, p_lang) end
      ) || ')' else '' end);
  end loop;
  if v_n = 0 then return null; end if;
  if p_one_line then return array_to_string(v_lines, ' · '); end if;
  return case when p_lang = 'es'
    then '¡Buenos días' || case when v_name <> '' then ' ' || v_name else '' end || '! Tus ' || v_n || ' tareas principales de hoy:' || chr(10) || chr(10) ||
         array_to_string(v_lines, chr(10)) || chr(10) || chr(10) ||
         'Responde aquí con lo que está hecho o cambió, por texto o nota de voz. Por ejemplo: "1 lista, 3 empezada, 4 para el lunes".'
    else 'Good morning' || case when v_name <> '' then ' ' || v_name else '' end || '! Your top ' || v_n || ' for today:' || chr(10) || chr(10) ||
         array_to_string(v_lines, chr(10)) || chr(10) || chr(10) ||
         'Reply here with what''s done or changed, by text or voice note. For example: "1 done, 3 started, 4 next Monday".'
  end;
end;
$$;

-- Queues one message for the website to send: plain text inside the window, otherwise the template
create or replace function private.whatsapp_team_queue(p_ask uuid, p_phone text, p_text text, p_template text, p_lang text, p_params text[])
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
begin
  if private.whatsapp_team_window_open(p_phone) or p_template is null then
    insert into public.whatsapp_messages (direction, status, source, contact_phone, client_ref, message_type, body)
    values ('outbound', 'queued', 'automation', p_phone, p_ask, 'text', p_text)
    returning id into v_id;
  else
    insert into public.whatsapp_messages (direction, status, source, contact_phone, client_ref, message_type,
      template_name, template_language, template_components, body)
    values ('outbound', 'queued', 'automation', p_phone, p_ask, 'template', p_template, p_lang,
      jsonb_build_array(jsonb_build_object('type', 'body', 'parameters',
        (select coalesce(jsonb_agg(jsonb_build_object('type', 'text', 'text', x)), '[]'::jsonb) from unnest(p_params) x))),
      p_text)
    returning id into v_id;
  end if;
  return v_id;
end;
$$;

-- ── The morning lists ───────────────────────────────────────────────────────────────────────────────────────────

-- Every 5 minutes: anyone whose time has come today (local time) and who hasn't had today's list gets it
create or replace function private.whatsapp_team_daily_sweep()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  s public.whatsapp_team_settings;
  p record;
  v_local timestamp;
  v_text text;
  v_line text;
  v_ask uuid;
  v_sent int := 0;
begin
  select * into s from public.whatsapp_team_settings where id;
  if not found or not s.daily_on then return 0; end if;
  v_local := now() at time zone s.timezone;
  for p in
    select tp.*, coalesce(nullif(trim(up.first_name), ''), '') as first_name
    from public.whatsapp_team_people tp
    join public.user_profiles up on up.id = tp.user_id
    where tp.daily_tasks
      and extract(dow from v_local)::smallint = any (tp.days)
      and v_local::time >= tp.send_at
      -- Not hours late (e.g. after an outage): skip the day rather than send a morning list at night
      and v_local::time < tp.send_at + interval '3 hours'
      and not exists (select 1 from public.whatsapp_team_asks a
                      where a.kind = 'daily_tasks' and a.user_id = tp.user_id and a.for_date = v_local::date)
  loop
    begin
      if not private.whatsapp_team_may_send(p.phone) then continue; end if;
      v_text := private.whatsapp_team_daily_text(p.user_id, p.language, p.how_many, false);
      if v_text is null then continue; end if;
      v_line := private.whatsapp_team_daily_text(p.user_id, p.language, p.how_many, true);
      insert into public.whatsapp_team_asks (kind, user_id, phone, language, body, task_ids, for_date)
      values ('daily_tasks', p.user_id, p.phone, p.language, v_text,
              array(select t.id from private.whatsapp_team_top_tasks(p.user_id, p.how_many) t), v_local::date)
      returning id into v_ask;
      update public.whatsapp_team_asks
         set message_id = private.whatsapp_team_queue(v_ask, p.phone, v_text, s.template_name, p.language,
                                                      array[coalesce(nullif(p.first_name, ''), 'there'), v_line])
       where id = v_ask;
      v_sent := v_sent + 1;
    exception when others then
      raise warning 'whatsapp team daily list for %: %', p.user_id, sqlerrm;
    end;
  end loop;
  return v_sent;
end;
$$;
revoke all on function private.whatsapp_team_daily_sweep() from public, anon, authenticated;

select cron.unschedule('protopia-whatsapp-team-daily') where exists (select 1 from cron.job where jobname = 'protopia-whatsapp-team-daily');
select cron.schedule('protopia-whatsapp-team-daily', '*/5 * * * *', 'select private.whatsapp_team_daily_sweep()');

-- ── Questions from an admin ─────────────────────────────────────────────────────────────────────────────────────

-- Sends a question to someone on the team list. Inside their 24-hour window it goes as text; otherwise as the
-- template (the question as {{2}}), so keep questions to one line.
-- p_by: the admin, when the portal calls with the service role
create or replace function public.whatsapp_team_ask(p_user uuid, p_text text, p_stay uuid default null, p_task uuid default null, p_by uuid default null)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  p public.whatsapp_team_people;
  s public.whatsapp_team_settings;
  v_text text := trim(coalesce(p_text, ''));
  v_ask uuid;
begin
  if not public.is_admin() and coalesce(auth.role(), '') <> 'service_role' then
    raise exception 'Only admins send team questions' using errcode = '42501';
  end if;
  if length(v_text) not between 2 and 1000 then raise exception 'Write a question (up to 1,000 characters).'; end if;
  select * into p from public.whatsapp_team_people where user_id = p_user;
  if not found then raise exception 'Add their WhatsApp number on the Team tab first.'; end if;
  if not private.whatsapp_team_may_send(p.phone) then raise exception 'Test mode is on and their number isn''t on the test list.'; end if;
  select * into s from public.whatsapp_team_settings where id;
  insert into public.whatsapp_team_asks (kind, user_id, phone, language, body, task_ids, stay_id, created_by)
  values ('question', p_user, p.phone, p.language, v_text, case when p_task is null then '{}' else array[p_task] end, p_stay, coalesce(auth.uid(), p_by))
  returning id into v_ask;
  update public.whatsapp_team_asks
     set message_id = private.whatsapp_team_queue(v_ask, p.phone, v_text, s.template_name, p.language,
       array[coalesce((select nullif(trim(first_name), '') from public.user_profiles where id = p_user), 'there'),
             regexp_replace(v_text, '\s+', ' ', 'g')])
   where id = v_ask;
  return v_ask;
end;
$$;
revoke all on function public.whatsapp_team_ask(uuid, text, uuid, uuid, uuid) from public, anon;
grant execute on function public.whatsapp_team_ask(uuid, text, uuid, uuid, uuid) to authenticated, service_role;

-- ── Reading their answer (the website calls these) ──────────────────────────────────────────────────────────────

-- What is open for this number: null when it isn't a team number or nothing is open (then the message goes on to the
-- usual handling). {person, language, tasks_ask_id, tasks:[{id,title,status,due_date,priority}], questions:[{ask_id,text}]}
create or replace function public.whatsapp_team_open_asks(p_phone text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_phone text := regexp_replace(coalesce(p_phone, ''), '[^0-9]', '', 'g');
  p public.whatsapp_team_people;
  v_hours int := coalesce((select open_hours from public.whatsapp_team_settings where id), 36);
  v_list public.whatsapp_team_asks;
begin
  select * into p from public.whatsapp_team_people where phone = v_phone;
  if not found then return null; end if;
  select * into v_list from public.whatsapp_team_asks a
   where a.phone = v_phone and a.kind = 'daily_tasks' and a.status <> 'closed' and a.created_at > now() - make_interval(hours => v_hours)
   order by a.created_at desc limit 1;
  return jsonb_build_object(
    'person', coalesce((select nullif(trim(first_name), '') from public.user_profiles where id = p.user_id), ''),
    'language', p.language,
    'tasks_ask_id', v_list.id,
    'tasks', coalesce((
      select jsonb_agg(jsonb_build_object('id', d.id, 'title', d.title, 'status', d.status, 'due_date', d.due_date, 'priority', d.priority) order by t.n)
      from unnest(v_list.task_ids) with ordinality t(id, n)
      join public.deliverables d on d.id = t.id), '[]'::jsonb),
    'questions', coalesce((
      select jsonb_agg(jsonb_build_object('ask_id', q.id, 'text', q.body) order by q.created_at)
      from (select * from public.whatsapp_team_asks a
             where a.phone = v_phone and a.kind = 'question' and a.status = 'sent' and a.created_at > now() - make_interval(hours => v_hours)
             order by a.created_at desc limit 5) q), '[]'::jsonb),
    'team_number', true);
end;
$$;
revoke all on function public.whatsapp_team_open_asks(text) from public, anon, authenticated;
grant execute on function public.whatsapp_team_open_asks(text) to service_role;

-- Applies what decide() worked out. Only tasks in the open list may change; anything else is ignored.
--   p_changes:   [{task_id, status, due_date, progress (0-100), note}]
--   p_answers:   [{ask_id, answer}]
--   p_new_tasks: [{title, due_date}] → drafts on the board, assigned to them, for a lead to confirm
-- Returns {applied, proposed, answered, new_tasks}
create or replace function public.whatsapp_team_apply(p_phone text, p_message uuid, p_reply text,
  p_changes jsonb default '[]', p_answers jsonb default '[]', p_new_tasks jsonb default '[]')
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_phone text := regexp_replace(coalesce(p_phone, ''), '[^0-9]', '', 'g');
  p public.whatsapp_team_people;
  s public.whatsapp_team_settings;
  v_list public.whatsapp_team_asks;
  v_state text;
  c jsonb;
  d public.deliverables;
  v_name text;
  v_stamp text;
  v_applied int := 0;
  v_proposed int := 0;
  v_answered int := 0;
  v_new int := 0;
  v_status text;
  v_due date;
  v_progress numeric;
  v_note text;
  v_id uuid;
begin
  select * into p from public.whatsapp_team_people where phone = v_phone;
  if not found then raise exception 'Not a team number'; end if;
  select * into s from public.whatsapp_team_settings where id;
  v_state := case when s.apply_mode = 'confirm' then 'proposed' else 'applied' end;
  v_name := coalesce((select nullif(trim(first_name), '') from public.user_profiles where id = p.user_id), 'Team');
  v_stamp := to_char(now() at time zone s.timezone, 'FMDD Mon') || ', ' || v_name || ' on WhatsApp: ';
  select * into v_list from public.whatsapp_team_asks a
   where a.phone = v_phone and a.kind = 'daily_tasks' and a.status <> 'closed' and a.created_at > now() - make_interval(hours => s.open_hours)
   order by a.created_at desc limit 1;

  for c in select * from jsonb_array_elements(coalesce(p_changes, '[]')) loop
    v_id := nullif(c->>'task_id', '')::uuid;
    if v_list.id is null or not (v_id = any (v_list.task_ids)) then continue; end if;
    select * into d from public.deliverables where id = v_id for update;
    if not found then continue; end if;
    v_status := nullif(c->>'status', '');
    if v_status is not null and v_status not in ('backlog', 'in_progress', 'review', 'done') then v_status := null; end if;
    v_due := nullif(c->>'due_date', '')::date;
    v_progress := least(100, greatest(0, nullif(c->>'progress', '')::numeric)) / 100;
    v_note := left(nullif(trim(c->>'note'), ''), 500);
    if v_status is not null and v_status is distinct from d.status then
      insert into public.whatsapp_team_changes (ask_id, message_id, deliverable_id, field, old_value, new_value, state)
      values (v_list.id, p_message, d.id, 'status', d.status, v_status, v_state);
      if v_state = 'applied' then update public.deliverables set status = v_status where id = d.id; end if;
    end if;
    if v_due is not null and v_due is distinct from d.due_date then
      insert into public.whatsapp_team_changes (ask_id, message_id, deliverable_id, field, old_value, new_value, state)
      values (v_list.id, p_message, d.id, 'due_date', d.due_date::text, v_due::text, v_state);
      if v_state = 'applied' then update public.deliverables set due_date = v_due where id = d.id; end if;
    end if;
    if v_progress is not null and v_progress is distinct from d.progress then
      insert into public.whatsapp_team_changes (ask_id, message_id, deliverable_id, field, old_value, new_value, state)
      values (v_list.id, p_message, d.id, 'progress', d.progress::text, v_progress::text, v_state);
      if v_state = 'applied' then update public.deliverables set progress = v_progress where id = d.id; end if;
    end if;
    if v_note is not null then
      insert into public.whatsapp_team_changes (ask_id, message_id, deliverable_id, field, old_value, new_value, state)
      values (v_list.id, p_message, d.id, 'note', d.notes, v_stamp || v_note, v_state);
      if v_state = 'applied' then
        update public.deliverables set notes = concat_ws(chr(10) || chr(10), nullif(notes, ''), v_stamp || v_note) where id = d.id;
      end if;
    end if;
    if v_state = 'applied' then v_applied := v_applied + 1; else v_proposed := v_proposed + 1; end if;
  end loop;

  -- New tasks are always drafts (needs_review): a lead confirms them on the board
  if v_list.id is not null then
    for c in select * from jsonb_array_elements(coalesce(p_new_tasks, '[]')) limit 3 loop
      if length(trim(coalesce(c->>'title', ''))) < 2 then continue; end if;
      insert into public.deliverables (title, status, assignee_id, due_date, source, needs_review, notes, progress)
      values (left(trim(c->>'title'), 200), 'backlog', p.user_id, nullif(c->>'due_date', '')::date, 'agent', true,
              v_stamp || left(coalesce(p_reply, ''), 500), 0)
      returning id into v_id;
      insert into public.whatsapp_team_changes (ask_id, message_id, deliverable_id, field, new_value, state)
      values (v_list.id, p_message, v_id, 'new_task', left(trim(c->>'title'), 200), 'applied');
      v_new := v_new + 1;
    end loop;
  end if;

  for c in select * from jsonb_array_elements(coalesce(p_answers, '[]')) loop
    update public.whatsapp_team_asks
       set status = 'answered', answer = left(p_reply, 4000), answer_summary = left(c->>'answer', 500), answered_at = now()
     where id = nullif(c->>'ask_id', '')::uuid and phone = v_phone and kind = 'question' and status = 'sent';
    if found then v_answered := v_answered + 1; end if;
  end loop;

  -- The list was replied to: keep the latest reply on it (it stays open for more replies until open_hours pass)
  if v_list.id is not null and (v_applied + v_proposed + v_new) > 0 then
    update public.whatsapp_team_asks
       set status = 'answered', answer = left(concat_ws(chr(10) || '---' || chr(10), answer, p_reply), 4000), answered_at = now()
     where id = v_list.id;
  end if;

  return jsonb_build_object('applied', v_applied, 'proposed', v_proposed, 'answered', v_answered, 'new_tasks', v_new);
end;
$$;
revoke all on function public.whatsapp_team_apply(text, uuid, text, jsonb, jsonb, jsonb) from public, anon, authenticated;
grant execute on function public.whatsapp_team_apply(text, uuid, text, jsonb, jsonb, jsonb) to service_role;

-- ── Undo / apply from the portal ────────────────────────────────────────────────────────────────────────────────

-- p_action 'undo' (an applied change goes back to its old value), 'apply' (a proposed one is made), 'dismiss'
create or replace function public.whatsapp_team_decide(p_change uuid, p_action text, p_by uuid default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  c public.whatsapp_team_changes;
  v_value text;
begin
  if not public.is_admin() and coalesce(auth.role(), '') <> 'service_role' then raise exception 'Only admins' using errcode = '42501'; end if;
  select * into c from public.whatsapp_team_changes where id = p_change for update;
  if not found then raise exception 'Change not found'; end if;
  if p_action = 'dismiss' and c.state = 'proposed' then
    update public.whatsapp_team_changes set state = 'dismissed', decided_at = now(), decided_by = coalesce(auth.uid(), p_by) where id = c.id;
    return;
  end if;
  if not ((p_action = 'undo' and c.state = 'applied') or (p_action = 'apply' and c.state = 'proposed')) then
    raise exception 'Nothing to %', p_action;
  end if;
  v_value := case when p_action = 'undo' then c.old_value else c.new_value end;
  if c.field = 'status' then update public.deliverables set status = v_value where id = c.deliverable_id;
  elsif c.field = 'due_date' then update public.deliverables set due_date = v_value::date where id = c.deliverable_id;
  elsif c.field = 'progress' then update public.deliverables set progress = coalesce(v_value::numeric, 0) where id = c.deliverable_id;
  elsif c.field = 'note' then
    if p_action = 'apply' then
      update public.deliverables set notes = concat_ws(chr(10) || chr(10), nullif(notes, ''), c.new_value) where id = c.deliverable_id;
    else
      -- Take out only the line we added, whatever was written since
      update public.deliverables set notes = nullif(trim(replace(coalesce(notes, ''), c.new_value, '')), '') where id = c.deliverable_id;
    end if;
  elsif c.field = 'new_task' and p_action = 'undo' then
    delete from public.deliverables where id = c.deliverable_id and needs_review;
  end if;
  update public.whatsapp_team_changes
     set state = case when p_action = 'undo' then 'undone' else 'applied' end, decided_at = now(), decided_by = coalesce(auth.uid(), p_by)
   where id = c.id;
end;
$$;
revoke all on function public.whatsapp_team_decide(uuid, text, uuid) from public, anon;
grant execute on function public.whatsapp_team_decide(uuid, text, uuid) to authenticated, service_role;
