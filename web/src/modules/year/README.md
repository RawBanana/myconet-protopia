# The year (`/calendar/year`) and Coming up (`/coming-up`)

`YearClient.tsx` draws the year in three layers and lists held dates and ideas; `ItemModal.tsx` adds and changes one.
`ComingUp.tsx` is the public page, and `/api/coming-up` saves an "I'm interested". `gate.ts` says who is on the team
(also used by `modules/core-team`). Logic without React is in `lib.ts`, tested in `lib.test.ts`.

The rules live in the database (`instance/migrations/20270216900000_protopia_year_and_core_team.sql`): leads add ideas,
only admins hold, confirm or say yes, and a confirmed program keeps its own entry on the public calendar. Someone who
isn't on the team reads only `public.coming_up()`: never a lead, note, price, count or an unsettled date.
