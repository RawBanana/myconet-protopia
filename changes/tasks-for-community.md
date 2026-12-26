---
bump: patch
title: Tasks, projects and the schedule are for the community
public:
  - Sign in to see tasks and projects.
  - The whole board and the weekly schedule open once you're part of the community - a member, staying here, with a confirmed stay, on the schedule, or with a task from the team. Your own tasks and days always show.
---
`instance/migrations/20270315900000_protopia_tasks_signed_in_only.sql` and `20270315900100_protopia_team_work_for_community.sql`:
read rules on `deliverables`, `projects`, `project_updates` and the schedule tables ask `private.i_am_accepted()`. Who may
change things is the same. Second brain: no new knowledge.
