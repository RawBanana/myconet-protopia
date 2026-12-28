---
bump: minor
title: A shorter menu, and a search that finds every page
public:
  - The menu starts with the pages you open every day. Everything else is in four parts you can open and fold: Daily life, Work, People and stays, The place.
  - Search finds every page, also by another word for it (type "rota" for the Schedule). On a phone it's at the top of the menu.
  - Schedule, People and the Inbox have fewer rows of buttons above what you came for. Nothing was taken away.
---
Roux (28 Dec 2026): "It's very complex right now. We need to streamline it whilst keeping all of that complexity active … It just has to be clean
and concise." `core/lib/nav.ts` (`menuGroups`, `dailyKeys`), `core/lib/places.ts` (pages inside pages, other words), `MenuV4`, `TopBarSearch` (now with
the role, so admins find admin pages; it was hidden on phones). Schedule: The week, Plan it, People and days off, Set up. People: the number cards
became chips and "See it as" a list. Inbox: one row. Knowledge: none changed; every address stays the same. No migration.
