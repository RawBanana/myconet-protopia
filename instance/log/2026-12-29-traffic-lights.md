# 2026-12-29 — Traffic lights (built, not deployed)
- Migration to run before the deploy: `instance/migrations/20270420900000_protopia_traffic_lights.sql` (safe to run again; it ends with one
  count of all the numbers). Without it the page says so, and Today and Operations stay as they are. No secret, no setting, no timed job.
- Checks: `supabase/tests/lights-boundary.sql`, `web/src/modules/lights/lib.test.ts`.
- Second brain: nothing new lands there yet. The daily page of the living brain already lists the same counted numbers.
