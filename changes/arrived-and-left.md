---
bump: minor
title: Has someone arrived, has someone left
public:
  - For the team, Today asks from someone's arrival day whether they've arrived, and from their last day whether they've left. One tap answers it, with Undo for an hour.
  - Coming and going says Arrived once the team has confirmed it, and someone who left goes off the list.
---
Roux (1 Jan 2027) wants arrivals and departures marked, and asked about in "Needs the team". `ties/DayQuestions.tsx`, `m00-dashboard/NeedsTeam.tsx`, `TodayV4.tsx`,
`m20-stays/admin/stage-moves.ts` (a Departed stay can go back On site until its last day is over), `ComingGoingList.tsx`. An answer never changes dates, price or sends anything;
"Didn't come" cancels the stay and frees its bed, after asking. Also from WhatsApp and `/api/mcp`. Second brain: nothing new lands there; it's in the stay's history.
Migration: `instance/migrations/20270518900000_protopia_arrived_and_left.sql` (`stays.left_at`, `left_by`, `day_questions`, `day_answer`).
