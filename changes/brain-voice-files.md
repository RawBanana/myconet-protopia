---
bump: minor
title: Talk to the living brain, or give it files and notes
public:
  - Living brain: record a voice note right on the page. It's written down for you to check before you tell it.
  - Living brain: add text, PDF, Word, pictures, recordings, or a whole folder or zip of notes. You can also paste or drop them.
  - Living brain: one button reads the community's own notes (the Obsidian folder) in, note by note.
---
Roux, 29 Dec: record voice notes and upload files on the living brain, and move the notes from Obsidian in.

- **Voice** (`modules/brain/Tell.tsx`, `read-file.ts`): recorded in the page (up to 30 minutes), turned into 16 kHz WAV pieces cut in a pause
  (`intake.ts`), written down by MiniMax's speech model through `/api/brain/read`, with the key the portal already has. A recording that
  couldn't be sent stays on the page with "Try again". Recordings and files are never stored, only their words.
- **Files**: text, PDF, Word and zip are read in the browser; pictures and sound go through `/api/brain/read`. A folder of notes is
  remembered without making suggestions.
- **The community's notes** (`Vault.tsx`, `/api/brain/vault`): the second brain's notes, one at a time, sorted into facts, decisions and
  lessons. A circle's own notes and the pages the portal writes itself stay out. What was read is remembered, so it can go on later.
- `Permissions-Policy` now allows the microphone for the portal's own pages; it was off for every page, which also stops the
  browser's own listening on the schedule and guest questions.

No migration, no new secret.
