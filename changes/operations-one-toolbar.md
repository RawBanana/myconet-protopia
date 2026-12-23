---
bump: minor
title: Operations with one row of controls
public:
  - The Operations board has one row of controls. Filters are behind Filter, and columns, subtasks and Select cards are behind Display.
  - Whatever you filter by shows as a chip you can click away.
  - Late tasks and drafts to confirm are two links beside the board's numbers.
---
Decision #159 (Roux, 23 Dec 2026). `OpsMenu.tsx` and `ops-menu.css` are the toolbar button with its panel (a sheet on phones),
its items and fields, and the filter chips. `ToDecidePanel` is opened by the board (`open`, `onOpen`). Every filter keeps its
address (`?circle=`, `?due=`, …), so saved links work as before. No migration.
