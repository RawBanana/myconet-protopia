# 2026-12-28 — A checklist for every guest (built, not deployed)
- Migration to run before the deploy: `instance/migrations/20270406900000_protopia_guest_steps.sql` (safe to run again). New timed job
  `protopia-guest-steps`, every 10 minutes; it sends nothing until an admin writes a message step and turns it on.
- Checks: `supabase/tests/guest-steps-boundary.sql`. No secret, no setting.
