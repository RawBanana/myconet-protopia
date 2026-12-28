---
bump: minor
title: The regular week in one picture
public: Calendar has a new page, The regular week. It shows what happens every week, from morning movement and co-work to the Town Hall, apart from the events that happen only once.
---
Roux (Protopia, 28 Dec): the standard things that happen every week need to be shown better; not a second rota.

- `/calendar/regular` (module `regular`): one row for each standing thing in the order of the day, a bar over its days, the same on a
  phone. A day's button shows that day alone. Below it, what is on the calendar only this week.
- Public like the calendar. Suggestions show dashed and only to the team, who add and change rows in place.
- A program (the incubator) gets its own view of the week for its dates.
- What it adds to the second brain: nothing yet; a note with the week is a follow-up.
- Migration: `instance/migrations/20270401900000_protopia_regular_week.sql` (table `regular_sessions`, with what repeats today).
