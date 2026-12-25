-- The first page of the portal is each person's own day (Roux, 25 Dec 2026): their turns on the schedule, their tasks and
-- their circles' tasks. Two things people who aren't leads need for it, both only on a task's own row:
--
--   public.task_take(task, take)   a task nobody has yet: someone who has joined takes it (never a draft, an idea, or one
--                                  held for a named person). With take = false they put it back, within an hour of
--                                  their own last change to it: the Undo on the page, not a way to drop a task a lead gave them
--   public.update_my_task          its status and notes, now also by everyone else on the task (deliverables.people),
--                                  not only the person it's assigned to
--   schedule_duties.circle         the cleaning, garden, farm and building duties get their circle (meals and hospitality had theirs), so
--                                  whoever is on one this week sees that circle's tasks. Only where none was set
--
-- Every change is stamped with who made it (updated_by, 20261226000000). Safe to run again.

begin;

create or replace function public.task_take(p_task uuid, p_take boolean default true)
 returns void language plpgsql security definer set search_path to ''
as $$
declare
  v_me uuid := (select auth.uid());
begin
  if v_me is null or coalesce((select private.my_role()), 'explorer') not in ('joining', 'member', 'circle_lead', 'project_lead', 'advisor', 'admin') then
    raise exception 'Join the community to take a task' using errcode = '42501';
  end if;
  if p_take then
    -- One statement, so two people tapping at once can't both get it
    update public.deliverables set assignee_id = v_me
     where id = p_task and assignee_id is null and nullif(trim(assignee_name), '') is null
       and status in ('backlog', 'in_progress', 'review') and not coalesce(needs_review, false);
    if not found then raise exception 'Someone already has this task, or it isn''t open any more' using errcode = 'P0001'; end if;
  else
    update public.deliverables set assignee_id = null
     where id = p_task and assignee_id = v_me and updated_by = v_me and updated_at > now() - interval '1 hour';
    if not found then raise exception 'Ask a circle lead to give this task to someone else' using errcode = '42501'; end if;
  end if;
end $$;

revoke all on function public.task_take(uuid, boolean) from public, anon;
grant execute on function public.task_take(uuid, boolean) to authenticated;

create or replace function public.update_my_task(p_task uuid, p_status text, p_notes text)
 returns void language plpgsql security definer set search_path to ''
as $$
begin
  if p_status is not null and p_status not in ('later', 'pending', 'backlog', 'in_progress', 'review', 'done') then
    raise exception 'Unknown status %', p_status using errcode = '22023';
  end if;
  update public.deliverables
     set status = coalesce(p_status, status),
         notes = case when p_notes is null then notes else nullif(left(p_notes, 5000), '') end
   where id = p_task and (assignee_id = (select auth.uid()) or (select auth.uid()) = any (people));
  if not found then
    raise exception 'Only the people on this task can update it here' using errcode = '42501';
  end if;
end $$;

revoke all on function public.update_my_task(uuid, text, text) from public, anon;
grant execute on function public.update_my_task(uuid, text, text) to authenticated;

update public.schedule_duties d set circle = v.circle
  from (values ('Cleaning crew: kitchen', 'cleaning'), ('Dorm bathroom lead', 'cleaning'), ('Walkway sweeper', 'cleaning'), ('Compost toilets: art house', 'cleaning'),
               ('Surface overlord', 'cleaning'), ('Sweeping overlord', 'cleaning'), ('Yoga shala: bathroom + sweep', 'cleaning'),
               ('Garden gnome: chickens + compost', 'farming'), ('Garden crew', 'farming'), ('Farm crew', 'farming'), ('Building crew', 'infrastructure'), ('Kombucha guide', 'kitchen')) v(name, circle)
 where d.name = v.name and d.circle is null and exists (select 1 from public.circles c where c.slug = v.circle);

commit;
notify pgrst, 'reload schema';
