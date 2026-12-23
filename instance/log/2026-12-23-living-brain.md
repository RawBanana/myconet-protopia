# 2026-12-23 — Living brain (/brain): the order of events, what the portal notices, what it learns
- Migration `20270217900000_protopia_living_brain.sql`: applied to the live database on 23 Dec 2026, with its first content
  (kept outside this public repo).
- Two timed jobs in the database: `protopia-brain-think` (every hour, numbers and proposals) and `protopia-brain-daily`
  (05:20 Costa Rica, posts to `/api/brain/sweep`). The daily one gets a 404 until this page is deployed; nothing else depends on it.
- No new secrets: the daily call uses `MEETINGS_SWEEP_SECRET`, sorting notes uses `MINIMAX_API_KEY`.
- Sessions (`20270303900000_protopia_brain_sessions.sql`, applied to the live database on 23 Dec 2026): `/brain/session`, where the team decides priorities together, and
  each person's tasks for the current step first on the dashboard. Decision to confirm with the community: when people don't
  agree, the current step's lead decides (changeable in every session).
