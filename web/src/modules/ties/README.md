# Ties

What holds the community together when people come and go. The database decides who sees what.

- `ties.ts`: reads `public.ties_now()` and words it, for Today and the bell.
- `Comings.tsx`: arrivals and departures this week, and who welcomes each arrival.
- `DayQuestions.tsx`: has someone arrived, has someone left: lines at the top of the same box, from that day until the team answers (`public.day_questions`, `day_answer`). Undo for an hour. `stays.arrived_at` and `left_at` are the team's word; the daily job moves a stay along without them.
- `StillComing.tsx`: arrivals to check, as lines of Today's "Needs the team" (`m00-dashboard/NeedsTeam.tsx`), with what others left behind and the suggestions.
- `HandoverPage.tsx` (`/handover`): what people leaving still hold. Shown from 10 days before their last day to 120 days after, unless another stay follows within 30 days or they keep it.
- `beat.ts`: a timed job outside the database says it ran. Jobs inside it are read from pg_cron by `private.pulse_check()`, every 10 minutes.
- A new timed job in pg_cron is watched by itself; give it words in `private.pulse_means()`.
