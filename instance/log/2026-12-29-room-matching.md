# 2026-12-29 — Rooms matched to people, by itself or after approval (built, not deployed)
- Migration `20270429900000_protopia_room_matching.sql` first, then the portal. New job `protopia-room-matching`, every ten minutes; it only calls the portal when a stay or a room booking changed. No new secret: it uses `meetings_sweep_secret` and `myconet_url` from the Vault.
- `bookings_guard` has one narrow exception, for this job's own changes of a guest's room.
- Starts with: a free bed for someone booked without one by itself; every other room change asks first. An admin changes that under "What happens by itself" on Bookings.
