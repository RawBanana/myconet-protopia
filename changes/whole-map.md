---
bump: patch
title: The map appears once it is complete
public: The map of the land no longer fills in from top to bottom. It keeps its space and appears when it has fully loaded.
---
`SiteMap` marks its picture as whole (`core/lib/whole-picture.ts`) and holds a 5 / 3 space until it is there, so the pins
don't jump. The picture itself is unchanged and still loads in full, so zooming stays sharp. No migration.
