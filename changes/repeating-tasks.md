---
bump: patch
title: Tasks that repeat, what was really said, and a Playbook to download
public: A task can repeat every week, two weeks or month. "Why?" on a task shows the people's own words from the meeting. The Playbook can be printed or saved as a PDF, one page or all of it.
---
- **Repeats** on a task: marked done, the next one appears with its new date, for the same people. Taking "done" back removes it again if nobody touched it. Migration: `instance/migrations/20270411900000_protopia_repeating_tasks.sql` (run it before this code goes live).
- **What was said**: "Why?" on a suggested task, and a task from a meeting, show the fitting lines of the transcript with who said them, and fall back to the meeting's notes. Same read rules as the meeting itself.
- **Playbook › Download** (`/playbook/all`): every page the reader may see in one document, and "Print or save as PDF" on each page.
