# 2026-12-29 — WhatsApp assistant beside the team, and queued messages asked for again
- The assistant answers general questions while someone of the team is in the conversation. Code only: `web/src/modules/whatsapp/ai/engine.ts`.
- `instance/migrations/20270425900000_protopia_whatsapp_queue_retry.sql`: a queued message is asked for again after 3 minutes and marked as not
  sent after an hour. It adds itself to the job `protopia-whatsapp-rules`, which must exist. Safe to run again.
