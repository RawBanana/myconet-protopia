---
bump: minor
title: Growth, and a link of its own for every post
public:
  - "For admins and circle leads: Growth shows how many people are here, coming and leaving week by week, with a projection that says what it's based on."
  - It also shows where new contacts come from, and which link brought them. Make a link for a bio, a poster or a partner, and see what comes of it.
  - A post scheduled from Marketing assets gets a link of its own by itself.
---
`/growth`, `/go/<code>`; migration `20270509900000_protopia_growth.sql`, before the code (after `20270507900000`). A stay request at `/book` keeps the link it
came by. How it works: `web/src/modules/growth/README.md`.
