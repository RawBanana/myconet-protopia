-- Protopia: the Operations board stands in the order of events (Roux, 29 Dec 2026).
--
-- A task's place comes from its project, and a project's from the step it belongs to (brain_steps.initiative_id). People
-- can say otherwise, for a task or a whole project: who, why, and whether it was agreed together is kept, and it stays
-- until someone changes it.
--
--   board_places     what people said, one active row per task or project; replaced and lifted ones stay as history
--   board_order      the steps with their state, and the active places: what the board sorts by (everyone signed in; the
--                    names of the steps after the next one only for the team, as on /order)
--   board_place      gives a place: first, with a step, where the order puts it anyway, last; or lifts it (team only)
--   data gap 'project_place'   an active project with open tasks and no place is asked about, on WhatsApp too while there are five or fewer
--
-- Run after 20270405900000. Nothing on the board changes by running this. Safe to run again.

begin;

create table if not exists public.board_places (
  id        uuid primary key default gen_random_uuid(),
  -- card: a bigger task (projects). task: a task of its own or a subtask (deliverables). project: initiatives
  kind      text not null check (kind in ('card', 'task', 'project')),
  ref_id    uuid not null,
  -- order: someone looked, and it stays where the order puts it. For a project with no step: it isn't part of the order
  place     text not null check (place in ('first', 'step', 'order', 'last')),
  -- Empty after its step was deleted: then it's asked again
  step_id   uuid references public.brain_steps(id) on delete set null,
  reason    text not null check (length(btrim(reason)) between 1 and 300),
  -- Agreed together, not one person's call
  agreed    boolean not null default false,
  set_at    timestamptz not null default now(),
  set_by    uuid references public.user_profiles(id) on delete set null,
  ended_at  timestamptz,
  ended_by  uuid references public.user_profiles(id) on delete set null
);
create unique index if not exists board_places_one on public.board_places (kind, ref_id) where ended_at is null;
create index if not exists board_places_step on public.board_places (step_id);
create index if not exists board_places_set_by on public.board_places (set_by);
create index if not exists board_places_ended_by on public.board_places (ended_by);

alter table public.board_places enable row level security;
revoke all on public.board_places from anon, authenticated;
grant select on public.board_places to authenticated;
grant all on public.board_places to service_role;
drop policy if exists "board places: the team reads" on public.board_places;
create policy "board places: the team reads" on public.board_places for select to authenticated using ((select private.year_team()));
do $$ begin
  if to_regprocedure('private.watch_for_portal(text)') is not null then perform private.watch_for_portal('board_places'); end if;
end $$;

-- ── Reading ──────────────────────────────────────────────────────────────────
-- Every step with where it stands: the path as private.schedule_step_states says, then the layer underneath, the goal and
-- what's parked (the same rule as path() in web/src/modules/brain/lib.ts)
create or replace function private.board_steps()
 returns table (id uuid, title text, state text, initiative_id uuid, n bigint)
 language sql stable security definer set search_path to ''
as $$
  select x.step_id, x.title, x.state, x.initiative_id, x.ord from private.schedule_step_states() with ordinality x(step_id, title, state, initiative_id, ord)
  union all
  select s.id, s.title,
         case when s.parked then 'parked' when s.layer = 'goal' then 'later'
              when exists (select 1 from public.brain_checks c where c.step_id = s.id) and not exists (
                select 1 from public.brain_checks c where c.step_id = s.id and not
                  case when c.measure is null then c.done_at is not null
                       else coalesce((select case when c.op = '>=' then r.value >= c.target else r.value <= c.target end
                                        from public.brain_readings r where r.measure = c.measure order by r.day desc limit 1), false) end)
              then 'holds' else 'slipping' end,
         s.initiative_id, 1000 + row_number() over (order by s.sort, s.title)
    from public.brain_steps s where s.parked or s.layer <> 'path'
$$;
revoke all on function private.board_steps() from public, anon, authenticated;

create or replace function public.board_order()
 returns jsonb language plpgsql stable security definer set search_path to ''
as $$
declare v_team boolean := coalesce((select private.year_team()), false);
begin
  if (select auth.uid()) is null then return null; end if;
  return jsonb_build_object('team', v_team,
    'steps', (select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'title', case when v_team or s.state in ('now', 'next') then s.title end,
                'state', s.state, 'project', s.initiative_id) order by s.n), '[]') from private.board_steps() s),
    'places', (select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'kind', p.kind, 'ref', p.ref_id, 'place', p.place, 'step', p.step_id,
                'reason', p.reason, 'agreed', p.agreed, 'at', p.set_at, 'by', private.first_name(p.set_by)) order by p.set_at), '[]')
                 from public.board_places p where p.ended_at is null));
end $$;

-- ── Changing ─────────────────────────────────────────────────────────────────
create or replace function private.board_place_set(p_kind text, p_ref uuid, p_place text, p_step uuid, p_reason text, p_agreed boolean, p_by uuid)
 returns uuid language plpgsql security definer set search_path to ''
as $$
declare v uuid; i public.initiatives;
begin
  -- One at a time for the same thing: two people answering together leave one answer
  perform pg_advisory_xact_lock(hashtext('board-place:' || p_ref::text));
  if not (case p_kind when 'card' then exists (select 1 from public.projects where id = p_ref)
                      when 'task' then exists (select 1 from public.deliverables where id = p_ref)
                      when 'project' then exists (select 1 from public.initiatives where id = p_ref) else false end) then
    raise exception 'That is gone from the board.' using errcode = 'P0002';
  end if;
  if p_place = 'step' and not exists (select 1 from public.brain_steps where id = p_step) then
    raise exception 'That step is gone. Choose another one.' using errcode = 'P0002';
  end if;
  if p_place is not null and p_place <> 'own' and coalesce(btrim(p_reason), '') = '' then
    raise exception 'Say why, so others understand it later.' using errcode = '22023';
  end if;
  if p_place = 'own' then
    if p_kind <> 'project' then raise exception 'Only a project can be a step of its own.' using errcode = '22023'; end if;
    if exists (select 1 from public.brain_steps where initiative_id = p_ref) then raise exception 'That project is already behind a step.' using errcode = 'P0001'; end if;
  end if;
  update public.board_places set ended_at = now(), ended_by = p_by where kind = p_kind and ref_id = p_ref and ended_at is null;
  if p_place = 'own' then
    select * into i from public.initiatives where id = p_ref;
    insert into public.brain_steps (title, why, lead_id, initiative_id, created_by)
      values (left(i.title, 120), left(i.description, 600), i.lead_user_id, i.id, p_by) returning id into v;
    perform private.brain_place_step(v, case when p_step is null then 'later' else 'next' end, p_step);
  elsif p_place is not null then
    insert into public.board_places (kind, ref_id, place, step_id, reason, agreed, set_by)
      values (p_kind, p_ref, p_place, case when p_place = 'step' then p_step end, left(btrim(p_reason), 300), coalesce(p_agreed, false), p_by) returning id into v;
  end if;
  return v;
end $$;
revoke all on function private.board_place_set(text, uuid, text, uuid, text, boolean, uuid) from public, anon, authenticated;

-- p_place: first, step (with p_step), order, last; own (a project becomes a step of its own, right after p_step, or at the
-- end without one); empty lifts what was said. Returns the place, or the new step
create or replace function public.board_place(p_kind text, p_ref uuid, p_place text default null, p_step uuid default null, p_reason text default null, p_agreed boolean default false)
 returns uuid language plpgsql security definer set search_path to ''
as $$
begin
  if not coalesce((select private.year_team()), false) then raise exception 'Only the team can change the order of the board.' using errcode = '42501'; end if;
  return private.board_place_set(p_kind, p_ref, p_place, p_step, p_reason, p_agreed, (select auth.uid()));
end $$;
revoke all on function public.board_order(), public.board_place(text, uuid, text, uuid, text, boolean) from public, anon;
grant execute on function public.board_order(), public.board_place(text, uuid, text, uuid, text, boolean) to authenticated;

-- What's deleted takes its place with it
create or replace function private.board_place_gone()
 returns trigger language plpgsql security definer set search_path to ''
as $$ begin delete from public.board_places where kind = tg_argv[0] and ref_id = old.id; return null; end $$;
revoke all on function private.board_place_gone() from public, anon, authenticated;
drop trigger if exists board_place_gone on public.projects;
create trigger board_place_gone after delete on public.projects for each row execute function private.board_place_gone('card');
drop trigger if exists board_place_gone on public.deliverables;
create trigger board_place_gone after delete on public.deliverables for each row execute function private.board_place_gone('task');
drop trigger if exists board_place_gone on public.initiatives;
create trigger board_place_gone after delete on public.initiatives for each row execute function private.board_place_gone('project');

-- ── The question ─────────────────────────────────────────────────────────────
alter table public.data_gaps drop constraint if exists data_gaps_kind_check;
alter table public.data_gaps add constraint data_gaps_kind_check check (kind in ('email', 'phone', 'leaving', 'diet', 'event_lead', 'event_people', 'event_price',
  'project_lead', 'step_lead', 'other', 'stay_price', 'stay_price_check', 'stay_paid', 'project_place'));

-- "Where does the project X stand?", with the steps there are to choose from
create or replace function private.board_place_question(p_about text, es boolean)
 returns text language sql stable security definer set search_path to ''
as $$
  select case when es then '¿dónde va el proyecto "' || p_about || '" en el orden de eventos: ' else 'where does the project "' || p_about || '" stand in the order of events: ' end
      || coalesce(string_agg(case when es then 'con "' else 'with "' end || s.title || case s.state when 'now' then case when es then '" (ahora), ' else '" (now), ' end
                                                                       else case when es then '" (siguiente), ' else '" (next), ' end end, '' order by s.n), '')
      || case when es then 'como paso propio al final, o fuera del orden?' else 'as a step of its own at the end, or not part of the order?' end
    from private.board_steps() s where s.state in ('now', 'next')
$$;
revoke all on function private.board_place_question(text, boolean) from public, anon, authenticated;

-- An answer in words: {"place": …, "step": …}, or null when it can't be told
create or replace function private.board_read_place(p text)
 returns jsonb language plpgsql stable security definer set search_path to ''
as $$
declare t text := lower(btrim(coalesce(p, ''))); v uuid[];
begin
  if t = '' then return null; end if;
  select array_agg(s.id) into v from private.board_steps() s where s.state <> 'parked' and position(lower(s.title) in t) > 0;
  if cardinality(v) = 1 then return jsonb_build_object('place', 'step', 'step', v[1]); end if;
  if v is not null or t ~ '\mnot (now|next)\M' then return null; end if;
  if t ~ '^no[.!]?$' or t ~ '\m(not part|outside|none|neither|everyday|fuera|ninguno)\M' then return '{"place": "order"}'; end if;
  if t ~ '\m(own|end|last|propio|final)\M' then return '{"place": "own"}'; end if;
  select array_agg(s.id) into v from private.board_steps() s
   where (s.state = 'now' and t ~ '\m(now|current|ahora|actual)\M') or (s.state = 'next' and t ~ '\m(next|siguiente)\M');
  if cardinality(v) = 1 then return jsonb_build_object('place', 'step', 'step', v[1]); end if;
  return null;
end $$;
revoke all on function private.board_read_place(text) from public, anon, authenticated;

-- What an answer changed: {"place": id} or {"step": id}
create or replace function private.board_place_fill(p_project uuid, p_text text, p_by uuid)
 returns jsonb language plpgsql security definer set search_path to ''
as $$
declare r jsonb := private.board_read_place(p_text); v uuid;
begin
  if r is null then return null; end if;
  v := private.board_place_set('project', p_project, r->>'place', (r->>'step')::uuid, 'Answered: ' || left(btrim(p_text), 280), false, p_by);
  return jsonb_build_object(case when r->>'place' = 'own' then 'step' else 'place' end, v);
end $$;
revoke all on function private.board_place_fill(uuid, text, uuid) from public, anon, authenticated;

create or replace function private.board_place_undo(p_saved jsonb, p_by uuid)
 returns void language sql security definer set search_path to ''
as $$
  update public.board_places set ended_at = now(), ended_by = p_by where id = (p_saved->>'place')::uuid and ended_at is null;
  -- A step someone has worked on since stays
  delete from public.brain_steps s where s.id = (p_saved->>'step')::uuid and not exists (select 1 from public.brain_checks c where c.step_id = s.id);
$$;
revoke all on function private.board_place_undo(jsonb, uuid) from public, anon, authenticated;

-- Active projects with work to do and no place. Nothing is asked before there is an order
create or replace function private.board_place_gaps()
 returns table (id uuid, title text) language sql stable security definer set search_path to ''
as $$
  select i.id, i.title from public.initiatives i
   where i.status = 'active' and exists (select 1 from private.schedule_step_states() s where s.state in ('now', 'next'))
     and not exists (select 1 from public.brain_steps s where s.initiative_id = i.id)
     and not exists (select 1 from public.board_places p where p.kind = 'project' and p.ref_id = i.id and p.ended_at is null
                        and not (p.place = 'step' and p.step_id is null))
     and (exists (select 1 from public.projects c where c.initiative_id = i.id and c.status in ('backlog', 'in_progress', 'review'))
       or exists (select 1 from public.deliverables d where d.initiative_id = i.id and d.project_id is null and not d.needs_review and d.status in ('backlog', 'in_progress', 'review')))
$$;
revoke all on function private.board_place_gaps() from public, anon, authenticated;

-- Changes only the lines it names, whatever else those functions hold by now
create or replace function pg_temp.edit(p_fn text, p_done text, variadic p text[]) returns void language plpgsql as $$
declare f text := pg_get_functiondef(p_fn::regprocedure); i int;
begin
  if position(p_done in f) > 0 then return; end if;
  for i in 1 .. array_length(p, 1) by 2 loop
    if position(p[i] in f) = 0 then raise exception '% differs: %', p_fn, p[i]; end if;
    f := replace(f, p[i], p[i + 1]);
  end loop;
  execute f;
end $$;

do $$
declare v_cols text;
begin
  -- The columns data_gaps_now returns by now, empty but for the ones this fills
  select string_agg(case a.name when 'key' then '''project_place:'' || x.id' when 'kind' then '''project_place''' when 'about' then 'left(x.title, 160)'
                                when 'initiative_id' then 'x.id' when 'priority' then '4::smallint' else 'null::' || format_type(a.type, null) end, ', ' order by a.n)
    into v_cols
    from pg_proc p, lateral unnest(p.proargnames, p.proallargtypes, p.proargmodes) with ordinality a(name, type, mode, n)
   where p.oid = 'private.data_gaps_now()'::regprocedure and a.mode = 't';
  perform pg_temp.edit('private.data_gaps_now()', 'board_place_gaps', 'where b.lead_id is null and i.lead_user_id is null',
    'where b.lead_id is null and i.lead_user_id is null
  union all select ' || v_cols || ' from private.board_place_gaps() x');
end $$;
select pg_temp.edit('private.data_gap_text(public.data_gaps,uuid,text)', 'board_place_question',
  'when ''project_lead'' then ''¿quién', 'when ''project_place'' then private.board_place_question(g.about, true)
        when ''project_lead'' then ''¿quién',
  'when ''project_lead'' then ''who', 'when ''project_place'' then private.board_place_question(g.about, false)
        when ''project_lead'' then ''who');
select pg_temp.edit('private.data_gap_fill(uuid,text,text,uuid,text)', 'board_place_fill',
  'elsif g.kind = ''event_people'' then', 'elsif g.kind = ''project_place'' then
    v_new := private.board_place_fill(g.initiative_id, t, p_by);
  elsif g.kind = ''event_people'' then');
select pg_temp.edit('public.data_gap_act(uuid,text,uuid)', 'board_place_undo',
  'elsif g.kind = ''project_lead'' then', 'elsif g.kind = ''project_place'' then perform private.board_place_undo(g.saved->''new'', me);
      elsif g.kind = ''project_lead'' then');
-- More than five at once is a pile, not a question: then they wait on the board and on Data gaps, and WhatsApp leaves them
select pg_temp.edit('private.data_gaps_sweep()', 'project_place',
  'and not (d.kind = ''step_lead'' and d.priority > 1)', 'and not (d.kind = ''step_lead'' and d.priority > 1)
       and not (d.kind = ''project_place'' and (select count(*) from public.data_gaps h where h.kind = ''project_place'' and h.status in (''open'', ''asked'', ''check'')) > 5)');
select pg_temp.edit('private.data_gap_askers(public.data_gaps)', 'project_place', '''project_lead'', ''step_lead''', '''project_lead'', ''project_place'', ''step_lead''');
select pg_temp.edit('private.data_gap_short(text,boolean)', 'project_place', 'else p_kind end',
  'when ''project_place'' then case when p_es then ''lugar en el orden'' else ''place in the order'' end else p_kind end');

-- On WhatsApp and for connected AI apps (public.hub_call)
insert into private.hub_tables (name, about, hide, ops, ask, cols, after) values
  ('board_places', 'where people put a task or project in the order of the Operations board, and why; ended_at empty is what counts now', '{}', '{}', '{}', '{}', null)
on conflict (name) do update set about = excluded.about;
insert into private.hub_actions (name, fn, about, looks, ask, after) values
  ('board_place', 'public.board_place', 'move a task or project on the Operations board against the order of events. p_kind: card (projects), task (deliverables) or project (initiatives). p_place: first, step (with p_step from brain_steps), order (leave it where the order puts it), last, own (a project becomes a step of its own after p_step), or leave it out to go back to the order. p_reason says why; p_agreed true only when they say it was agreed together', false, true, null)
on conflict (name) do update set fn = excluded.fn, about = excluded.about, ask = excluded.ask;

commit;
notify pgrst, 'reload schema';
