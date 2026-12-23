# 2026-12-23 — Operations: one row of controls, the rest in menus

- **Who:** Roux (with Claude)
- **What:** design decision #159. Same filters, flows and permissions; only where the controls are changed.
- **Files:** `web/src/modules/m07-ops/` (`OpsMenu.tsx`, `ops-menu.css`, `OpsClient`, `DecisionList`, `BoardCards`, `ops-v4.css`), and the old toolbar's rules out of `globals.css` and `v4-review.css`.
- **Also fixed:** the High priority label on a card was white on a pale pill; it's readable now.
- **Migration:** none.
- **Second brain:** nothing new to write; no knowledge changes.
- **Status:** tested in a browser with made-up tasks on a computer, tablet and phone; not deployed.
