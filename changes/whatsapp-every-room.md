---
bump: patch
title: WhatsApp tells guests every room of their stay
public: Ask which room you're in, and when you change rooms you get all of them with the dates.
---
`private.hub_my_stay` read only a stay's first room; now it reads `stay_rooms` (migration 20270430900000). The actions for room suggestions read like
a sentence (`SAID` in `whatsapp/team/hub.ts`; the website runs a copy).
