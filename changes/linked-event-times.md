---
bump: patch
title: A repeating event can keep our own time
public: When we hold a repeating event at another time than the linked calendar says, the portal's calendar now keeps our time on every new date too.
---
Roux (Protopia, 28 Dec) moved the weekly Town Hall. It repeats in a linked calendar, and the hourly copy puts that calendar's hour on every
new date. A series listed in `private.linked_event_times` gets the community's hour instead.

- Migration: `instance/migrations/20270402900000_protopia_linked_event_times.sql` (table and a trigger on `events`). Already run on the live
  database.
