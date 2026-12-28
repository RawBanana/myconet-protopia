# 2026-12-28 — Info sheet and role cards

- **Who:** Roux (with Claude)
- **What:** `/info` in the phone's bottom bar, ten role cards as Playbook pages with a PDF to print, and links to them from Today and the Schedule.
- **Files:** `web/src/modules/info/`, `web/src/app/info/`, `web/src/app/playbook/[slug]/`, `web/src/core/lib/nav.ts`, `web/public/role-cards/`.
- **Migration:** `20270403900000_protopia_role_cards.sql`, only rows in `playbook_pages`. Run it before the code goes live, or the links open a page that isn't there.
- **Status:** checked with made-up people at 390 and 1280 px; not deployed.
