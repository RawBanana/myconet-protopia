---
bump: minor
title: Pages open at once and follow changes live
public:
  - Pages open the moment you click, and going back to one you've seen is instant.
  - When someone else changes something, the page you're on shows it by itself.
---
The Worker can run beside the database (`cloudflare.placement`), the session is checked by its signature, the busiest pages
load their data together, every section has an outline while loading, and `LiveRefresh` keeps pages kept in the browser
true. Migration for the live part: `instance/migrations/20270218900000_protopia_live_updates.sql`.
