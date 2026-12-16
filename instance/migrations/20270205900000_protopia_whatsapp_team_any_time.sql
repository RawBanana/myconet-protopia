-- Protopia: team members can update or add tasks on WhatsApp any time, not only after a morning list. Applied 15 Dec 2026 (Roux's OK).
--
-- Roux (15 Dec 2026): "can someone add a task to the portal via whatsapp?" → yes, any time. When a team number writes
-- and no list is open, public.whatsapp_team_open_asks() now records an 'on_demand' ask holding their current open
-- tasks (up to 10), so the website's existing reply step reads the message against them: "4 is done", "we also need
-- to buy nails" (a draft task for a lead to confirm). Nothing changes on the website. The open window (open_hours)
-- applies as for morning lists, so one on-demand list serves a whole conversation.

alter table public.whatsapp_team_asks drop constraint if exists whatsapp_team_asks_kind_check;
alter table public.whatsapp_team_asks add constraint whatsapp_team_asks_kind_check
  check (kind in ('daily_tasks', 'question', 'on_demand'));

create or replace function public.whatsapp_team_open_asks(p_phone text)
returns jsonb
language plpgsql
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
   where a.phone = v_phone and a.kind in ('daily_tasks', 'on_demand') and a.status <> 'closed' and a.created_at > now() - make_interval(hours => v_hours)
   order by a.created_at desc limit 1;
  -- No list open: they wrote on their own. Note their current open tasks as an on-demand list, so a reply like
  -- "4 is done, and we need to buy nails" can update or add tasks any time (Roux, 15 Dec)
  if v_list.id is null then
    insert into public.whatsapp_team_asks (kind, user_id, phone, language, body, task_ids)
    values ('on_demand', p.user_id, v_phone, p.language, '(They wrote first: no list was sent)',
            array(select t.id from private.whatsapp_team_top_tasks(p.user_id, 10) t))
    returning * into v_list;
  end if;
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
   where a.phone = v_phone and a.kind in ('daily_tasks', 'on_demand') and a.status <> 'closed' and a.created_at > now() - make_interval(hours => s.open_hours)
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
