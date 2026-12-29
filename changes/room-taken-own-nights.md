---
bump: patch
title: The "Already booked" warning counts only the nights someone has that room
public: When someone stays in several rooms, the warning that a room is taken now looks at their nights in that room, not at their whole stay.
---
Asked for by the coordinator (29 Dec 2026). No migration: the database already refused or allowed the right nights, only the warnings were wrong.

The stay page and the side panel compare room by room (`lib/clash.ts` › `clashesOf`), and now also see someone whose second or third room it is.
The same for other dates a guest asks for, and for "room taken again" and the room shown in Arriving & leaving.

Second brain: nothing comes in and nothing lands there.
