# 2026-12-16 — The portal deploys itself from main (Cloudflare Workers Builds)

- **Who:** Roux (with Claude)
- **What:** Roux connected Cloudflare Workers Builds to `protopia-community/myconet-protopia`: branch `main`, root directory `web`, build command `npm run build:cf`, deploy command `npx wrangler deploy` (Worker `myconet-protopia`, from `instance/config.jsonc`). Every push to `main` now builds and deploys the portal; `npm run deploy` by hand is no longer the only way.
- **First build:** triggered by the commit that adds this note.
- **Live code then includes:** #401 (Protopia stops tracking MyCoNet core), #399 (WhatsApp inbox, laundry, AI assistant), #400 (team check-ins), #398 (task board).
- **Database:** `supabase/migrations/20270203000000_task_people.sql` applied by Roux (~20:25 UTC). `instance/migrations/20270207900000_protopia_david_tasks_to_roux.sql` is **not** applied.
