# 2026-12-16 WhatsApp AI steps back in after a team reply (migration applied)

- Who: Claude, for Roux (Roux approved "Apply and publish").
- What: applied `instance/migrations/20270202900000_protopia_whatsapp_ai_step_in.sql` to live via the Supabase SQL editor:
  `whatsapp_ai_settings.human_step_in_minutes` (default 30), `whatsapp_ai_runs.retry_at` + partial index, and
  `private.whatsapp_rules_sweep()` now turns due deferred AI runs into `deferred_due` and re-queues the message.
- Verified: setting = 30, retry_at column present, sweep contains the new step.
- Site (Lovable) published with the matching engine and glue (220 tests).
- Rule: after a team reply the AI stays quiet; if the guest writes again and nobody answers within 30 minutes, the AI
  replies with the whole chat in view. A newer guest message or a team answer in the meantime keeps it quiet.
