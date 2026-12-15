-- More than one person on a task (Protopia's board review, 15 Dec 2026: "How do you add someone else? You can't …
-- Especially here, it's important because there's many tasks required").
-- A task keeps one lead (projects.lead_user_id) and a subtask one person it's assigned to (deliverables.assignee_id);
-- `people` is everyone else on it. Same row rules as the rest of the row: whoever may edit the task may change it.
alter table public.projects add column if not exists people uuid[] not null default '{}';
alter table public.deliverables add column if not exists people uuid[] not null default '{}';

comment on column public.projects.people is 'Others on the task besides its lead (user_profiles ids)';
comment on column public.deliverables.people is 'Others on the subtask besides the person it is assigned to (user_profiles ids)';

-- "My tasks" and the morning check-ins look people up in it
create index if not exists projects_people_idx on public.projects using gin (people);
create index if not exists deliverables_people_idx on public.deliverables using gin (people);
