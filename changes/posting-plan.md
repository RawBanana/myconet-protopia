---
bump: minor
title: A posting plan that follows the program
public:
  - Marketing assets has a second tab, Posting plan. It shows three posts a day, morning, midday and evening, spread over the channels, and suggests what each could be about from the calendar, the year and the order of events.
  - Anyone here can add a photo or a clip to the evening post. Nothing goes out before an admin says yes, and never before everyone who can be recognised did.
  - The order of events shows what is posted this week and which step it helps.
---
Roux (1 Jan 2027) wants posting planned with everything else that goes on: one post a day from our assets, one film, one from someone here. `marketing/plan/` (`lib.ts` is the whole logic,
with tests), `/marketing/plan`, `brain/OrderClient.tsx`, `marketing/postiz-server.ts › schedulePlanned`. Suggestions aren't stored: they are worked out when the page opens, so they move with the
program. What was chosen stays and says "The plan changed" when its event moved. What came of a post counts in the next suggestions. Without `POSTIZ_API_KEY` approved posts only wait.
Migration: `instance/migrations/20270519900000_protopia_posting_plan.sql` (`marketing_slots`, `marketing_plan`, `marketing_posts.plan_id`, `brain_steps.post_reason`). Before it has run the page says so and nothing else changes.
Second brain: nothing lands there yet; same follow-up as the assets.
