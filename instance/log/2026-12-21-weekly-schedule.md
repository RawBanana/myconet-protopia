# 2026-12-21 — Weekly schedule in the portal (/schedule): built, NOT applied or deployed yet
- Roux (21 Dec): the kitchen whiteboard becomes part of the portal. Next week up by Sunday, anyone can look ahead, filled
  from who is on site (stay dates + the team's word in `presence`), configurable duties because the roles change.
  Changes are raised in person; the team edits cells by hand.
- Code: `web/src/modules/schedule/` (page, store, gate, tests), `/schedule`, `/api/schedule`, module `schedule` in
  `instance/config.jsonc`, menu item under You.
- Migrations: `instance/migrations/20270210900000_protopia_weekly_schedule.sql` (tables, `private.on_site_on(day)`,
  fill/build/publish/set_cell, daily cron `protopia-weekly-schedule` 12:00 UTC) and
  `20270210900100_protopia_weekly_schedule_board.sql` (the board of 21 Dec: regulars, this week's cells, RJ/Marius/Ciara
  marked on site from 21 Dec). Tested on local Postgres 16 with stubs; not applied to live yet (waits on Roux).
- Days off (Roux, 21 Dec: Xenia off Thu 24 + Fri 25 for Christmas): `schedule_days_off`, anyone, both days included;
  they get nothing those days and their regular duties are covered from who is on site. Team adds them on /schedule.
- Stay types (Roux, 21 Dec: people stay for different reasons; if they shouldn't do things, they shouldn't):
  `20270210900200_protopia_schedule_stay_types.sql` adds Team and Staff types, `schedule_type_rules` per type (on the
  rota, most slots a week, meals/crew) and each person's own word in `schedule_people`. Seeded so nothing changes.
- Roux's corrections (21 Dec 18:52): `20270210900300_protopia_schedule_people_21_dec.sql` (types, Ciara left, RJ to 26 Dec,
  guests and staff off the rota, Jimena 2/wk, Lewis 3/wk, ongoing stays). Time away = `schedule_days_off.kind = 'away'`.
  The fill now replaces anyone no longer here (`schedule_mend`) and applies rules to slots already made
  (`schedule_enforce`), also in published weeks from today. Run order on live: 0000 again, 0200, 0300.
- Away and the kitchen (Roux, 21 Dec): `20270210900400_protopia_schedule_away_headcount.sql`: anyone logs their own time
  away on /schedule (`schedule_my_away`), an Eating row per day with diets as numbers (`schedule_headcount`, from
  `user_food`), and who needs what by name for the kitchen, the team and that day's cooks (`schedule_food`).
  WhatsApp "I'm away" not built yet (the team step runs in the Lovable site).
- Open: Lynne, Gonzo, Xenia have no portal profile; Ava has two profiles and two stays (one "confirmed" duplicate);
  Alex's stay ended 20 Dec but Alex is on the board. The onboarding interview will later use `schedule_duties.skills`
  and `schedule_people.likes` (not read yet).
