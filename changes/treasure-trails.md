---
bump: minor
title: Treasure hunts on the map
public:
  - Pick any emoji for what you add to the map. Benches and mystery signs have their own kind.
  - A stop on a trail can be a riddle. It shows once you have the answer.
  - A trail can look like an old treasure map, with an X at the last stop.
---
Roux, 29 Dec 2026: benches on the map, mystery trails as a treasure map, mystery signs, people's own emoji, riddles. Finds
get `emoji` and the kinds `bench` and `sign`; trail stops get `answer`; trails get `treasure`. `save_trail()` takes
`p_treasure`, and `website_map()` gives the website all three. After a wrong answer people can still open the stop. New
icon `bench`. Migration: `instance/migrations/20270413900000_protopia_treasure_trails.sql`, run before the deploy.
