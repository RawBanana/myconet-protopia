-- Tasks, projects and project updates: read rules for signed-in people. Who may add, change or delete them is unchanged.
-- The rules are replaced and the grants kept: the public calendar asks for each event's project in the same question,
-- which would fail without the grant; signed out, an event simply has no project.
-- Safe to run again.
begin;
set local lock_timeout = '5s';

drop policy if exists del_read_all on public.deliverables;
drop policy if exists "deliverables: signed-in people read" on public.deliverables;
create policy "deliverables: signed-in people read" on public.deliverables
  for select to authenticated using (true);

drop policy if exists "anyone can view projects" on public.projects;
drop policy if exists "projects: signed-in people read" on public.projects;
create policy "projects: signed-in people read" on public.projects
  for select to authenticated using (true);

drop policy if exists "anyone can view updates" on public.project_updates;
drop policy if exists "project updates: signed-in people read" on public.project_updates;
create policy "project updates: signed-in people read" on public.project_updates
  for select to authenticated using (true);

commit;
