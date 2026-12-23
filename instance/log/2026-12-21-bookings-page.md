# 2026-12-21 — Bookings: full width, sections that fold, booking edited in the side panel

- **Who:** Roux (with Claude)
- **What:** design decision #158. `/admin/bookings` uses the whole width with a two-line top; groups of rooms fold; a click on a bar opens the booking beside the calendar in a panel you can widen; its fields are changed in place. "Booked before" now reads "Booked before the portal".
- **How a change is saved:** the stay page's own routes and functions. A booked stay's **room** moves by its room booking (`bookings.item_id`; the stay follows it), or `stay_assign_bed` when it has no bed yet. No guest is emailed, except on Cancelled when you say yes.
- **Files:** `web/src/modules/m20-stays/` (`admin/StayFields.tsx`, `Inline.tsx`, `Fold.tsx`, `use-kept.ts`, `stage-moves.ts`, `panel-parts.tsx`, `lib/room-group.ts`, and the calendar, panel and their CSS).
- **Migration:** none. Booking a bed for a stay that has none needs `20270211900000_protopia_beds.sql`.
- **Status:** tested in a browser against made-up bookings, not on the live data; not deployed.
