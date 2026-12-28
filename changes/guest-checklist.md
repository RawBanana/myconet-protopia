---
bump: minor
title: A checklist for every guest
public: Every guest has a checklist: what the portal does by itself, and what someone does in person, such as showing them around. Your part shows on Today when it's time.
---
- `/people/checklist`: the standard list, changed by the hosting team: what, when, who, for whom, on or off.
- A guest's page, their stay and the side panel show their own checklist: done, next, late. Steps can be given to someone, skipped or added for one guest.
- Today: "For our guests" with your steps; the hosting team also sees what nobody has and what didn't happen by itself.
- A step can be a WhatsApp message. None is sent until an admin writes it and turns it on.
- Migration: `instance/migrations/20270406900000_protopia_guest_steps.sql` (new timed job `protopia-guest-steps`). Without it the pages work as before.
