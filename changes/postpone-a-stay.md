---
bump: minor
title: Postpone a stay and pick its dates later
public: A booked stay can be postponed when someone cancels or moves their trip. The room is let go, what they paid stays with the stay, and the team picks new dates later.
---
Alban (26 Dec, on WhatsApp): "an option in the portal so when someone cancels, or they're just postponing their stay, to
move their stay into pending dates, with deposit received". M20: stay page › More › Postpone (Approved, Deposit paid,
Fully paid), then a Postponed card to pick new dates and a room. Migration
`instance/migrations/20270323900000_protopia_stay_dates_pending.sql` (`stays.dates_pending_since`,
`stays.postponed_from`, `public.stay_postpone`, `public.stay_pick_dates`).
