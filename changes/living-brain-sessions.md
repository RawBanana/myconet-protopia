---
bump: minor
title: Decide priorities together, and see first the tasks that matter now
public:
  - Your dashboard shows your tasks for what the community is doing now first. The rest is one tap away.
  - The core team can go through ideas, projects and tasks together, and give each one a place - now, next, later or dropped.
---
The team asked who decides priorities, and suggested a regular session. `/brain/session` starts from the current step and
the next one, then goes through what has no place in the order of events yet. People add their view, choose, and name who
takes it; the order and the board change right away, each choice can be undone, and the session is kept.
Second brain: the daily page (`living-brain.md`, leads) lists the latest decisions, without names.
Migration: `instance/migrations/20270303900000_protopia_brain_sessions.sql` (after `20270226900000`; `brain_focus` also needs
`20270301900000_protopia_schedule_week_plan.sql`).
