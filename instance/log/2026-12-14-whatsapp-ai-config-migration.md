# 2026-12-14 — WhatsApp AI: config + questions migration applied; site published (Claude, for Roux)

- Applied `instance/migrations/20270129900000_protopia_whatsapp_ai_config.sql` to live (Supabase SQL editor, Roux's OK).
  Checked: whatsapp_ai_questions and whatsapp_ai_settings_history exist with their admin policies; whatsapp_ai_settings
  has facts, steps, links, tone, rules, second_brain.
- Lovable site published 13 Dec (the `ask_team` fix: one unanswered question no longer silences the AI) and 14 Dec
  (questions log, editable settings, dry-run endpoint `https://protopia-community-hub.lovable.app/api/public/whatsapp-ai/try`).
- One guest's conversation set back to the AI (status ai) with Roux's OK.
- Open: the portal page Admin › WhatsApp › AI assistant is on branch `roux/whatsapp-ai`, not deployed. human_pause_hours
  is 0 for testing (waiting on Roux to set it back).
