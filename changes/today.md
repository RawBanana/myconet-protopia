---
bump: minor
title: Today, your own first page
public:
  - The portal opens on Today - your turns on the schedule, your tasks and your circles' tasks. Tick a task off, change where it stands or write a note right there.
  - Tasks nobody has yet can be taken with one tap, by anyone who has joined.
  - On a phone, the bar at the bottom has the pages you use most - the schedule, the chat and the calendar for people living here; the board and the inbox for the team.
---
`/dashboard` is `m00-dashboard/TodayV4.tsx` for everyone who has joined and `NewcomerV4.tsx` before that. The phone tabs follow
the role (`core/lib/nav.ts › tabKeys`). Needs `instance/migrations/20270308900000_protopia_today.sql` (`task_take`, and
`update_my_task` for everyone on a task). Second brain: no new knowledge, the tasks stay where they are.
