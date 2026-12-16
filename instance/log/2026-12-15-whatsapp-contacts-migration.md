# 2026-12-15 — WhatsApp contacts and labels applied

- Migration `instance/migrations/20270131900000_protopia_whatsapp_contacts.sql` applied to the live database with
  Roux's OK (Supabase SQL editor), after a dry run that rolled itself back.
- Verified: 19 contacts saved from past messages, 5 already labelled from the AI's intent, 6 starting labels,
  both triggers (`whatsapp_contact_seen`, `whatsapp_contact_ai_label`) in place.
- The portal page that shows contacts is on branch `roux/whatsapp-ai`, not deployed.
