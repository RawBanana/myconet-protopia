# 29 Dec 2026: Marketing assets in folders (Claude, for Roux)

- What: see `changes/marketing-assets.md` and `web/src/modules/marketing/README.md`.
- Migration: `instance/migrations/20270415900000_protopia_marketing_assets.sql`, before the code. No new secret (the public
  address uses `SUPABASE_SERVICE_ROLE_KEY`, which is already there).
- Checked: `supabase/tests/marketing-assets-boundary.sql`, and the page with made-up people on a local copy.
- Second brain: not yet (README). Open: not released.
