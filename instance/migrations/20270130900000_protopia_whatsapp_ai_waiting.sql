-- Protopia: the WhatsApp AI can hold back and wait for a person. Applied 14 Dec 2026 (Roux's OK).
--
-- When the AI isn't confident (the guest refers to an earlier chat it can't see, it can't tell what they mean, it
-- would repeat itself), it sends nothing, reacts 👀 to the message, tells the team, and sets waiting_since. It stays
-- quiet for that number until a person has replied after that moment (from the portal or the phone), then picks up
-- again. Safe to run again.

alter table public.whatsapp_ai_conversations add column if not exists waiting_since timestamptz;
