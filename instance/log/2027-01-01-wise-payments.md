# 2027-01-01 — Payments from Wise find their guest (20270526900000)
- Money into the community's Wise account is matched to a stay and marked as paid when it's clear; the rest waits on `/money`, "Who is this from?". How it works: `web/src/modules/m20-stays/wise/README.md`.
- Off until the secret `WISE_API_TOKEN` is set on the Worker (optional: `WISE_PROFILE_ID`, `WISE_WEBHOOK_KEY`). Names only here; the values live in the hosting.
- Webhook address: `https://portal.protopia.community/api/money/wise/webhook`.
- Open: the Pay with Wise button still opens the link set on 1 December. Money paid into another account isn't seen by this key, so the link and the key have to be of the same account.
- Hosts no longer read payments that have no stay; those are for admins. The "host: reads money with no stay found" line of `stays-boundary.sql` therefore fails on a database with this migration, as it should (that test is for core's own migrations).
