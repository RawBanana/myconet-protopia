---
bump: minor
title: Filter the board by several people, circles, projects and tags at once
public: The Filter on Operations is one window with tick boxes and a search. Pick as many people, dates, projects, circles, subcircles and tags as you like, and see how many cards each would show.
---
Roux: better selects, several at once, more like Jira. `FilterPanel.tsx` and `lib/board-filter.ts` (tested) in M07 replace the dropdowns. New choices: With nobody yet, Late, No date. Late is one of the due choices now, so the switch beside the numbers and the window say the same, and Late with another due choice shows both. Older links (`?who=`, `?late=1`…) still work. No migration.
