---
bump: minor
title: Search the task board, hide Done, move several cards at once, more than one person on a task
public:
  - Search the Operations board by a task's name, description, notes or its subtasks.
  - Hide done takes the Done column off the board.
  - Select picks several cards and moves them together; it also moves cards on a phone or tablet, where dragging doesn't work.
  - A task's lead can be changed in its window, and more people can be added to a task or a subtask (Also on it).
  - The meeting assistant only gives a task a due date when the meeting names a real deadline.
---
Protopia's board review (Roux and Alban, 15 Dec 2026): "you can't search on this", "we should have a hide done tab",
"there's no way of bulk moving", "you can't drag and drop" (on a touch screen), "How do you add someone else? You
can't", "Why is the lead still David? … I can't edit", and "we should add dates only [for] very important ones".

- `OpsClient`: a search box (`?q=`, every word must appear in the card, a task's subtasks included), **Hide done**
  (`?done=0`), **Select** (pick cards, then **Move to…**; uses the same `moveProject` / `moveTask`, so the same
  permission rules and notices apply; shown on phones too).
- `ProjectModal`: **Lead** is a `PersonPicker` for whoever may edit the task (it was read-only everywhere).
- `PersonPicker.tsx`: `PeoplePicker` / `PeopleRead`; **Also on it** in `ProjectModal` and `TaskModal`. The board's
  avatars, Whose tasks, and I'm in count those people too. A subtask's people may change its status, like its assignee.
- `m18-meetings/lib/draft-tasks.ts`: the prompt asks for a due date only for a real deadline.
- **Migration** `supabase/migrations/20270203000000_task_people.sql`: `people uuid[] not null default '{}'` on `projects`
  and `deliverables`, with GIN indexes. Apply it before deploying: the board selects the column.
- Not yet: the circle's `board.md` in the second brain doesn't list the extra people.
