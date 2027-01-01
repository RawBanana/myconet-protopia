# Guest checklist

What needs to happen for everyone who stays: before they come, the day they arrive, while they're here and when they leave.
The database keeps it and decides who sees what (`instance/migrations/20270406900000_protopia_guest_steps.sql`).

- `StepsPage.tsx` (`/people/checklist`): the standard list. A step is **automatic** (the portal does or notices it), a **WhatsApp message** (off until an admin writes it and turns it on) or **someone's** (one person, or whoever welcomes the guest).
- `GuestChecklist.tsx`: one guest's, on `/people/<id>`, the stay page and the side panel. A step can also be added for one guest.
- `GuestTurns.tsx`: "For our guests" on Today. Yours; the hosting team also sees what nobody has and what didn't happen by itself.
- To add an automatic step: a `when` in `private.guest_step_check` and a row in `guest_steps` with that key.
- A step counts from the day it was set, so guests already here don't get a list of old things.
- Steps close by themselves once someone has left, and the ones for before they come once their arrival is confirmed (`instance/migrations/20270517900000_protopia_guest_steps_close.sql`).
