# 2026-12-15 — Team check-ins on WhatsApp (branch only)

- Built on branch `roux/team-checkins` (stacked on `roux/whatsapp-ai`): Admin › WhatsApp › Team, the reply reader
  `web/src/modules/whatsapp/team/engine.ts` (+ tests) and migration
  `instance/migrations/20270201900000_protopia_whatsapp_team.sql`.
- Migration **applied to live 15 Dec 2026 ~20:55 UTC** with Roux's OK (Supabase SQL editor), after a dry run that
  rolled itself back. Verified: tables made, cron job `protopia-whatsapp-team-daily` scheduled. Morning lists are OFF
  (`whatsapp_team_settings.daily_on = false`) until the template is approved and the website step is live. Note: live
  WhatsApp test mode is OFF, so once lists are on they go to real numbers.
- Team list: Alban (en, 8:45 Mon–Fri, top 5). Marcos has no portal account and no name-tag tasks yet, so not added.
- Earlier: tested on a scratch Postgres 16 with stubs (sweep sends once a day,
  template outside the 24-hour window, test mode respected, apply/undo, members can't read or call it).
- Adds pg_cron job `protopia-whatsapp-team-daily` (every 5 minutes; does nothing while morning lists are off).
- Needs, outside the repo: an approved WhatsApp template `protopia_team_checkin` (en + es, {{1}} name, {{2}} text), and
  the Lovable site's dispatcher to route team numbers' replies (brief: project files `team-checkins/lovable-team-brief.md`).
- Automatic questions (Roux: "the leads question should go out automatically"): migration
  `instance/migrations/20270204900000_protopia_whatsapp_team_arrivals.sql`. The day before booked arrivals, at 16:00
  local, leads of the Hospitality and Cleaning circles (`arrivals_circles`) who are on the team list are asked if the beds are ready. Off until
  `auto_asks_on` is ticked on Admin › WhatsApp › Team. Cron `protopia-whatsapp-team-auto` every 10 minutes. Applied to live 15 Dec ~21:05 UTC with Roux's OK; auto_asks_on is off. Preview for 16 Dec: "2 people arrive tomorrow … Are their beds ready?".
  (Numbered 2027020490… because another branch takes 20270202900000.)
- 21:07 UTC, Roux: "turn everything on". `daily_on` and `auto_asks_on` set to true on live. First morning lists Wed 16 Dec 8:45
  Costa Rica (Alban; Marcos has no tasks yet). Outside the 24-hour window they go as template `protopia_team_checkin`,
  which fails until Meta approves it. Replies update the board only once the Lovable team step is published.
- 21:13 UTC: Lovable site published with Roux's OK (commit 518ec039: team reply step + an untested laundry staff
  notification from the AI thread, reviewed by reading; Lovable credits ran out so its tests didn't run). Team numbers now
  skip the booking AI. Check after: no queued or failed messages in the last 6 hours; last inbound 21:00 UTC.
- Any time (Roux: "yes" to adding/updating tasks by WhatsApp whenever): migration
  `instance/migrations/20270205900000_protopia_whatsapp_team_any_time.sql`. When a team number writes with no list open,
  `whatsapp_team_open_asks` records an `on_demand` ask with their open tasks, so the published reply step works unchanged. Applied live 21:20 UTC (Roux: "yes").
- 21:20 UTC, Roux chose "auto-add members with a phone": only 4 members (role above joining) have a phone on file via
  stay_contacts. Added Jimena (es) and Sonia (en), morning lists off. Skipped "Blahby Blahby" (an admin test profile on
  Roux's own number) so Roux's tests of the booking AI keep working. Alban was already on.

## Later, 15 Dec (evening)
- Website (Lovable) team step: the 21:13 and 21:47 UTC publishes shipped the previous build; republished, live from 21:29 and 22:00. Gotcha: publish a few minutes after a Lovable commit, then verify with a real message.
- Engine: "what's outstanding for me?" returns the open list; a team member with no open tasks can add one; replies read the recent chat and can answer questions about our messages; task details go to the task's notes in full. Lovable commits 30899f7a, 487b3710, 3bc92f23.
- Migration 20270206900000_protopia_whatsapp_team_history.sql APPLIED ~22:14 UTC (Roux's OK): whatsapp_team_open_asks returns 'history' (last 12 messages, 24h); beds question starts "From the bookings calendar:".
- Verified live on Roux's number (added to the team list for the tests, removed after): list reply 22:02, "where did you get the info from" answered 22:22.
- Open: the beds question to Sonia failed: template protopia_team_checkin isn't approved by Meta yet. Two bookings for Ava Wolfe on 16 Dec (beds 1 and 3): probably a duplicate, for Roux to check.
