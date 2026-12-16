# 2026-12-15: task board review fixes (Claude, for Roux)

- Branch `roux/task-board-search-done-lead` on RawBanana/myconet-protopia; Roux opens the PR for Oz or Sonia.
- Core files (m07-ops, m18-meetings prompt, core types) and a core migration `20270203000000_task_people.sql`:
  a core exception until it goes upstream. Note: `changes/task-board-search-select-people.md`.
- Data migration `instance/migrations/20270207900000_protopia_david_tasks_to_roux.sql`: David's open tasks and subtasks go
  to Roux (Roux, 15 Dec: "Me will take over David's tasks"). NOT applied yet.
- Nothing deployed, no migration applied.
