---
bump: minor
title: Who's here today, and jobs for the whole week
public:
  - On the schedule's "People and days off", the team can set which weekdays someone is here, such as staff from Monday to Friday. On the other days they get no turns and the kitchen doesn't count them.
  - People says "Away today" for someone who has a place here but isn't here today, with the day they're back.
  - Roles on the schedule are for a whole week. The portal gives each to one person, someone else each week, and shows them on every day. Cooking and cleaning stay day by day.
  - Where nobody could be found for a role, whoever is here can take it with one tap. The team can change who has a role for the rest of the week in one go.
---
Roux (1 Jan 2027): some people are only here on weekdays, and the portal should know who is away. `schedule/SchedulePage.tsx` ("Here on"), `schedule/store.ts`, `people/lenses.ts`
(`whereToday`), `people/board-server.ts`, `people/words.ts`, `inbox/people-line.ts`. Kitchen headcount, "On site now" and the brain's count of people on site follow the same rule.
What someone may open in the portal stays the same while they're away.
Roux, same day: most jobs apart from cooking and cleaning are weekly, given out by the portal and varied each week. `schedule_duties.weekly_from`, `private.schedule_week_jobs`, `public.schedule_sign_up`,
`schedule/SignUp.tsx`, `store.ts` (`weekJob`, `swapWeek`), `api/schedule` (`sign_up`, `job_week`). Meals and crews are picked as before; a job counts as one turn for someone with a most-a-week number.
Migrations: `instance/migrations/20270523900000_protopia_here_days.sql` (`schedule_people.here_days`), `20270524900000_protopia_here_and_weekly_jobs.sql`, `20270525900000_protopia_schedule_a_week_at_a_time.sql` (the daily job does one week per run).
