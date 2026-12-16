# 2026-12-11 — Migration applied: 20270127900000_protopia_laundry (laundry requests and ledger), approved by Roux
- Applied to the live project (shekagkenahesvjdktqc) by Claude for Roux through the dashboard's SQL editor, ahead of
  the laundry PR being merged, in one transaction, and recorded in `supabase_migrations.schema_migrations`. Adds
  `laundry_settings` (one row: $5/kg, USD, no laundry number, no payment link, laundry on WhatsApp off) and
  `laundry_requests` (empty). RLS on: admins manage both, a person reads their own requests.
- Nothing reads or sends on WhatsApp until an admin sets the laundry number and turns on "Laundry on WhatsApp" in the
  Laundry tab, the WhatsApp runner is set up (see 2026-12-11-whatsapp-rules-migration.md), and, while WhatsApp test
  mode is on, only test numbers are answered or told.
- To undo: `drop table public.laundry_requests, public.laundry_settings;` and delete version 20270127900000 from
  `supabase_migrations.schema_migrations`.
