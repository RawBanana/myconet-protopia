# Living brain (`/brain`, team only)

The order of events towards the vision, and a loop that keeps it honest.

- **Steps** (`brain_steps`, `brain_checks`) in three layers: `path` (one after another), `base` (what always has to hold) and
  `goal` (where it leads). A check is something to `do` or a `result`. "Now" is the first step on the path with something
  still to do, "next" the one after it. Once everything to do is true a step is under way: it unlocks the next one, and its
  results are followed. A check with a measure ticks itself; one without is ticked by hand.
- **The work** stays in Operations: a step points at a project (`initiative_id`), and its tasks and progress are read from there.
- **Measures** (`brain_measures`, `brain_readings`): counted every hour by `private.brain_value(key)`, one reading a day.
  To add one from another module: a row in `brain_measures` and a function `private.brain_measure_<key>() returns numeric`.
- **Rules and proposals** (`brain_rules`, `brain_signals`): a rule that is true opens one proposal. Yes makes the task, crew,
  step or note; Undo takes it back. A no keeps it quiet for 14 days, then 28, and so on. Two weeks after a yes, the brain
  writes down whether the number moved.
- **Notes** (`brain_notes`): "Tell it something" stores what was said; `ai.ts` sorts it into facts, decisions, lessons and
  proposals. If the AI is unavailable, the note stays and the daily run sorts it.
- **Daily** (`/api/brain/sweep`): sorts what's left, looks around, proposes at most a few things, and writes a page in the
  second brain that the assistant reads.

Crews the brain adds are never filled by themselves: people are chosen by name. Nothing about a named person belongs in a note.
