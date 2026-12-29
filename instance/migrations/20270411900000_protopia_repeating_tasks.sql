-- Protopia: a task can repeat (every week, two weeks or month). Marking it done makes the next one, with the same
-- people, notes and tags, due on its next day; the next one shows on Today and on the calendar like any other task.
-- Taking "done" back removes the next one again, as long as nobody has touched it.
alter table public.deliverables add column if not exists repeats text;
alter table public.deliverables add column if not exists repeat_of uuid references public.deliverables(id) on delete set null;
alter table public.deliverables drop constraint if exists deliverables_repeats_check;
alter table public.deliverables add constraint deliverables_repeats_check check (repeats in ('week', 'two_weeks', 'month'));
create index if not exists deliverables_repeat_of on public.deliverables (repeat_of) where repeat_of is not null;

-- The first day after p_today, counted from p_from (so the 31st stays the last day of a short month, then the 31st again)
create or replace function private.next_repeat(p_from date, p_every text, p_today date)
 returns date language plpgsql immutable set search_path to ''
as $$
declare d date := p_from; n int := 0;
begin
  loop
    n := n + 1;
    d := (p_from + case p_every when 'week' then make_interval(weeks => n) when 'two_weeks' then make_interval(weeks => 2 * n) else make_interval(months => n) end)::date;
    exit when d > p_today or n > 600;
  end loop;
  return d;
end $$;
revoke all on function private.next_repeat(date, text, date) from public, anon, authenticated;

create or replace function private.task_repeats()
 returns trigger language plpgsql security definer set search_path to ''
as $$
declare v_next uuid; v_today date := private.community_today();
begin
  if new.status = 'done' and old.status <> 'done' and new.repeats is not null
     and not exists (select 1 from public.deliverables x where x.repeat_of = new.id) then
    insert into public.deliverables (project_id, initiative_id, title, assignee_id, assignee_name, people, circle, team_id, priority, notes, tags,
                                     due_date, due_time, status, progress, source, created_by, repeats, repeat_of)
    values (new.project_id, new.initiative_id, new.title, new.assignee_id, new.assignee_name, new.people, new.circle, new.team_id, new.priority, new.notes, new.tags,
            private.next_repeat(coalesce(new.due_date, v_today), new.repeats, v_today), new.due_time, 'backlog', 0, 'person', new.created_by, new.repeats, new.id)
    returning id into v_next;
    -- Whoever was given this task by the team was given the next one too
    insert into private.task_given (task_id, profile_id) select v_next, g.profile_id from private.task_given g where g.task_id = new.id on conflict do nothing;
  elsif old.status = 'done' and new.status <> 'done' then
    delete from public.deliverables x where x.repeat_of = new.id and x.status = 'backlog' and x.updated_at = x.created_at;
  end if;
  return null;
end $$;
revoke all on function private.task_repeats() from public, anon, authenticated;
drop trigger if exists task_repeats on public.deliverables;
create trigger task_repeats after update of status on public.deliverables for each row execute function private.task_repeats();
