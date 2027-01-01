# 2027-01-01 — Has someone arrived, has someone left

- **Who:** Roux (with Claude)
- **What:** see `changes/arrived-and-left.md`.
- **Migration:** `20270518900000_protopia_arrived_and_left.sql`, already run on the live database on 1 January 2027, before the portal release. Never run it again.
- **Tested:** `supabase/tests/arrived-and-left-boundary.sql` on a local Postgres, and in a browser at 1280 and 390 px with made-up people. Not on a real phone.
