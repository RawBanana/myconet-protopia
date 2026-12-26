-- Tasks, projects and the weekly schedule: read rules for people who are part of the community.
-- That is: member and up, on site now, a confirmed stay to come, days ahead on the rota, or an open task from the team
-- (private.task_given keeps which tasks the team gave; one taken with "Take it" or made in one's own project isn't).
-- Everyone also reads tasks given to them or made by them, their own projects, projects open for collaborators
-- (/agreements) and their own days on the rota. Who may change things does not change.
-- Runs after 20270315900000. Safe to run again.
begin;
set local lock_timeout = '5s';

-- ── Who was given a task by the team ──
create table if not exists private.task_given (
  task_id    uuid not null references public.deliverables (id) on delete cascade,
  profile_id uuid not null references public.user_profiles (id) on delete cascade,
  given_at   timestamptz not null default now(),
  primary key (task_id, profile_id)
);
create index if not exists task_given_profile on private.task_given (profile_id);
alter table private.task_given enable row level security;
revoke all on private.task_given from public, anon, authenticated;

create or replace function private.note_task_given()
 returns trigger language plpgsql security definer set search_path to ''
as $$
declare v_by uuid := (select auth.uid());
begin
  -- Given = by an admin or a lead, or by a background job (no signed-in person); never by the person to themselves
  if v_by is null or coalesce((select role in ('admin', 'circle_lead', 'project_lead') from public.user_profiles where id = v_by), false) then
    insert into private.task_given (task_id, profile_id)
    select new.id, up.id from public.user_profiles up
     where (up.id = new.assignee_id or up.id = any (new.people)) and up.id is distinct from v_by
       and (tg_op = 'INSERT' or not coalesce(up.id = old.assignee_id or up.id = any (old.people), false))
    on conflict do nothing;
  end if;
  -- Off the task: no longer given
  if tg_op = 'UPDATE' then
    delete from private.task_given g where g.task_id = new.id
       and g.profile_id is distinct from new.assignee_id and not coalesce(g.profile_id = any (new.people), false);
  end if;
  return null;
end $$;
revoke all on function private.note_task_given() from public, anon, authenticated;
drop trigger if exists note_task_given on public.deliverables;
create trigger note_task_given after insert or update of assignee_id, people on public.deliverables
  for each row execute function private.note_task_given();

-- Tasks people have already: given, unless it sits in a project of their own, or they were the last to change it since
-- "Take it" went live (25 Dec 2026, 23:00 UTC)
insert into private.task_given (task_id, profile_id)
select d.id, up.id from public.deliverables d
  join public.user_profiles up on up.id = d.assignee_id or up.id = any (d.people)
  left join public.projects pr on pr.id = d.project_id
 where not exists (select 1 from private.task_given) -- first run only
   and not coalesce(up.id in (pr.created_by, pr.lead_user_id), false)
   and not coalesce(d.updated_by = up.id and d.updated_at >= '2026-12-25 23:00+00', false)
on conflict do nothing;

create or replace function private.accepted_person(p uuid)
 returns boolean language sql stable security definer set search_path to ''
as $$
  select case
    when p is null then false
    when coalesce((select up.role in ('member', 'circle_lead', 'project_lead', 'advisor', 'admin')
                     from public.user_profiles up where up.id = p), false) then true
    else exists (select 1 from public.stays s join public.stay_people sp on sp.stay_id = s.id
                  where sp.profile_id = p and s.stage in ('confirmed', 'deposit_paid', 'fully_paid', 'arriving', 'on_site')
                    and (s.check_out is null or s.check_out >= private.community_today()))
      or exists (select 1 from private.on_site_now() o where o.profile_id = p)
      or exists (select 1 from public.schedule_slots x where x.profile_id = p and x.day >= private.community_today())
      or exists (select 1 from public.schedule_regulars r where r.profile_id = p and (r.ends_on is null or r.ends_on >= private.community_today()))
      or exists (select 1 from private.task_given g join public.deliverables d on d.id = g.task_id
                  where g.profile_id = p and d.status <> 'done')
  end
$$;
revoke all on function private.accepted_person(uuid) from public, anon, authenticated;

create or replace function private.i_am_accepted()
 returns boolean language sql stable security definer set search_path to ''
as $$ select private.accepted_person((select auth.uid())) $$;
revoke all on function private.i_am_accepted() from public, anon;
grant execute on function private.i_am_accepted() to authenticated;

drop policy if exists "deliverables: signed-in people read" on public.deliverables;
drop policy if exists "deliverables: accepted people read" on public.deliverables;
create policy "deliverables: accepted people read" on public.deliverables for select to authenticated
  using ((select private.i_am_accepted()) or assignee_id = (select auth.uid()) or created_by = (select auth.uid())
         or (select auth.uid()) = any (people));
-- Adding, changing and deleting: still decided by the "... need a project manager" rules.
drop policy if exists del_write_auth on public.deliverables;
drop policy if exists "deliverables: managers write" on public.deliverables;
drop policy if exists "deliverables: managers add" on public.deliverables;
drop policy if exists "deliverables: managers edit" on public.deliverables;
drop policy if exists "deliverables: managers delete" on public.deliverables;
create policy "deliverables: managers add" on public.deliverables for insert to authenticated with check (true);
create policy "deliverables: managers edit" on public.deliverables for update to authenticated using (true) with check (true);
create policy "deliverables: managers delete" on public.deliverables for delete to authenticated using (true);

drop policy if exists "projects: signed-in people read" on public.projects;
drop policy if exists "projects: accepted people read" on public.projects;
create policy "projects: accepted people read" on public.projects for select to authenticated
  using ((select private.i_am_accepted()) or open_for_collaborators or created_by = (select auth.uid())
         or lead_user_id = (select auth.uid()) or (select auth.uid()) = any (people));

drop policy if exists "project updates: signed-in people read" on public.project_updates;
drop policy if exists "project updates: accepted people read" on public.project_updates;
create policy "project updates: accepted people read" on public.project_updates for select to authenticated
  using ((select private.i_am_accepted()) or user_id = (select auth.uid()));

do $$
declare t text; own text;
begin
  foreach t in array array['schedule_regulars', 'schedule_slots', 'schedule_days_off', 'schedule_crew_weeks'] loop
    own := case when t = 'schedule_crew_weeks' then '' else ' or profile_id = (select auth.uid())' end;
    execute format('drop policy if exists "schedule: signed in reads" on public.%I', t);
    execute format('drop policy if exists "schedule: accepted people read" on public.%I', t);
    execute format('create policy "schedule: accepted people read" on public.%I for select to authenticated using ((select private.i_am_accepted())%s)', t, own);
  end loop;
end $$;

-- First names of who is on site each day: for the same people
create or replace function public.schedule_on_site(p_from date, p_to date)
 returns table (day date, profile_id uuid, name text, until date)
 language sql stable security definer set search_path to ''
as $$
  select d::date, h.profile_id, h.name, h.until
    from generate_series(p_from, least(p_to, p_from + 90), interval '1 day') d,
         lateral private.schedule_here(d::date) h
   where (select private.i_am_accepted())
   order by 1, 3
$$;

commit;
