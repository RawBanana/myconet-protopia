---
bump: minor
title: The portal in Portuguese, French, German, Italian and Dutch
public: Besides English and Spanish, everything guests and members see is now also in Portuguese, French, German, Italian and Dutch. Pick yours with the globe at the top. Pages for the team stay in English in these five.
---
About 3,700 texts each: signing in, joining, booking, Today, info, laundry, calendar, chat, map, profiles, shopping, the schedule,
tasks, circles, Governance and agreements. A text without a translation shows in English; `node scripts/i18n.mjs` (in `web/`) lists them.
Also: on a phone in Spanish, a page's title no longer shows twice (`AppTopBar.tsx` compares with the title as the bar shows it).
Also: pieces joined onto another text ("· Nobody has this yet", "· 1 more waiting") and the standard guest steps are translated.
No migration.
