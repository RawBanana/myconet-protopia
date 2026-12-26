---
bump: minor
title: The booking says stays are two weeks or more
public:
  - When you pick your dates, the booking says stays are two weeks or more, except camping. You can still ask for a shorter stay, and the team decides.
  - The team sees on a request when it's under two weeks.
---
Roux, 26 Dec: the shortest guest stay is two weeks, camping has none. Asking for less stays possible (Claude's pick, not
Roux's): `stays.minStay` in `instance/config.jsonc`, `{ "nights": 14, "refuse": false }`; `refuse: true` turns shorter
requests down in the form and on the server. `web/src/modules/m20-stays/lib/min-stay.ts`. Week prices stay. No migration.
