---
bump: minor
title: The map from the air, with real locations
public: The map can show the land as seen from the air. Your phone shows where you are on it, a find can keep the exact spot you stand on, and a trail can show the path someone walked.
---
Asked for by Roux (28 Dec 2026). On `/map`: **Set up the map** (admins: the pictures and lining them up with GPS), **Where am I?**,
**I'm standing there** when adding a find, and for the team **Walk it and record**, **Draw it** or **Add a GPX file** on a trail. Needs
`instance/migrations/20270328900000_protopia_aerial_map.sql` before the deploy. The website gets its own picture, no
coordinates and no places people sleep in.
