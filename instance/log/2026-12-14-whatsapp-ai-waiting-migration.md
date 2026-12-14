# 2026-12-14 — WhatsApp AI waiting column applied

- Migration `instance/migrations/20270130900000_protopia_whatsapp_ai_waiting.sql` applied to the live database with Roux's OK
  (Supabase SQL editor). Verified: `whatsapp_ai_conversations.waiting_since` is `timestamp with time zone`.
- Needed by the AI's "wait for a person" behaviour (👀 reaction, team note, quiet until a person replies).
- Site side (Lovable) not yet published at the time of writing.
