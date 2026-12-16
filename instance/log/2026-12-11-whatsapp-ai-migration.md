# 2026-12-11 — WhatsApp AI assistant tables applied (Claude, for Roux)

- Applied `instance/migrations/20270128900000_protopia_whatsapp_ai.sql` to the live database with Roux's OK (decision card
  in the project thread), through the Supabase SQL editor in Roux's Chrome.
- Checked after: 3 tables (`whatsapp_ai_settings`, `whatsapp_ai_conversations`, `whatsapp_ai_runs`), 3 policies, the
  settings row with `enabled = false`. `whatsapp_messages` has no check constraint on `source`, so `'ai'` is accepted.
- Nothing answers yet: the Lovable site's dispatcher step is being built (not published), and it needs the
  `ANTHROPIC_API_KEY` secret on the Lovable site (name only here).
- Code: branch `roux/whatsapp-ai` (stacked on `roux/laundry`).
