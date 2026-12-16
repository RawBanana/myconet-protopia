-- Protopia's board review, 15 Dec 2026: David left, and his open tasks still showed him as lead ("It still says David.
-- This keeps annoying me"). Roux takes them over. Open tasks only: what's done stays credited to David.
-- Data only. Finds both people by first name and stops unless each name is exactly one person.
do $$
declare
  david uuid;
  roux uuid;
  n int;
begin
  select count(*) into n from public.user_profiles where lower(first_name) = 'david';
  if n <> 1 then raise exception 'Expected one David, found %', n; end if;
  select id into david from public.user_profiles where lower(first_name) = 'david';

  select count(*) into n from public.user_profiles where lower(first_name) = 'roux';
  if n <> 1 then raise exception 'Expected one Roux, found %', n; end if;
  select id into roux from public.user_profiles where lower(first_name) = 'roux';

  -- Tasks (projects) David leads, or added and nobody else leads
  update public.projects set lead_user_id = roux
   where status not in ('done')
     and (lead_user_id = david or (lead_user_id is null and created_by = david));

  -- Subtasks and tasks of their own given to David
  update public.deliverables set assignee_id = roux, assignee_name = null
   where status <> 'done' and (assignee_id = david or (assignee_id is null and lower(trim(assignee_name)) = 'david'));
end $$;
