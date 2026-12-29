## 2026-12-29: WhatsApp questions for every role
- `instance/migrations/20270422900000_protopia_hub_roles.sql`: run it before the deploy. It only adds. Running `20270329900000_protopia_hub.sql` again afterwards wipes the lists: run stay rooms and this one again after it.
- `supabase/tests/hub-boundary.sql` asks what each role asks.
- The website runs copies of `whatsapp/team/hub.ts` and `whatsapp/ai/engine.ts`: change both.
