---
bump: minor
title: The portal in Spanish
public: The whole portal speaks Spanish. It opens in your browser's language, and the globe at the top changes it. Your choice is remembered. What people write stays in the language they wrote it in.
---
Every page is written in English as before; the JSX runtime in `web/src/core/i18n` puts the reader's language in its place, and
a text without a translation shows in English. After changing text: `node scripts/i18n.mjs` (in `web/`) says what's missing.
Adding a language is one dictionary file. How it works: `web/src/core/i18n/README.md`. No migration.
