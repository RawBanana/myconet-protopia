# 2026-12-28 — Bookings by drag and drop, one stay in several rooms, a person's page that changes things (built, not deployed)
- Migration to run before the deploy: `instance/migrations/20270330900000_protopia_stay_rooms.sql` (safe to run again). New nightly job
  `protopia-stay-rooms`, 06:05 UTC, moves the stay's room on the day they change.
- Checks: `supabase/tests/stay-rooms-boundary.sql`. No secret, no setting.
