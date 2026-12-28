---
bump: minor
title: Finds and trails on the map
public: Anyone who lives here can add what they made or came across to the map, with a photo and a spot. The team joins a few into a trail that shows one clue at a time.
---
Asked for at Protopia's Town Hall (27 Dec 2026): list what people made, found or discovered on the map, with little mystery
trails, and show them on the website. On `/map`: **Add a find** (accepted people), **Make a trail** (admins and circle leads),
**What the website shows** (admins tick each thing; nothing is ticked at first). Needs
`instance/migrations/20270327900000_protopia_map_finds.sql`; before it runs the map works as it did. The website reads
`website_map()` through its server only.
