---
bump: minor
title: Edit everything in place on a phone
public:
  - "Schedule on a phone shows one day at a time, starting today, with a dropdown for each seat."
  - "Operations on a phone: change a task's status, person, date and priority on its card. The board opens on the work to do, and the List is cards instead of a wide table."
  - "People on a phone: Edit on each card opens everything about them, to change right there."
  - Dropdowns, buttons and tick boxes are big enough for a thumb on every page, and no form runs off the screen.
---
Roux: "on phone, everything I can touch and edit in line … makes sense and is optimized because it's a mobile first
application." Design decision #161. Schedule: `DayView.tsx` (under 640px; the grid stays on a computer), the team's
tables as cards. Operations: `CardControls.tsx` on touch screens and phones, columns by name, person and date editable
in the List on every screen; tasks due the same day keep their order after a change. People: `PersonPanel` (the side
panel of Requests and payments and of Bookings) opens from a card, its fields drawn as boxes on a phone. Inbox: an open
conversation fills the phone, the filters are one row. Also: the Edit step and shopping forms fit the screen, the kinds
of event are cards again, a chosen tag is readable, tabs scroll to the one you're on (`ActiveInView`), the assistant's
button hides under dialogs. No migration. On a card the full list of people loads
only as the card nears the screen (with real data, writing it into every card made Operations 2 MB), a lead who isn't
in the list still shows by name, and the phone calendar shows the month on its own line.
