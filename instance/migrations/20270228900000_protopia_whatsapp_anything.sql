-- Protopia: say anything on WhatsApp (Roux, 23 Dec 2026: "I can say anything in the WhatsApp messages and it should
-- process through the system and feed that to where it needs to go").
--
--   whatsapp_team_people.anything   this person's messages may hold anything, several things at once
--   whatsapp_captures               one row per thing they said: what, where it went, how to undo it. Nothing gets lost:
--                                   what can't be placed is here as 'to_sort', and so is any message nothing picked up
--
-- The website reads the message (web/src/modules/whatsapp/team/anything.ts), then public.whatsapp_anything_apply() puts
-- each part where it belongs and returns the one-line reply, written from what really happened:
--   answers -> data_gaps · tasks -> deliverables · ideas, rules, facts -> brain_notes · portal feedback -> bug_reports (the
--   hourly build reads it) · someone's details -> profile_contacts, user_food, presence, user_profiles
-- Deleting something, money, and messages to other people are never done here: they wait for a yes, then for a person.
-- "guest test" at the start of a message turns the number into a guest's for two hours, to try the booking assistant;
-- "end test" ends it. Until the website has the new reading, the team step answers and the rest waits as 'to_sort'.
-- Safe to run again.

begin;

alter table public.whatsapp_team_people add column if not exists anything boolean not null default false;
alter table public.whatsapp_team_people add column if not exists anything_since timestamptz;

create table if not exists public.whatsapp_captures (
  id          uuid primary key default gen_random_uuid(),
  message_id  uuid,
  user_id     uuid references public.user_profiles(id) on delete set null,
  -- answer, task, task_update, brain, feedback, correction, needs_ok, unsorted, passed_on, missed
  kind        text not null check (length(kind) between 2 and 30),
  -- What they said, in their words or shorter
  said        text not null check (length(said) between 1 and 4000),
  -- What was saved and where, as people read it
  label       text not null check (length(label) between 1 and 300),
  place       text check (length(place) <= 80),
  link        text check (link ~ '^/'),
  -- saved: done, can be undone. confirm: waits for their yes. to_sort: for a person or the hourly build. sorted: placed by hand
  status      text not null check (status in ('saved', 'confirm', 'to_sort', 'sorted', 'undone', 'dropped')),
  made_table  text,
  made_id     uuid,
  old         jsonb,
  new         jsonb,
  created_at  timestamptz not null default now(),
  decided_at  timestamptz,
  decided_by  uuid references public.user_profiles(id) on delete set null
);
create index if not exists whatsapp_captures_recent on public.whatsapp_captures (created_at desc);
create index if not exists whatsapp_captures_message on public.whatsapp_captures (message_id);
alter table public.whatsapp_captures enable row level security;
revoke all on public.whatsapp_captures from anon, authenticated;
grant select on public.whatsapp_captures to authenticated;
grant all on public.whatsapp_captures to service_role;
drop policy if exists "captures: admins read" on public.whatsapp_captures;
create policy "captures: admins read" on public.whatsapp_captures for select to authenticated using ((select public.is_admin()));

-- ── Guest test ───────────────────────────────────────────────────────────────
create or replace function private.whatsapp_guest_test(p_phone text, p_at timestamptz default now())
 returns boolean language sql stable security definer set search_path to ''
as $$
  select coalesce((select m.body ~* '^\W*guest test\M' from public.whatsapp_messages m
    where m.direction = 'inbound' and regexp_replace(coalesce(m.contact_phone, ''), '\D', '', 'g') = p_phone
      and m.created_at <= p_at and m.created_at > p_at - interval '2 hours' and m.body ~* '^\W*(guest|end) test\M'
    order by m.created_at desc limit 1), false)
$$;
revoke all on function private.whatsapp_guest_test(text, timestamptz) from public, anon, authenticated;

-- ── What the website reads before it reads the message ───────────────────────
-- As in 20270227900000, plus `anything`: everything the parts of a message can be about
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
  v_out jsonb;
begin
  select * into p from public.whatsapp_team_people where phone = v_phone;
  if not found then return null; end if;
  if (p.anything or p.only_gaps) and private.whatsapp_guest_test(v_phone) then return null; end if;
  if p.only_gaps and not p.anything
     and not exists (select 1 from public.whatsapp_team_asks a where a.phone = v_phone and a.kind = 'question' and a.topic = 'data_gap' and a.status = 'sent') then return null; end if;
  if p.anything or not p.only_gaps then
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
  end if;
  v_out := jsonb_build_object(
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
             where a.phone = v_phone and a.kind = 'question' and a.status = 'sent'
               and (a.created_at > now() - make_interval(hours => v_hours) or (p.only_gaps and a.topic = 'data_gap'))
             order by a.created_at desc limit 5) q), '[]'::jsonb),
    -- The recent conversation (Roux, 15 Dec: replies must read the chat, including our own messages), oldest first
    'history', coalesce((
      select jsonb_agg(jsonb_build_object('at', h.created_at, 'from', case when h.direction = 'inbound' then 'them' else 'us' end,
                                          'text', left(h.text, 600)) order by h.created_at)
      from (select m.created_at, m.direction, coalesce(nullif(trim(m.body), ''), '[' || coalesce(m.message_type, 'message') || ']') as text
              from public.whatsapp_messages m
             where regexp_replace(coalesce(m.contact_phone, ''), '[^0-9]', '', 'g') = v_phone
               and m.created_at > now() - interval '24 hours'
               and coalesce(m.message_type, 'text') <> 'reaction'
               and coalesce(m.status, '') <> 'failed'
             order by m.created_at desc limit 12) h), '[]'::jsonb),
    'team_number', true);
  if not p.anything then return v_out; end if;
  return v_out || jsonb_build_object('anything', true,
    'gaps', coalesce((select jsonb_agg(jsonb_build_object('id', g.id, 'asked', g.status = 'asked' and g.asked_to = p.user_id, 'text', left(private.data_gap_question(g, p.user_id), 300)) order by (g.status = 'asked' and g.asked_to = p.user_id) desc, g.priority, g.about)
                        from (select * from public.data_gaps where status in ('open', 'asked', 'check') order by (status = 'asked' and asked_to = p.user_id) desc, priority limit 120) g), '[]'::jsonb),
    'people', coalesce((select jsonb_agg(jsonb_build_object('id', u.id, 'name', u.name) order by u.name)
                          from (select u.id, btrim(concat_ws(' ', u.first_name, u.last_name)) as name from public.user_profiles u
                                 where coalesce(btrim(u.first_name), '') <> ''
                                   and (u.approved or exists (select 1 from public.presence t where t.profile_id = u.id and t.presence = 'on_site'))
                                   and not exists (select 1 from public.presence t where t.profile_id = u.id and t.presence = 'test')
                                 order by exists (select 1 from public.presence t where t.profile_id = u.id and t.presence = 'on_site') desc, u.created_at desc limit 200) u), '[]'::jsonb),
    'open_tasks', coalesce((select jsonb_agg(jsonb_build_object('id', d.id, 'title', left(d.title, 160), 'status', d.status, 'due_date', d.due_date, 'who', d.who))
                              from (select d.*, (select first_name from public.user_profiles u where u.id = d.assignee_id) as who from public.deliverables d
                                     where d.status in ('backlog', 'in_progress', 'review') and not d.needs_review
                                     order by (d.assignee_id = p.user_id) desc nulls last, d.updated_at desc limit 120) d), '[]'::jsonb),
    -- What the last message saved, to undo; and what waits for their yes
    'last', coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'text', c.label) order by c.created_at, c.id) from public.whatsapp_captures c
                       where c.status = 'saved' and c.message_id = (select x.message_id from public.whatsapp_captures x where x.user_id = p.user_id and x.status = 'saved' and x.created_at > now() - interval '2 days' order by x.created_at desc limit 1)), '[]'::jsonb),
    'waiting', coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'text', c.label) order by c.created_at) from public.whatsapp_captures c
                          where c.user_id = p.user_id and c.status = 'confirm' and c.created_at > now() - interval '3 days'), '[]'::jsonb));
end;
$$;
revoke all on function public.whatsapp_team_open_asks(text) from public, anon, authenticated;
grant execute on function public.whatsapp_team_open_asks(text) to service_role;

-- The bare question of a gap, without "Data gap:" and how to reply
create or replace function private.data_gap_question(g public.data_gaps, p_to uuid)
 returns text language sql stable security definer set search_path to ''
as $$
  select regexp_replace(regexp_replace(private.data_gap_text(g, p_to, 'en'), '^Data gap: ', ''), ' Just reply with the answer, or say you don''t know\.$', '')
$$;
revoke all on function private.data_gap_question(public.data_gaps, uuid) from public, anon, authenticated;

-- ── Putting one part where it belongs ────────────────────────────────────────
-- Returns the capture's id. Anything that can't be placed exactly raises, and the caller keeps it as 'to_sort'
create or replace function private.whatsapp_capture_place(p_user uuid, p_message uuid, i jsonb)
 returns uuid language plpgsql security definer set search_path to ''
as $$
declare
  k text := i->>'kind';
  t text := left(btrim(coalesce(i->>'text', '')), 2000);
  v_name text; v_who text; v_stamp text; v_label text; v_place text; v_link text; v_table text; v_id uuid; v_old jsonb; v_new jsonb;
  v_status text := 'saved';
  g public.data_gaps; d public.deliverables; pr public.user_profiles;
  v text; v_date date; v_diet text[]; v_out uuid;
begin
  if t = '' then raise exception 'nothing said'; end if;
  v_name := coalesce((select nullif(btrim(first_name), '') from public.user_profiles where id = p_user), 'Team');
  v_stamp := to_char(private.community_today(), 'FMDD Mon') || ', ' || v_name || ' on WhatsApp: ';
  if nullif(i->>'person_id', '') is not null then
    select * into pr from public.user_profiles where id = (i->>'person_id')::uuid;
    if pr.id is null then raise exception 'no such person'; end if;
    v_who := btrim(coalesce(nullif(btrim(pr.first_name), ''), pr.username));
  end if;

  if k = 'answer' then
    select * into g from public.data_gaps where id = (i->>'gap_id')::uuid for update;
    if g.id is null or g.status not in ('open', 'asked', 'check') then raise exception 'that gap is closed'; end if;
    -- The question that is out on WhatsApp is answered as such, so its own trigger fills it in and the next one follows
    if g.status = 'asked' and exists (select 1 from public.whatsapp_team_asks where id = g.ask_id and status = 'sent') then
      update public.whatsapp_team_asks set status = 'answered', answer = left(t, 4000), answer_summary = left(t, 500), answered_at = now() where id = g.ask_id;
    else
      perform private.data_gap_fill(g.id, t, t, p_user, 'whatsapp');
    end if;
    select * into g from public.data_gaps where id = g.id;
    v_table := 'data_gaps'; v_id := g.id; v_link := '/data-gaps';
    v_label := left(case g.kind when 'email' then g.about || '''s email' when 'phone' then g.about || '''s WhatsApp number' when 'diet' then 'what ' || g.about || ' eats'
                                when 'leaving' then g.about || '''s leaving date' when 'other' then 'answer about ' || g.about
                                when 'event_people' then 'number of people for ' || g.about when 'event_price' then 'price of ' || g.about else 'who leads ' || g.about end, 200);
    if g.status = 'open' then v_status := 'sorted'; v_place := 'asked again tomorrow';
    elsif g.status = 'check' then v_status := 'to_sort'; v_label := left(v_label || ' ("' || t || '")', 300);
    else v_place := 'portal'; end if;

  elsif k = 'task' then
    v := left(btrim(coalesce(nullif(i->>'title', ''), t)), 200);
    if length(v) < 2 then raise exception 'no title'; end if;
    insert into public.deliverables (title, status, assignee_id, due_date, source, needs_review, notes, created_by)
    values (v, 'backlog', pr.id, nullif(i->>'due_date', '')::date, 'agent', false, v_stamp || t, p_user) returning id into v_id;
    v_table := 'deliverables'; v_link := '/operations?task=' || v_id; v_place := 'Operations';
    v_label := left('task' || case when v_who is not null then ' for ' || v_who else '' end || ' "' || v || '"', 300);

  elsif k = 'task_update' then
    select * into d from public.deliverables where id = (i->>'task_id')::uuid for update;
    if d.id is null then raise exception 'no such task'; end if;
    v := nullif(i->>'status', '');
    if v is not null and v not in ('backlog', 'in_progress', 'review', 'done') then v := null; end if;
    v_date := nullif(i->>'due_date', '')::date;
    v_old := jsonb_build_object('status', d.status, 'due_date', d.due_date, 'progress', d.progress, 'assignee_id', d.assignee_id);
    v_new := jsonb_strip_nulls(jsonb_build_object('status', v, 'due_date', v_date, 'assignee_id', pr.id)) || jsonb_build_object('note', v_stamp || t);
    update public.deliverables set status = coalesce(v, status), due_date = coalesce(v_date, due_date), assignee_id = coalesce(pr.id, assignee_id),
           progress = case when v = 'done' then 1 else progress end, notes = concat_ws(chr(10) || chr(10), nullif(notes, ''), v_stamp || t) where id = d.id;
    v_table := 'deliverables'; v_id := d.id; v_link := '/operations?task=' || d.id; v_place := 'Operations';
    v_label := left('"' || d.title || '": ' || concat_ws(', ', case v when 'done' then 'done' when 'in_progress' then 'started' when 'review' then 'to check' when 'backlog' then 'back to do' end,
                    'due ' || to_char(v_date, 'FMDD Mon'), 'for ' || v_who, case when v is null and v_date is null and v_who is null then 'note added' end), 300);

  elsif k = 'brain' then
    v := case when i->>'note_kind' in ('fact', 'decision', 'lesson', 'risk', 'idea', 'question') then i->>'note_kind' else 'idea' end;
    insert into public.brain_notes (body, kind, source, sorted_at, created_by) values (t, v, 'person', now(), p_user) returning id into v_id;
    v_table := 'brain_notes'; v_link := '/brain'; v_place := 'the brain'; v_label := left(v || ' "' || left(t, 90) || case when length(t) > 90 then '…' else '' end || '"', 300);

  elsif k = 'feedback' then
    insert into public.bug_reports (user_id, kind, message, page) values (p_user, case when i->>'feedback_kind' = 'bug' then 'bug' else 'feature' end, t, 'WhatsApp') returning id into v_id;
    v_table := 'bug_reports'; v_link := '/admin/reports'; v_place := 'the hourly build'; v_label := left('portal feedback "' || left(t, 90) || case when length(t) > 90 then '…' else '' end || '"', 300);

  elsif k = 'correction' then
    if pr.id is null then raise exception 'whose details?'; end if;
    v := btrim(coalesce(i->>'value', ''));
    v_table := 'user_profiles'; v_id := pr.id; v_link := '/u/' || pr.username; v_place := 'their record';
    if i->>'field' in ('email', 'phone') then
      v := case i->>'field' when 'email' then private.gap_read_email(v) else private.gap_read_phone(v) end;
      if v is null then raise exception 'not a clear %', i->>'field'; end if;
      select jsonb_build_object('value', case i->>'field' when 'email' then c.email else c.phone end) into v_old from public.profile_contacts c where c.profile_id = pr.id;
      insert into public.profile_contacts as c (profile_id, email, phone, updated_by)
      values (pr.id, case when i->>'field' = 'email' then v end, case when i->>'field' = 'phone' then v end, p_user)
      on conflict (profile_id) do update set email = coalesce(excluded.email, c.email), phone = coalesce(excluded.phone, c.phone), updated_at = now(), updated_by = excluded.updated_by;
      v_new := jsonb_build_object('field', i->>'field', 'value', v);
    elsif i->>'field' = 'diet' then
      v_diet := private.gap_read_diet(v);
      if v_diet is null then raise exception 'not a clear diet'; end if;
      select jsonb_build_object('value', f.diet) into v_old from public.user_food f where f.user_id = pr.id;
      insert into public.user_food as f (user_id, diet) values (pr.id, v_diet) on conflict (user_id) do update set diet = excluded.diet, updated_at = now();
      v_new := jsonb_build_object('field', 'diet', 'value', v_diet);
    elsif i->>'field' = 'leaving' then
      v_date := coalesce(case when v ~ '^\d{4}-\d{2}-\d{2}$' then v::date end, private.gap_read_date(v, private.community_today()));
      -- With a stay, the date is part of a booking: for a person
      if v_date is null or v_date <= private.community_today() or exists (select 1 from public.stay_people sp join public.stays s on s.id = sp.stay_id where sp.profile_id = pr.id and s.check_out >= private.community_today()
           and s.stage in ('confirmed', 'deposit_paid', 'fully_paid', 'arriving', 'on_site')) then raise exception 'their stay has its own date'; end if;
      select jsonb_build_object('value', t2.ends_on) into v_old from public.presence t2 where t2.profile_id = pr.id and t2.presence = 'on_site';
      update public.presence set ends_on = v_date where profile_id = pr.id and presence = 'on_site';
      if not found then raise exception 'not marked on site'; end if;
      v_new := jsonb_build_object('field', 'leaving', 'value', v_date);
    elsif i->>'field' = 'name' and length(v) between 1 and 60 then
      v_old := jsonb_build_object('value', pr.first_name);
      update public.user_profiles set first_name = v where id = pr.id;
      v_new := jsonb_build_object('field', 'name', 'value', v);
    else raise exception 'nowhere to put %', i->>'field';
    end if;
    v_label := left(v_who || '''s ' || case i->>'field' when 'phone' then 'WhatsApp number' when 'leaving' then 'leaving date' else i->>'field' end || ': ' || case when i->>'field' = 'leaving' then to_char(v_date, 'FMDD Mon') else btrim(i->>'value') end, 300);

  elsif k = 'needs_ok' then v_status := 'confirm'; v_label := left(t, 300);
  elsif k = 'passed_on' then v_status := 'sorted'; v_label := left(t, 300); v_place := 'guest services';
  else v_status := 'to_sort'; v_label := left(t, 300);
  end if;

  insert into public.whatsapp_captures (message_id, user_id, kind, said, label, place, link, status, made_table, made_id, old, new)
  values (p_message, p_user, k, t, v_label, v_place, v_link, v_status, v_table, v_id, v_old, v_new) returning id into v_out;
  return v_out;
end $$;
revoke all on function private.whatsapp_capture_place(uuid, uuid, jsonb) from public, anon, authenticated;

-- Takes one saved part back. Only what it wrote itself, and only if nobody changed it since
create or replace function private.whatsapp_capture_undo(p_id uuid, p_by uuid)
 returns void language plpgsql security definer set search_path to ''
as $$
declare c public.whatsapp_captures; o jsonb; n jsonb;
begin
  select * into c from public.whatsapp_captures where id = p_id and status = 'saved' for update;
  if c.id is null then raise exception 'Nothing to undo.' using errcode = 'P0001'; end if;
  o := c.old; n := c.new;
  if c.kind = 'answer' then perform public.data_gap_act(c.made_id, 'undo');
  elsif c.kind = 'task' then
    delete from public.deliverables where id = c.made_id and status = 'backlog';
    if not found and exists (select 1 from public.deliverables where id = c.made_id) then raise exception 'Someone already started that task, so it stays.' using errcode = 'P0001'; end if;
  elsif c.kind = 'task_update' then
    update public.deliverables d set
      status = case when n ? 'status' and d.status = n->>'status' then o->>'status' else d.status end,
      progress = case when n->>'status' = 'done' and d.status = 'done' then (o->>'progress')::numeric else d.progress end,
      due_date = case when n ? 'due_date' and d.due_date = (n->>'due_date')::date then (o->>'due_date')::date else d.due_date end,
      assignee_id = case when n ? 'assignee_id' and d.assignee_id = (n->>'assignee_id')::uuid then (o->>'assignee_id')::uuid else d.assignee_id end,
      notes = nullif(btrim(replace(coalesce(d.notes, ''), n->>'note', ''), E' \n'), '') where d.id = c.made_id;
  elsif c.kind = 'brain' then delete from public.brain_notes where id = c.made_id;
  elsif c.kind = 'feedback' then delete from public.bug_reports where id = c.made_id and status = 'new';
  elsif c.kind = 'correction' then
    case n->>'field'
      when 'email' then update public.profile_contacts set email = o->>'value', updated_at = now(), updated_by = p_by where profile_id = c.made_id and email = n->>'value';
      when 'phone' then update public.profile_contacts set phone = o->>'value', updated_at = now(), updated_by = p_by where profile_id = c.made_id and phone = n->>'value';
      when 'diet' then update public.user_food set diet = coalesce(array(select jsonb_array_elements_text(nullif(o->'value', 'null'::jsonb))), '{}'), updated_at = now() where user_id = c.made_id and to_jsonb(diet) = n->'value';
      when 'leaving' then update public.presence set ends_on = (o->>'value')::date where profile_id = c.made_id and ends_on = (n->>'value')::date;
      when 'name' then update public.user_profiles set first_name = o->>'value' where id = c.made_id and first_name = n->>'value';
    end case;
  end if;
  update public.whatsapp_captures set status = 'undone', decided_at = now(), decided_by = p_by where id = c.id;
end $$;
revoke all on function private.whatsapp_capture_undo(uuid, uuid) from public, anon, authenticated;

-- ── The whole message ────────────────────────────────────────────────────────
-- p_items: its parts, from the website's reading. Returns { reply }: one line, null when there is nothing to say
create or replace function public.whatsapp_anything_apply(p_phone text, p_message uuid, p_text text, p_items jsonb)
 returns jsonb language plpgsql security definer set search_path to ''
as $$
declare
  p public.whatsapp_team_people;
  i jsonb; c public.whatsapp_captures; v_id uuid; v_why text;
  v_saved text[] := '{}'; v_sort text[] := '{}'; v_ask text[] := '{}'; v_undone text[] := '{}'; v_other text[] := '{}';
  v_can_undo boolean := false; v_reply text;
begin
  select * into p from public.whatsapp_team_people where phone = regexp_replace(coalesce(p_phone, ''), '\D', '', 'g') and anything;
  if p.user_id is null then raise exception 'Not a number that may say anything'; end if;
  -- The website may hand the same message over twice
  if p_message is not null then
    perform pg_advisory_xact_lock(hashtext(p_message::text));
    if exists (select 1 from public.whatsapp_captures where message_id = p_message and kind <> 'missed') then return jsonb_build_object('reply', null, 'already', true); end if;
    delete from public.whatsapp_captures where message_id = p_message and kind = 'missed' and status = 'to_sort';
  end if;
  -- From here on it is this person acting: who made what, and what they may undo
  perform set_config('request.jwt.claim.sub', p.user_id::text, true);

  for i in select * from jsonb_array_elements(coalesce(p_items, '[]')) limit 20 loop
    if i->>'kind' = 'undo' then
      begin
        select * into c from public.whatsapp_captures where id = (i->>'capture_id')::uuid and user_id = p.user_id;
        perform private.whatsapp_capture_undo(c.id, p.user_id);
        v_undone := v_undone || c.label;
      exception when others then v_other := v_other || coalesce('Couldn''t undo ' || c.label || '.', 'Nothing to undo.');
      end;
    elsif i->>'kind' = 'confirm' then
      update public.whatsapp_captures set status = case when (i->>'yes')::boolean then 'to_sort' else 'dropped' end, label = case when (i->>'yes')::boolean then left('OK''d: ' || label, 300) else label end,
             decided_at = now(), decided_by = p.user_id where id = (i->>'capture_id')::uuid and user_id = p.user_id and status = 'confirm' returning * into c;
      if found then v_other := v_other || case when c.status = 'to_sort' then 'Noted your OK, it''s on the list to be done: ' || regexp_replace(c.label, '^OK''d: ', '') || '.' else 'Dropped: ' || c.label || '.' end; end if;
    else
      begin
        v_id := private.whatsapp_capture_place(p.user_id, p_message, i);
      exception when others then
        v_why := sqlerrm;
        raise warning 'whatsapp capture: %', v_why;
        insert into public.whatsapp_captures (message_id, user_id, kind, said, label, status)
        values (p_message, p.user_id, left(coalesce(nullif(i->>'kind', ''), 'unsorted'), 30), left(coalesce(nullif(btrim(i->>'text'), ''), nullif(btrim(p_text), ''), '(empty)'), 4000),
                left(coalesce(nullif(btrim(i->>'text'), ''), nullif(btrim(p_text), ''), '(empty)'), 300), 'to_sort') returning id into v_id;
      end;
      select * into c from public.whatsapp_captures where id = v_id;
      if c.status = 'saved' then v_saved := v_saved || (c.label || ' (' || c.place || ')'); v_can_undo := true;
      elsif c.status = 'to_sort' then v_sort := v_sort || left(c.label, 100);
      elsif c.status = 'confirm' then v_ask := v_ask || c.label;
      elsif c.kind = 'answer' then v_other := v_other || (upper(left(c.label, 1)) || substr(c.label, 2) || ': I''ll ask again tomorrow.');
      end if;
    end if;
  end loop;

  v_reply := concat_ws(' ',
    'Saved: ' || nullif(array_to_string(v_saved, '; '), '') || '.',
    'Undone: ' || nullif(array_to_string(v_undone, '; '), '') || '.',
    nullif(array_to_string(v_other, ' '), ''),
    'Kept to sort by hand: ' || nullif(array_to_string(v_sort, '; '), '') || '.',
    'Not done yet. Reply yes to go ahead: ' || nullif(array_to_string(v_ask, '; '), '') || '.',
    case when v_can_undo then 'Say "undo" to take it back.' end);
  return jsonb_build_object('reply', nullif(v_reply, ''));
end $$;
revoke all on function public.whatsapp_anything_apply(text, uuid, text, jsonb) from public, anon, authenticated;
grant execute on function public.whatsapp_anything_apply(text, uuid, text, jsonb) to service_role;

-- ── Nothing gets lost ────────────────────────────────────────────────────────
-- A message from someone who may say anything that nothing took apart within three minutes: kept, whole, to sort
create or replace function private.whatsapp_captures_missed()
 returns integer language plpgsql security definer set search_path to ''
as $$
declare n int;
begin
  insert into public.whatsapp_captures (message_id, user_id, kind, said, label, status, created_at)
  select m.id, p.user_id, 'missed', left(x.t, 4000), left(x.t, 300), 'to_sort', m.created_at
    from public.whatsapp_team_people p
    join public.whatsapp_messages m on regexp_replace(coalesce(m.contact_phone, ''), '\D', '', 'g') = p.phone
    cross join lateral (select coalesce(nullif(btrim(m.body), ''), '[' || coalesce(m.message_type, 'message') || ']') as t) x
   where p.anything and m.direction = 'inbound' and coalesce(m.message_type, 'text') <> 'reaction'
     and m.created_at > greatest(coalesce(p.anything_since, now()), now() - interval '3 days') and m.created_at < now() - interval '3 minutes'
     and x.t !~* '^\W*(guest|end) test\M' and not private.whatsapp_guest_test(p.phone, m.created_at)
     and not exists (select 1 from public.whatsapp_captures c where c.message_id = m.id)
     -- A short, plain answer to the open question needs nothing more
     and not (length(x.t) <= 60 and exists (select 1 from public.whatsapp_team_asks a where a.phone = p.phone and a.topic = 'data_gap' and a.status = 'answered'
                and regexp_replace(a.answer, '^\W+', '') = regexp_replace(x.t, '^\W+', '') and a.answered_at between m.created_at and m.created_at + interval '10 minutes'));
  get diagnostics n = row_count;
  return n;
end $$;
revoke all on function private.whatsapp_captures_missed() from public, anon, authenticated;

-- ── What the portal calls ────────────────────────────────────────────────────
-- action: 'undo', 'sorted' (someone put it where it belongs), 'drop' (not needed), 'back' (to sort after all)
create or replace function public.whatsapp_capture_act(p_id uuid, p_action text)
 returns void language plpgsql security definer set search_path to ''
as $$
declare me uuid := (select auth.uid());
begin
  if not coalesce((select public.is_admin()), false) then raise exception 'Only admins can do this.' using errcode = '42501'; end if;
  if p_action = 'undo' then perform private.whatsapp_capture_undo(p_id, me); return; end if;
  update public.whatsapp_captures set status = case p_action when 'sorted' then 'sorted' when 'drop' then 'dropped' else 'to_sort' end, decided_at = now(), decided_by = me
   where id = p_id and ((p_action in ('sorted', 'drop') and status in ('to_sort', 'confirm')) or (p_action = 'back' and status in ('sorted', 'dropped')));
  if not found then raise exception 'Nothing to do.' using errcode = 'P0001'; end if;
end $$;
revoke all on function public.whatsapp_capture_act(uuid, text) from public, anon;
grant execute on function public.whatsapp_capture_act(uuid, text) to authenticated;

do $$ begin
  if to_regprocedure('private.watch_for_portal(text)') is not null then perform private.watch_for_portal('whatsapp_captures'); end if;
end $$;

-- Whoever is asked every data gap may say anything
update public.whatsapp_team_people set anything = true, anything_since = now() where only_gaps and not anything;

select cron.unschedule('protopia-whatsapp-captures') where exists (select 1 from cron.job where jobname = 'protopia-whatsapp-captures');
select cron.schedule('protopia-whatsapp-captures', '*/2 * * * *', 'select private.whatsapp_captures_missed()');

commit;
