# 2027-01-01 — Birthdays

- **Who:** Roux (with Claude)
- **What:** see `changes/birthdays.md`.
- **Migration:** `20270521900000_protopia_birthdays.sql`. Already run on the live database on 1 January 2027, before the portal release. Never run it again. `20270522900000_protopia_birthdays_asked_in_portal.sql` runs right after the portal release and turns the questions on.
- **Tested:** `supabase/tests/birthdays-boundary.sql` on a local Postgres, and the pieces in a browser at 1280 and 390 px with made-up people. Not on a real phone.
