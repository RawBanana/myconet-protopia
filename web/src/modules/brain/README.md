# Order of events (`/order`) and living brain (`/brain`), team only

`/order` is the primary page: what we do now, what it unlocks, how it's measured, and the whole order in one line. What the
portal suggests is answered there too, and only there (`Answers`, `/order#answers`). `/brain` is the loop that keeps it honest: what it
knows, and the numbers. The dashboard shows now and next on top.

- **Steps** (`brain_steps`, `brain_checks`) in three layers: `path` (one after another), `base` (what always has to hold) and
  `goal` (where it leads). A check is something to `do` or a `result`. "Now" is the first step on the path with something
  still to do, "next" the one after it. Once everything to do is true a step is under way: it unlocks the next one, and its
  results are followed. A check with a measure ticks itself; one without is ticked by hand.
- **The work** stays in Operations: a step points at a project (`initiative_id`), and its tasks and progress are read from there.
- **Whose work** (`who.ts`, `WhoFilter.tsx`): the row above the order shows only what someone has in it: a person, a core team
  role, a circle's work, a kind of stay, who is here (today or on another day), who arrives soon, or what has nobody yet.
  Picks add up; "Here" narrows them. It's in the address (`?who=…&here=1&on=…`), so it can be shared. `order-server.ts` reads
  everything the order needs, once, with the viewer's own rights.
- **Next for you** (`missions` in `who.ts`, `Missions.tsx`): one person's list, by name. Their own things, whom to ask about
  what (late or still for two weeks, only in a step or task they lead), and what has nobody.
- **Who arrives soon** (`arrivals.ts`, `ArrivalCards.tsx`): "Arriving in two weeks" shows each person with what they wrote when they
  applied and up to two things that fit: a task nobody has, or something of their own in a step. Plain rules on words
  (`SUBJECTS`), no AI: the word it comes from is shown, and nothing they wrote leaves the portal. Applications are read in the
  browser with the viewer's own rights, only when asked for: who doesn't manage stays sees only what profiles say. The answers
  about daily life here are never read. Nothing is given without a tap.
- **Scenarios** (`/order/scenarios`; `scenario.ts`, `ScenarioAsk.tsx`, `ScenarioList.tsx`, `ScenarioEditor.tsx`; `brain_scenarios`): what if.
  One starts with a question (someone leaves or arrives, something goes first or gets finished), then reads from top to bottom:
  what happens (`effect`), what we could do about it, what would change in the plan. Everything else is folded away. The
  order with other people here, other owners and leads, another order, a step parked or something supposed done, beside the
  plan: what comes now, what is stuck, who has most, who has room. `ideas` offers someone here with a reason to take what is
  stuck (their circle, already on that step, or what they wrote), the one with the least to do. It saves by itself and changes nothing else.
  "Make this the plan" (`brain_scenario_apply`) changes leads, owners, order and parked steps in one go; who is here, someone
  new and what is supposed done never reach the plan. `brain_scenario_undo` puts back what nobody changed since.
- **Measures** (`brain_measures`, `brain_readings`): counted every hour by `private.brain_value(key)`, one reading a day.
  To add one from another module: a row in `brain_measures` and a function `private.brain_measure_<key>() returns numeric`.
- **Rules and proposals** (`brain_rules`, `brain_signals`): a rule that is true opens one proposal. Yes makes the task, crew,
  step or note; Undo takes it back. A no keeps it quiet for 14 days, then 28, and so on. Two weeks after a yes, the brain
  writes down whether the number moved.
- **Sessions** (`/order/session`; `brain_sessions`, `brain_views`, `brain_choices`): the team decides priorities together on
  one screen. First the current step and the next (what's left, what's stuck, who has it), then everything without a place
  yet: proposals, ideas, projects and tasks outside the order (`session.ts`, `opportunities`). `brain_choose` changes the
  order and the board at once and keeps how it was, so `brain_unchoose` can put it back while nobody has worked on it.
  Who decides when people don't agree is set per session and starts as it was last time. In a session the team may place
  any circle's task; every choice is kept with who pressed it.
- **First on the dashboard** (`brain_focus`, needs `private.schedule_step_states`): everyone's own tasks for the current
  step, or for the next one when they have none, before the rest of the board.
- **Notes** (`brain_notes`): "Tell it something" stores what was said; `ai.ts` sorts it into facts, decisions, lessons and
  proposals. If the AI is unavailable, the note stays and the daily run sorts it.
- **What it can be told** (`Tell.tsx`, `read-file.ts`, `intake.ts`, `/api/brain/read`): typed, pasted, a voice note recorded in the page,
  or files (text, PDF, Word, pictures, sound, a folder or zip of notes). Everything becomes text the person sees first. Recordings and
  files are never stored. More than five files at once are remembered without making proposals.
- **The community's notes** (`Vault.tsx`, `/api/brain/vault`): reads the second brain's notes in, one per request. A told note whose body
  is only the note's path says it was read; what was worth keeping hangs under it. Each thing needs its own words from the note (`grounded`). `forTeam` keeps a circle's own notes out.
- **Daily** (`/api/brain/sweep`): sorts what's left, looks around, proposes at most a few things, and writes a page in the
  second brain that the assistant reads.

Crews the brain adds are never filled by themselves: people are chosen by name. Nothing about a named person belongs in a note.
