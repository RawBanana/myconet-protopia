---
bump: patch
title: Pages open faster, and the calendar shows every event ahead
public: Pages open faster, above all for people who are not on the team yet, and a page you already opened comes back at once. The calendar no longer stops at the thousandth event.
---
Roux (Protopia, 25 Dec): "the platform loads slowly across the different pages".

- Explorers and joining members: the menu read the whole page again on every tap and forgot the pages already open. Every save
  already refreshes the page (LiveRefresh), so that is gone.
- The bell's dozen reads ran on every page change. Now a moment after the portal opens, when something changed
  (`PORTAL_REFRESHED`), and on a new page at most once a minute. It uses the chat topics the menu already has.
- A link the browser gets ready no longer reads the community's branding: titles and icons use a copy up to ten minutes old
  (`loadBrandingForHead`).
- People, Circles, Schedule and Inbox read together what they read in turn. The sign-in list is read once per request
  (`m20-stays/admin/sign-ins.ts`).
- Calendar: one answer holds 1,000 rows, so events past the thousandth were missing. Past and coming events are read apart,
  the coming ones to the end. Answers to events are found by date instead of by a list of a thousand ids.
