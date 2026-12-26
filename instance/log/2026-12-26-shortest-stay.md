# 2026-12-26 — The shortest stay is two weeks

- **Who:** Roux (with Claude)
- **What:** guest stays are two weeks or more, camping any length. The booking's dates step says so; a shorter stay can still be
  asked for and the team decides (Claude's pick). The team sees it on the request, the stay page and the email.
- **Files:** `web/src/modules/m20-stays/lib/min-stay.ts` (new, with tests), the booking, the stays admin, `web/scripts/instance.mjs`,
  `instance/config.jsonc` › `stays.minStay`; the WhatsApp assistant's texts.
- **To refuse shorter stays instead:** `"refuse": true` in `stays.minStay`.
- **Migration:** none.
- **Second brain:** the stay rules note should say two weeks.
- **Status:** the dates step checked in a browser with made-up rooms at 390 and 1280 px; not deployed.
