-- Protopia: scenarios of the order of events (Roux, 29 Dec 2026): try how things could run, to
-- improve the plan. The page: /order/scenarios.
--
--   brain_scenarios        one scenario: what would be different (who has what, who leads, the order, parked steps), and what
--                          is only supposed (who is here, someone new, something done). Saving one changes nothing else
--   brain_scenario_apply   makes it the plan: the steps and tasks change in one go, or not at all. What is only supposed
--                          never does. Keeps how it was
--   brain_scenario_undo    puts back what nobody has changed since
--
-- Who: the team (private.year_team()), as for the order itself. Run after 20270217900000. Nothing changes by running this.
-- Safe to run again.

begin;
set local lock_timeout = '5s';

create table if not exists public.brain_scenarios (
  id          uuid primary key default gen_random_uuid(),
  name        text not null check (length(btrim(name)) between 1 and 80),
  -- Who is here is read for this day; empty: today
  day         date,
  changes     jsonb not null default '{}' check (jsonb_typeof(changes) = 'object' and length(changes::text) <= 60000),
  created_at  timestamptz not null default now(),
  created_by  uuid default auth.uid() references public.user_profiles(id) on delete set null,
  updated_at  timestamptz not null default now(),
  updated_by  uuid references public.user_profiles(id) on delete set null,
  applied_at  timestamptz,
  applied_by  uuid references public.user_profiles(id) on delete set null,
  -- What making it the plan changed: [{ "kind", "id", "before", "after" }]
  applied     jsonb,
  undone_at   timestamptz
);
create index if not exists brain_scenarios_recent on public.brain_scenarios (updated_at desc);
drop trigger if exists brain_scenarios_touch on public.brain_scenarios;
create trigger brain_scenarios_touch before update on public.brain_scenarios for each row execute function private.brain_touch_by();

alter table public.brain_scenarios enable row level security;
revoke all on public.brain_scenarios from anon, authenticated;
grant select, delete on public.brain_scenarios to authenticated;
-- Whether it became the plan is written by the functions below only
grant insert (name, day, changes), update (name, day, changes) on public.brain_scenarios to authenticated;
grant all on public.brain_scenarios to service_role;
drop policy if exists "brain: the team reads" on public.brain_scenarios;
create policy "brain: the team reads" on public.brain_scenarios for select to authenticated using ((select private.year_team()));
drop policy if exists "brain: the team adds scenarios" on public.brain_scenarios;
create policy "brain: the team adds scenarios" on public.brain_scenarios for insert to authenticated with check ((select private.year_team()));
-- Once it was made the plan it stays as it was: a record of what changed
drop policy if exists "brain: the team changes scenarios" on public.brain_scenarios;
create policy "brain: the team changes scenarios" on public.brain_scenarios for update to authenticated
  using ((select private.year_team()) and applied_at is null) with check ((select private.year_team()));
drop policy if exists "brain: the team deletes scenarios" on public.brain_scenarios;
create policy "brain: the team deletes scenarios" on public.brain_scenarios for delete to authenticated
  using ((select private.year_team()) and applied_at is null);
do $$ begin
  if to_regprocedure('private.watch_for_portal(text)') is not null then perform private.watch_for_portal('brain_scenarios'); end if;
end $$;

-- An id, or null when it isn't one (someone new has "x-…")
create or replace function private.brain_uuid(p text)
 returns uuid language sql immutable set search_path to ''
as $$ select case when p ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then p::uuid end $$;
revoke all on function private.brain_uuid(text) from public, anon, authenticated;

create or replace function public.brain_scenario_apply(p_id uuid)
 returns int language plpgsql security definer set search_path to ''
as $$
declare
  me uuid := (select auth.uid());
  x public.brain_scenarios; e record; v_ref uuid; v_who uuid; v_before jsonb; v_log jsonb := '[]'; v_order uuid[];
begin
  if not (select private.year_team()) then raise exception 'Only the team can change the plan.' using errcode = '42501'; end if;
  select * into x from public.brain_scenarios where id = p_id for update;
  if x.id is null then raise exception 'That scenario is gone.' using errcode = 'P0002'; end if;
  if x.applied_at is not null then raise exception 'This scenario was already made the plan.' using errcode = 'P0001'; end if;

  -- Who has what. null: nobody. Someone new, or someone whose account is gone, is left out
  for e in select key, value from jsonb_each(case when jsonb_typeof(x.changes->'owners') = 'object' then x.changes->'owners' else '{}' end) order by key loop
    v_ref := private.brain_uuid(substr(e.key, strpos(e.key, '-') + 1));
    v_who := private.brain_uuid(e.value #>> '{}');
    continue when v_ref is null or (jsonb_typeof(e.value) <> 'null' and not exists (select 1 from public.user_profiles where id = v_who));
    v_before := null;
    if e.key like 'card-%' then
      select jsonb_build_object('who', p.lead_user_id) into v_before from public.projects p
       where p.id = v_ref and p.status <> 'done' and p.lead_user_id is distinct from v_who for update;
      continue when v_before is null;
      update public.projects set lead_user_id = v_who where id = v_ref;
      v_log := v_log || jsonb_build_object('kind', 'card', 'id', v_ref, 'before', v_before, 'after', jsonb_build_object('who', v_who));
    elsif e.key like 'task-%' then
      select jsonb_build_object('who', d.assignee_id, 'name', d.assignee_name) into v_before from public.deliverables d
       where d.id = v_ref and d.status <> 'done' and (d.assignee_id is distinct from v_who or (v_who is null and d.assignee_name is not null)) for update;
      continue when v_before is null;
      update public.deliverables set assignee_id = v_who, assignee_name = null where id = v_ref;
      v_log := v_log || jsonb_build_object('kind', 'task', 'id', v_ref, 'before', v_before, 'after', jsonb_build_object('who', v_who));
    end if;
  end loop;

  for e in select key, value from jsonb_each(case when jsonb_typeof(x.changes->'leads') = 'object' then x.changes->'leads' else '{}' end) order by key loop
    v_ref := private.brain_uuid(e.key);
    v_who := private.brain_uuid(e.value #>> '{}');
    continue when v_ref is null or (jsonb_typeof(e.value) <> 'null' and not exists (select 1 from public.user_profiles where id = v_who));
    v_before := null;
    select jsonb_build_object('who', s.lead_id) into v_before from public.brain_steps s where s.id = v_ref and s.lead_id is distinct from v_who for update;
    continue when v_before is null;
    update public.brain_steps set lead_id = v_who where id = v_ref;
    v_log := v_log || jsonb_build_object('kind', 'lead', 'id', v_ref, 'before', v_before, 'after', jsonb_build_object('who', v_who));
  end loop;

  for e in select key, value from jsonb_each(case when jsonb_typeof(x.changes->'parked') = 'object' then x.changes->'parked' else '{}' end) order by key loop
    v_ref := private.brain_uuid(e.key);
    continue when v_ref is null or jsonb_typeof(e.value) <> 'boolean';
    v_before := null;
    select jsonb_build_object('parked', s.parked) into v_before from public.brain_steps s where s.id = v_ref and s.parked <> (e.value #>> '{}')::boolean for update;
    continue when v_before is null;
    update public.brain_steps set parked = (e.value #>> '{}')::boolean where id = v_ref;
    v_log := v_log || jsonb_build_object('kind', 'parked', 'id', v_ref, 'before', v_before, 'after', jsonb_build_object('parked', e.value));
  end loop;

  -- The path in its new order. A step added since comes after the ones the scenario knows
  if jsonb_typeof(x.changes->'order') = 'array' then
    perform 1 from public.brain_steps where layer = 'path' for update;
    select array_agg(s.id order by o.n nulls last, s.sort, s.title) into v_order
      from public.brain_steps s left join lateral (
        select min(a.n) as n from jsonb_array_elements_text(x.changes->'order') with ordinality a(id, n) where a.id = s.id::text) o on true
     where s.layer = 'path';
    if v_order is distinct from (select array_agg(s.id order by s.sort, s.title) from public.brain_steps s where s.layer = 'path') then
      v_before := (select jsonb_object_agg(s.id, s.sort) from public.brain_steps s where s.layer = 'path');
      update public.brain_steps s set sort = o.n * 10 from unnest(v_order) with ordinality o(id, n) where s.id = o.id and s.sort <> o.n * 10;
      v_log := v_log || jsonb_build_object('kind', 'order', 'id', null, 'before', v_before,
        'after', (select jsonb_object_agg(s.id, s.sort) from public.brain_steps s where s.layer = 'path'));
    end if;
  end if;

  if jsonb_array_length(v_log) = 0 then raise exception 'There is nothing in it to change in the plan.' using errcode = 'P0001'; end if;
  update public.brain_scenarios set applied_at = now(), applied_by = me, applied = v_log, undone_at = null where id = x.id;
  return jsonb_array_length(v_log);
end $$;

-- Gives back how many changes it left alone because someone changed them since
create or replace function public.brain_scenario_undo(p_id uuid)
 returns int language plpgsql security definer set search_path to ''
as $$
declare
  x public.brain_scenarios; e jsonb; b jsonb; a jsonb; v_ref uuid; v_was uuid; n int; v_left int := 0;
begin
  if not (select private.year_team()) then raise exception 'Only the team can change the plan.' using errcode = '42501'; end if;
  select * into x from public.brain_scenarios where id = p_id for update;
  if x.id is null or x.applied_at is null or x.undone_at is not null then raise exception 'There is nothing to undo.' using errcode = 'P0002'; end if;
  for e in select value from jsonb_array_elements(x.applied) loop
    b := e->'before'; a := e->'after'; v_ref := (e->>'id')::uuid;
    -- Someone whose account is gone doesn't come back
    v_was := (select id from public.user_profiles where id = (b->>'who')::uuid);
    if e->>'kind' = 'card' then
      update public.projects set lead_user_id = v_was where id = v_ref and lead_user_id is not distinct from (a->>'who')::uuid;
    elsif e->>'kind' = 'task' then
      update public.deliverables set assignee_id = v_was, assignee_name = b->>'name'
       where id = v_ref and status <> 'done' and assignee_id is not distinct from (a->>'who')::uuid and assignee_name is null;
    elsif e->>'kind' = 'lead' then
      update public.brain_steps set lead_id = v_was where id = v_ref and lead_id is not distinct from (a->>'who')::uuid;
    elsif e->>'kind' = 'parked' then
      update public.brain_steps set parked = (b->>'parked')::boolean where id = v_ref and parked = (a->>'parked')::boolean;
    else
      -- The order goes back as a whole, or not at all
      if (select jsonb_object_agg(s.id, s.sort) from public.brain_steps s where s.layer = 'path') = a then
        update public.brain_steps s set sort = (b->>(s.id::text))::int where s.layer = 'path';
      else
        v_left := v_left + 1;
      end if;
      continue;
    end if;
    get diagnostics n = row_count;
    if n = 0 then v_left := v_left + 1; end if;
  end loop;
  update public.brain_scenarios set undone_at = now() where id = x.id;
  return v_left;
end $$;
revoke all on function public.brain_scenario_apply(uuid), public.brain_scenario_undo(uuid) from public, anon;
grant execute on function public.brain_scenario_apply(uuid), public.brain_scenario_undo(uuid) to authenticated;

comment on table public.brain_scenarios is 'Scenarios of the order of events (/order/scenarios): what if. Changes nothing until it is made the plan';
notify pgrst, 'reload schema';
commit;
