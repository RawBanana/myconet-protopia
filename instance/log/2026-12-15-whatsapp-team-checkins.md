# 2026-12-15 — Team check-ins on WhatsApp (branch only)

- Built on branch `roux/team-checkins` (stacked on `roux/whatsapp-ai`): Admin › WhatsApp › Team, the reply reader
  `web/src/modules/whatsapp/team/engine.ts` (+ tests) and migration
  `instance/migrations/20270201900000_protopia_whatsapp_team.sql`.
- Migration **not applied**: waits for Roux's OK. Tested on a scratch Postgres 16 with stubs (sweep sends once a day,
  template outside the 24-hour window, test mode respected, apply/undo, members can't read or call it).
- Adds pg_cron job `protopia-whatsapp-team-daily` (every 5 minutes; does nothing while morning lists are off).
- Needs, outside the repo: an approved WhatsApp template `protopia_team_checkin` (en + es, {{1}} name, {{2}} text), and
  the Lovable site's dispatcher to route team numbers' replies (brief: project files `team-checkins/lovable-team-brief.md`).
