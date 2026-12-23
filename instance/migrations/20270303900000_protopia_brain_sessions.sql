-- Protopia: a session where the team shapes the order of events together (23 Dec 2026).
--
-- The team asked who decides priorities, and how. The order of events is the answer, and this is where people change it:
-- on one screen, from the step we're in to the opportunities nobody has placed yet. For each one people add their view,
-- then it goes to now, next, later or drop, with someone who takes it on.
--
--   brain_sessions   one session: who was there, and who makes the call when people don't agree (the step's lead, one
--                    person, or nobody: then it waits). One is open at a time
--   brain_views      what someone thinks of an opportunity. Can be added before a session too
--   brain_choices    what was decided, what it changed, and how it was before, so it can be undone
--   brain_choose     does it: the order (brain_steps) and the board (deliverables, projects, initiatives) change at once.
--                    The team may do this for any circle's task here: every choice is kept with who pressed it
--   brain_focus      the step that is now and the next one, for everyone signed in: their dashboard shows those tasks first
--
-- Run after 20270226900000. brain_focus reads private.schedule_step_states (20270301900000); without it, it says nothing.
-- Nothing on the board changes by running this. Safe to run again.

begin;

create table if not exists public.brain_sessions (
  id            uuid primary key default gen_random_uuid(),
  started_at    timestamptz not null default now(),
  started_by    uuid default auth.uid() references public.user_profiles(id) on delete set null,
  ended_at      timestamptz,
  present       uuid[] not null default '{}',
  final_say     text not null default 'lead' check (final_say in ('lead', 'person', 'together')),
  final_person  uuid references public.user_profiles(id) on delete set null
);
create unique index if not exists brain_sessions_one_open on public.brain_sessions ((true)) where ended_at is null;

create table if not exists public.brain_views (
  id          uuid primary key default gen_random_uuid(),
  kind        text not null check (kind in ('signal', 'note', 'project', 'card', 'task')),
  ref_id      uuid not null,
  person_id   uuid references public.user_profiles(id) on delete cascade,
  body        text not null check (length(btrim(body)) between 1 and 600),
  created_at  timestamptz not null default now(),
  created_by  uuid default auth.uid() references public.user_profiles(id) on delete set null
);
create index if not exists brain_views_ref on public.brain_views (ref_id, created_at);

create table if not exists public.brain_choices (
  id          uuid primary key default gen_random_uuid(),
  session_id  uuid not null references public.brain_sessions(id) on delete cascade,
  kind        text not null check (kind in ('signal', 'note', 'project', 'card', 'task', 'step')),
  ref_id      uuid not null,
  title       text not null,
  -- lead: a step got a lead
  choice      text not null check (choice in ('now', 'next', 'later', 'drop', 'lead')),
  step_id     uuid references public.brain_steps(id) on delete set null,
  step_title  text,
  owner_id    uuid references public.user_profiles(id) on delete set null,
  -- People didn't agree and this person made the call
  called_by   uuid references public.user_profiles(id) on delete set null,
  made_table  text,
  made_id     uuid,
  before      jsonb not null default '{}',
  after       jsonb not null default '{}',
  decided_at  timestamptz not null default now(),
  decided_by  uuid default auth.uid() references public.user_profiles(id) on delete set null,
  undone_at   timestamptz
);
create index if not exists brain_choices_session on public.brain_choices (session_id, decided_at);
create index if not exists brain_choices_ref on public.brain_choices (ref_id, decided_at desc) where undone_at is null;

do $$
declare t text;
begin
  foreach t in array array['brain_sessions', 'brain_views', 'brain_choices'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant select on public.%I to authenticated', t);
    execute format('grant all on public.%I to service_role', t);
    execute format('drop policy if exists "brain: the team reads" on public.%I', t);
    execute format('create policy "brain: the team reads" on public.%I for select to authenticated using ((select private.year_team()))', t);
    if to_regprocedure('private.watch_for_portal(text)') is not null then perform private.watch_for_portal(t); end if;
  end loop;
end $$;
-- Views are written straight from the page; sessions change only who is there and who makes the call. Choices only through
-- brain_choose
grant insert (kind, ref_id, person_id, body), delete on public.brain_views to authenticated;
drop policy if exists "brain: the team adds views" on public.brain_views;
create policy "brain: the team adds views" on public.brain_views for insert to authenticated
  with check ((select private.year_team()) and created_by = (select auth.uid()));
drop policy if exists "brain: who wrote a view removes it" on public.brain_views;
create policy "brain: who wrote a view removes it" on public.brain_views for delete to authenticated
  using ((select private.year_team()) and (select auth.uid()) in (created_by, person_id));
grant update (present, final_say, final_person) on public.brain_sessions to authenticated;
drop policy if exists "brain: the team changes an open session" on public.brain_sessions;
create policy "brain: the team changes an open session" on public.brain_sessions for update to authenticated
  using ((select private.year_team()) and ended_at is null) with check ((select private.year_team()));

-- ── Start and end ────────────────────────────────────────────────────────────
create or replace function public.brain_session_start(p_present uuid[], p_final_say text default 'lead', p_final_person uuid default null)
 returns uuid language plpgsql security definer set search_path to ''
as $$
declare v uuid;
begin
  if not (select private.year_team()) then raise exception 'Only the team can start a session.' using errcode = '42501'; end if;
  -- Two people press Start at once: both land in the same session
  insert into public.brain_sessions (present, final_say, final_person) values (coalesce(p_present, '{}'), p_final_say, p_final_person)
    on conflict do nothing returning id into v;
  return coalesce(v, (select id from public.brain_sessions where ended_at is null));
end $$;

create or replace function public.brain_session_end(p_session uuid)
 returns void language plpgsql security definer set search_path to ''
as $$
begin
  if not (select private.year_team()) then raise exception 'Only the team can end a session.' using errcode = '42501'; end if;
  update public.brain_sessions set ended_at = now() where id = p_session and ended_at is null;
end $$;

-- ── Decide ───────────────────────────────────────────────────────────────────
-- The project behind a step; a step without one gets it when its first task arrives
create or replace function private.brain_step_project(p_step uuid)
 returns uuid language plpgsql security definer set search_path to ''
as $$
declare s public.brain_steps; v uuid;
begin
  select * into s from public.brain_steps where id = p_step for update;
  if s.id is null then raise exception 'That step is gone. Choose another one.' using errcode = 'P0002'; end if;
  if s.initiative_id is not null then return s.initiative_id; end if;
  insert into public.initiatives (title, description, status, lead_user_id, created_by)
    values (s.title, s.why, 'active', s.lead_id, (select auth.uid())) returning id into v;
  update public.brain_steps set initiative_id = v where id = p_step;
  return v;
end $$;
revoke all on function private.brain_step_project(uuid) from public, anon, authenticated;

-- Puts a step on the path: before p_step (now), right after it (next), or at the end (later, or no step given)
create or replace function private.brain_place_step(p_new uuid, p_choice text, p_step uuid)
 returns void language sql security definer set search_path to ''
as $$
  with o as (
    select s.id, row_number() over (order by
        case when s.id <> p_new then s.sort
             when p_choice = 'later' or a.sort is null then 2147483647 else a.sort end,
        -- the step it stands next to is 1: 0 is before it, 2 after it
        case when s.id <> p_new then 1 when p_choice = 'now' then 0 else 2 end, s.title) * 10 as n
      from public.brain_steps s left join public.brain_steps a on a.id = p_step and a.layer = 'path'
     where s.layer = 'path')
  update public.brain_steps s set sort = o.n from o where s.id = o.id and s.sort <> o.n
$$;
revoke all on function private.brain_place_step(uuid, text, uuid) from public, anon, authenticated;

-- p_step: the step it goes into, or for a step of its own, the one it stands next to
create or replace function public.brain_choose(p_session uuid, p_kind text, p_ref uuid, p_choice text, p_step uuid default null,
                                               p_own_step boolean default false, p_owner uuid default null, p_called_by uuid default null)
 returns uuid language plpgsql security definer set search_path to ''
as $$
declare
  me uuid := (select auth.uid());
  g public.brain_signals; n public.brain_notes; d public.deliverables; c public.projects; i public.initiatives; s public.brain_steps;
  r jsonb;
  v_title text; v_project uuid; v_status text; v_id uuid;
  v_step uuid; v_table text; v_made uuid; v_before jsonb := '{}'; v_after jsonb := '{}';
begin
  if not (select private.year_team()) then raise exception 'Only the team can decide in a session.' using errcode = '42501'; end if;
  perform 1 from public.brain_sessions where id = p_session and ended_at is null for update;
  if not found then raise exception 'This session has ended. Start a new one.' using errcode = 'P0001'; end if;
  if p_choice not in ('now', 'next', 'later', 'drop', 'lead') or (p_choice = 'lead') <> (p_kind = 'step') then
    raise exception 'That choice isn’t possible here.' using errcode = '22023';
  end if;
  if p_kind <> 'step' and exists (select 1 from public.brain_choices where session_id = p_session and ref_id = p_ref and undone_at is null) then
    raise exception 'This one is already decided in this session. Undo it first.' using errcode = 'P0001';
  end if;
  v_status := case when p_choice in ('later', 'drop') then 'later' else 'backlog' end;

  if p_kind = 'step' then
    select * into s from public.brain_steps where id = p_ref for update;
    if s.id is null then raise exception 'That step is gone.' using errcode = 'P0002'; end if;
    v_title := s.title; v_step := s.id;
    v_before := jsonb_build_object('lead_id', s.lead_id); v_after := jsonb_build_object('lead_id', p_owner);
    update public.brain_steps set lead_id = p_owner where id = s.id;

  elsif p_kind = 'task' then
    select * into d from public.deliverables where id = p_ref and project_id is null for update;
    if d.id is null then raise exception 'That task is gone.' using errcode = 'P0002'; end if;
    v_title := d.title;
    if p_choice in ('now', 'next') then
      v_project := private.brain_step_project(p_step); v_step := p_step;
      if d.status not in ('later', 'pending') then v_status := d.status; end if;
    else v_project := d.initiative_id; end if;
    v_before := jsonb_build_object('initiative_id', d.initiative_id, 'status', d.status, 'assignee_id', d.assignee_id, 'assignee_name', d.assignee_name);
    update public.deliverables set initiative_id = v_project, status = v_status, assignee_id = coalesce(p_owner, assignee_id),
           assignee_name = case when p_owner is null then assignee_name end where id = d.id
      returning jsonb_build_object('initiative_id', initiative_id, 'status', status, 'assignee_id', assignee_id) into v_after;

  elsif p_kind = 'card' then
    select * into c from public.projects where id = p_ref for update;
    if c.id is null then raise exception 'That task is gone.' using errcode = 'P0002'; end if;
    v_title := c.title;
    if p_choice in ('now', 'next') then
      v_project := private.brain_step_project(p_step); v_step := p_step;
      if c.status not in ('later', 'pending', 'paused') then v_status := c.status; end if;
    else v_project := c.initiative_id; end if;
    v_before := jsonb_build_object('initiative_id', c.initiative_id, 'status', c.status, 'lead_user_id', c.lead_user_id);
    update public.projects set initiative_id = v_project, status = v_status, lead_user_id = coalesce(p_owner, lead_user_id) where id = c.id
      returning jsonb_build_object('initiative_id', initiative_id, 'status', status, 'lead_user_id', lead_user_id) into v_after;

  elsif p_kind = 'project' then
    select * into i from public.initiatives where id = p_ref for update;
    if i.id is null then raise exception 'That project is gone.' using errcode = 'P0002'; end if;
    if exists (select 1 from public.brain_steps where initiative_id = i.id) then raise exception 'That project is already behind a step.' using errcode = 'P0001'; end if;
    v_title := i.title;
    v_before := jsonb_build_object('status', i.status, 'lead_user_id', i.lead_user_id);
    update public.initiatives set status = case when p_choice = 'drop' then 'paused' when p_choice = 'now' then 'active' else status end,
           lead_user_id = coalesce(p_owner, lead_user_id) where id = i.id
      returning jsonb_build_object('status', status, 'lead_user_id', lead_user_id) into v_after;
    if p_choice <> 'drop' then
      insert into public.brain_steps (title, why, lead_id, initiative_id, created_by)
        values (left(i.title, 120), left(i.description, 600), coalesce(p_owner, i.lead_user_id), i.id, me) returning id into v_made;
      v_table := 'brain_steps';
    end if;

  elsif p_kind = 'note' then
    select * into n from public.brain_notes where id = p_ref and status = 'kept';
    if n.id is null then raise exception 'That note is gone.' using errcode = 'P0002'; end if;
    v_title := left(n.body, 200);
    if p_own_step and p_choice <> 'drop' then
      insert into public.brain_steps (title, why, lead_id, created_by)
        values (left(n.body, 120), case when length(n.body) > 120 then left(n.body, 600) end, p_owner, me) returning id into v_made;
      v_table := 'brain_steps';
    elsif p_choice in ('now', 'next') then
      v_step := p_step;
      insert into public.deliverables (title, notes, initiative_id, status, source, assignee_id, created_by)
        values (left(n.body, 200), case when length(n.body) > 200 then n.body end, private.brain_step_project(p_step), 'backlog', 'agent', p_owner, me) returning id into v_made;
      v_table := 'deliverables';
    end if;

  elsif p_kind = 'signal' then
    select * into g from public.brain_signals where id = p_ref;
    if g.id is null then raise exception 'That proposal is gone.' using errcode = 'P0002'; end if;
    v_title := g.title;
    -- Later leaves a crew, a link or something to remember where it is: it's asked again another time
    if p_choice = 'drop' then
      perform public.brain_decide(g.id, false);
    elsif g.action->>'kind' in ('task', 'step') or p_choice <> 'later' then
      if g.action->>'kind' = 'task' and p_choice <> 'later' then v_project := private.brain_step_project(p_step); v_step := p_step; end if;
      perform public.brain_decide(g.id, true);
      select made_table, made_id into v_table, v_made from public.brain_signals where id = g.id;
      if v_table = 'deliverables' then
        update public.deliverables set initiative_id = coalesce(v_project, initiative_id), status = v_status, assignee_id = p_owner where id = v_made;
      elsif v_table = 'brain_steps' then
        update public.brain_steps set lead_id = p_owner where id = v_made;
      end if;
    end if;
  else
    raise exception 'That can’t be decided here.' using errcode = '22023';
  end if;

  if v_table = 'brain_steps' then
    perform private.brain_place_step(v_made, p_choice, p_step);
    v_step := v_made;
  elsif v_table = 'deliverables' then
    select jsonb_build_object('status', status, 'assignee_id', assignee_id) into v_after from public.deliverables where id = v_made;
  end if;
  insert into public.brain_choices (session_id, kind, ref_id, title, choice, step_id, step_title, owner_id, called_by, made_table, made_id, before, after)
    values (p_session, p_kind, p_ref, v_title, p_choice, v_step, (select title from public.brain_steps where id = v_step), p_owner, p_called_by, v_table, v_made, v_before, v_after)
    returning id into v_id;
  return v_id;
end $$;

-- ── Undo ─────────────────────────────────────────────────────────────────────
-- Only while it's still as the session left it: what people did since is never thrown away
create or replace function public.brain_unchoose(p_choice uuid)
 returns void language plpgsql security definer set search_path to ''
as $$
declare
  x public.brain_choices; b jsonb; a jsonb; n int := 1;
begin
  if not (select private.year_team()) then raise exception 'Only the team can undo this.' using errcode = '42501'; end if;
  select * into x from public.brain_choices where id = p_choice and undone_at is null for update;
  if x.id is null then raise exception 'There is nothing to undo.' using errcode = 'P0002'; end if;
  b := x.before; a := x.after;

  if x.kind = 'step' then
    update public.brain_steps set lead_id = (b->>'lead_id')::uuid where id = x.ref_id and lead_id is not distinct from (a->>'lead_id')::uuid;
    get diagnostics n = row_count;
  elsif x.kind = 'task' then
    update public.deliverables set initiative_id = (b->>'initiative_id')::uuid, status = b->>'status', assignee_id = (b->>'assignee_id')::uuid, assignee_name = b->>'assignee_name'
     where id = x.ref_id and status = a->>'status' and assignee_id is not distinct from (a->>'assignee_id')::uuid and initiative_id is not distinct from (a->>'initiative_id')::uuid;
    get diagnostics n = row_count;
  elsif x.kind = 'card' then
    update public.projects set initiative_id = (b->>'initiative_id')::uuid, status = b->>'status', lead_user_id = (b->>'lead_user_id')::uuid
     where id = x.ref_id and status = a->>'status' and lead_user_id is not distinct from (a->>'lead_user_id')::uuid and initiative_id is not distinct from (a->>'initiative_id')::uuid;
    get diagnostics n = row_count;
  end if;

  -- What it made goes again, unless someone has worked on it. A step counts as worked on once it has something to check
  if n > 0 and x.made_table = 'brain_steps' then
    delete from public.brain_steps s where s.id = x.made_id and not exists (select 1 from public.brain_checks c where c.step_id = s.id);
    get diagnostics n = row_count;
  elsif n > 0 and x.made_table = 'deliverables' then
    delete from public.deliverables where id = x.made_id and status = a->>'status' and assignee_id is not distinct from (a->>'assignee_id')::uuid and people = '{}';
    get diagnostics n = row_count;
  end if;
  if n > 0 and x.kind = 'project' then
    update public.initiatives set status = b->>'status', lead_user_id = (b->>'lead_user_id')::uuid
     where id = x.ref_id and status = a->>'status' and lead_user_id is not distinct from (a->>'lead_user_id')::uuid;
    get diagnostics n = row_count;
  end if;
  if n = 0 then raise exception 'Someone has already worked on it. Change it where it is instead.' using errcode = 'P0001'; end if;

  -- The proposal is open again (a crew it made is taken off the schedule there)
  if x.kind = 'signal' and exists (select 1 from public.brain_signals where id = x.ref_id and status in ('yes', 'no')) then
    if x.made_table in ('brain_steps', 'deliverables') then update public.brain_signals set made_table = null, made_id = null where id = x.ref_id; end if;
    perform public.brain_undo(x.ref_id);
  end if;
  update public.brain_choices set undone_at = now() where id = x.id;
end $$;

-- ── What comes first, for everyone ───────────────────────────────────────────
create or replace function public.brain_focus()
 returns table (state text, title text, initiative_id uuid)
 language plpgsql stable security definer set search_path to ''
as $$
begin
  if (select auth.uid()) is null or to_regprocedure('private.schedule_step_states()') is null then return; end if;
  return query select x.state, x.title, x.initiative_id from private.schedule_step_states() x where x.state in ('now', 'next') and x.initiative_id is not null;
end $$;

revoke all on function public.brain_session_start(uuid[], text, uuid), public.brain_session_end(uuid), public.brain_unchoose(uuid), public.brain_focus(),
  public.brain_choose(uuid, text, uuid, text, uuid, boolean, uuid, uuid) from public, anon;
grant execute on function public.brain_session_start(uuid[], text, uuid), public.brain_session_end(uuid), public.brain_unchoose(uuid), public.brain_focus(),
  public.brain_choose(uuid, text, uuid, text, uuid, boolean, uuid, uuid) to authenticated;

commit;
notify pgrst, 'reload schema';
