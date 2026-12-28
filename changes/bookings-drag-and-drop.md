---
bump: minor
title: Move people between rooms by dragging, and add them where you see them
public: The team can drag a stay on the bookings calendar to another room or other days, let one stay go through several rooms, and add someone right there. A person's page has the same, plus their food, phone, duties and tasks.
---
Asked for by Roux (28 Dec 2026). Needs `instance/migrations/20270330900000_protopia_stay_rooms.sql` before the deploy.

**Bookings calendar** (admins): drag a bar to another room (for the whole stay, from today, or from the day it was picked up by),
along its row for other dates, or by its ends. On a phone, press and hold first. A window shows the plan and asks; Undo after it.
"No room yet" lists stays without one. **Add someone**, or a free night, adds a person on the portal or only a name.
**A person's page**: give a stay, move room, change dates, phone, email, food, duties and tasks. **WhatsApp**: `stay_move`,
`stay_rooms`, `stay_add`, `person_details`. An agreed price never changes with a room or a date, and an added stay has none.

Second brain: nothing comes in and nothing lands there. Who sleeps where is personal data and stays in the database.
