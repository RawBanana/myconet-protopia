# 2026-12-31 — Leads with a timeline
- `20270507900000_protopia_leads.sql`: leads, what they're known by, notes on them, and the triggers that make them. It also makes the leads of everyone so far. Safe to run twice. Runs before the portal part.
- `20270511900000_protopia_leads_list_faster.sql`: the list reads each table once, not once per lead (1,471 made-up leads: 18.6 s before, 0.13 s after, the same answer). One lead brings the few with the same first name. Safe to run twice.
- `inbox.instagram.leads` is off: the database makes the lead of a new Instagram DM, so no stay is made for it.
- Checked with made-up people on a local database at 1280 and 390 px, in English and Spanish, as an admin and as the hospitality lead. Not tried on a real phone.
- The same person can be there twice when nothing links their number and email: `SamePerson` offers it by name, someone presses, and it can’t be undone.
