# Traffic lights (`/lights`), team only

The main numbers of the whole place as green, amber or red, by part and by circle, each one opening down to what is behind it.

- **A light** (`brain_lights`) is a number the living brain counts (`counted`), one the team types in until the portal can count it
  (`number`), something to tick off every so often (`tick`), or a number counted for each circle apart (`circle`). What people type
  or tick is in `brain_light_marks`, one a day.
- **Off is not red.** `stateOf` in `lib.ts` gives no colour to what isn't known: not measured, too old, before its first day, or
  without limits. Never fill such a gap with a guess.
- **A part's colour** is the worst of its `main` lights that are on, and never green while another of its lights is red.
- **Limits** are suggestions (`suggested`) until someone changes or keeps them. The team sets them on the page.
- **What's behind a number**: `brain_behind(key, today, circle)` runs as the person asking, so they only see what they may read
  anyway. A new counted number needs a branch there and its key in `APART` (`LightModal.tsx`) to be taken apart.
- **To add a counted number**: a measure (see `modules/brain/README.md`), then a row in `brain_lights` or "Add a light" on the page.
- `LightsStrip` is the row on Today and Operations.
