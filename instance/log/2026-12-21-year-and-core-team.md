# 2026-12-21 — The year, the core team, the volunteer limit and "I'm interested" (built, not deployed)

- **Who:** Roux (with Claude), after the core team meeting of 21 December. Roux approved building all four, in this order.
- **What:** `/calendar/year` (the year in three layers: open space, flagship programs, outside organisers; each program goes idea, held, confirmed; only admins hold and confirm; confirmed goes on the public calendar), `/circles/core-team` (each role's lead, backups, on site or remote, and when nobody on site would cover it), a warning at Approve when a volunteer would go over the limit (4, `community_settings.volunteer_limit`; it never blocks), and the public `/coming-up` page with "I'm interested" on the ideas the team opens for it.
- **Migration:** `instance/migrations/20270216900000_protopia_year_and_core_team.sql`, safe to run again. **Not applied**: waits for Roux. Until it is, the two team pages say so, Coming up is empty and Approve shows no warning.
- **Who reads what:** the year and the core team are for admins, circle and task leads, and the hospitality lead. Emails of interested people: admins only. Everyone else gets only what `public.coming_up()` returns.
- **Second brain:** nothing is written there yet. Follow-up: confirmed programs and agreed roles as notes, with the Playbook's pages.
- **Not in this repo:** the first dates and role suggestions name people, so they are a separate SQL file with Roux.
