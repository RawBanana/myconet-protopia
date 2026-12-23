---
bump: patch
title: The slim menu is easier to open again
public:
  - When the left menu is slim (icons only), the button that brings the names back is at the top, under the logo, and says Open.
  - Inbox, Chat, Meetings, Schedule, Applications, Data gaps and Living brain each have their own icon now, so no two items look alike.
---
Alex (23 Dec 2026) had a slim menu and thought it was meant to be that way. The menu always opens with names; it is slim only
where someone pressed the slim button, and that browser remembers it (`navCollapsed` cookie). So nothing is reset: the way back
is just easier to see. `MenuV4` keeps the button in the menu's top row in both states (it stays in view when the menu scrolls,
and keeps the keyboard focus when pressed). Icons in `nav.ts`; meanings in `design/icons.md`. No migration.
