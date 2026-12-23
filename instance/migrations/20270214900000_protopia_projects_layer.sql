-- Projects: a layer above tasks (Roux, 21 Dec 2026: "we need to be able to handle projects better in the platform").
-- A project has a page, one lead, a start and a target date, and holds tasks from any circle: project -> tasks -> subtasks.
--
-- NAMES. public.projects already holds the board's TASKS (LEXICON.md, 20 Nov), so this table is public.initiatives.
-- On screen it says "project".
--
-- Nothing on the board changes: tasks, circles and who may edit a task stay as they are. Putting a task in a project is
-- an edit of the task, so the task's own row policies decide. Safe to run again.

begin;

create table if not exists public.initiatives (
  id           uuid primary key default gen_random_uuid(),
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  updated_by   uuid references auth.users (id) on delete set null,
  created_by   uuid default auth.uid() references public.user_profiles (id) on delete set null,
  title        text not null check (char_length(btrim(title)) between 1 and 120),
  description  text check (char_length(description) <= 5000),
  status       text not null default 'planned' check (status in ('planned', 'active', 'paused', 'done')),
  lead_user_id uuid references public.user_profiles (id) on delete set null,
  start_date   date,
  target_date  date,
  constraint initiatives_dates_in_order check (start_date is null or target_date is null or start_date <= target_date)
);
comment on table public.initiatives is 'Projects on screen: a layer above tasks. public.projects holds the tasks themselves';

create index if not exists initiatives_lead_idx on public.initiatives (lead_user_id) where lead_user_id is not null;

-- A task belongs to one project or none. Deleting a project keeps its tasks.
alter table public.projects
  add column if not exists initiative_id uuid references public.initiatives (id) on delete set null;
alter table public.deliverables
  add column if not exists initiative_id uuid references public.initiatives (id) on delete set null;
create index if not exists projects_initiative_idx on public.projects (initiative_id) where initiative_id is not null;
create index if not exists deliverables_initiative_idx on public.deliverables (initiative_id) where initiative_id is not null;
comment on column public.projects.initiative_id is 'The project (initiatives) this task is in';
comment on column public.deliverables.initiative_id is 'The project (initiatives) a task of its own is in; always null on a subtask, which follows its task';

-- A subtask is in its task's project, never in one of its own
create or replace function private.deliverables_initiative()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.project_id is not null then
    new.initiative_id := null;
  end if;
  return new;
end;
$$;
drop trigger if exists deliverables_initiative on public.deliverables;
create trigger deliverables_initiative
  before insert or update of project_id, initiative_id on public.deliverables
  for each row execute function private.deliverables_initiative();

drop trigger if exists initiatives_stamp_change on public.initiatives;
create trigger initiatives_stamp_change
  before update on public.initiatives
  for each row execute function private.stamp_change();

-- Who: anyone signed in reads; admins, circle leads and task leads start one; its lead, whoever started it and admins
-- change or delete it.
alter table public.initiatives enable row level security;
revoke all on public.initiatives from anon;
grant select, insert, update, delete on public.initiatives to authenticated;
grant all on public.initiatives to service_role;

drop policy if exists "initiatives: signed-in people read" on public.initiatives;
create policy "initiatives: signed-in people read" on public.initiatives for select to authenticated
  using (true);
drop policy if exists "initiatives: leads and admins start one" on public.initiatives;
create policy "initiatives: leads and admins start one" on public.initiatives for insert to authenticated
  with check (created_by = (select auth.uid()) and (select private.my_role()) in ('admin', 'circle_lead', 'project_lead'));
drop policy if exists "initiatives: its lead and admins change it" on public.initiatives;
create policy "initiatives: its lead and admins change it" on public.initiatives for update to authenticated
  using ((select private.my_role()) = 'admin' or (select auth.uid()) in (created_by, lead_user_id))
  with check ((select private.my_role()) = 'admin' or (select auth.uid()) in (created_by, lead_user_id));
drop policy if exists "initiatives: its lead and admins delete it" on public.initiatives;
create policy "initiatives: its lead and admins delete it" on public.initiatives for delete to authenticated
  using ((select private.my_role()) = 'admin' or (select auth.uid()) in (created_by, lead_user_id));

commit;

notify pgrst, 'reload schema';
