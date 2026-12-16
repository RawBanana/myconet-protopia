# 2026-12-11 — WhatsApp test mode migration applied (Roux's OK)

- Applied `instance/migrations/20270126900000_protopia_whatsapp_test_mode.sql` to the live project (shekagkenahesvjdktqc)
  at about 21:31 UTC, after Roux chose "Apply it now", with `supabase db query --linked -f`, and recorded it in
  `supabase_migrations.schema_migrations` (20270126900000, protopia_whatsapp_test_mode).
- Checked after: `whatsapp_auto_settings` exists with RLS on, one admin policy, no anon access; one row, test_mode = true,
  no test numbers. The portal's server (service role) reads it; the anon key gets "permission denied".
- Effect: automatic replies answer nobody until an admin adds test numbers or turns test mode off. Nothing was sent.
- Undo: `drop table public.whatsapp_auto_settings;` and
  `delete from supabase_migrations.schema_migrations where version = '20270126900000';` (automations then send nothing,
  because missing settings count as test mode on with no numbers).
