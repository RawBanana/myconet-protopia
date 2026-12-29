---
bump: patch
title: The living brain keeps only what a note really says
public: Reading the community's notes into the living brain keeps only what each note says, and leaves out what it already knew.
---
The first notes read in came back as things from the order of events, not from the note. `sortOld` (`brain/ai.ts`) now shows the AI the
note and what is known only to leave it out, and asks for the note's own words with each thing; `grounded` (`intake.ts`) drops whatever
isn't in the note word for word. No migration.
