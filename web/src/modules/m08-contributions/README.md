# M08 — Achievements

Badges people earn at Protopia and can share outside it (Roux, 22 Dec 2026).

| Route | File |
|---|---|
| `/achievements` | `ContributionsPage` (server) → `AchievementsClient`: your badges, still to earn, and for admins giving, taking back and editing |
| `/badge/<link>` | `app/badge/[link]/page.tsx`: the public page of a badge its person shared, without the portal around it |
| `/badge/<link>/image` | The picture: 1200×630 for link previews, `?for=story` 1080×1920 for stories |

**Private until shared.** A badge is read by its person and the admins. `share_badge` (only its person) opens the public
page with the name they type, and what it was for only if they tick it; `stop_sharing_badge` closes the page and its
picture. The page never shows a portal profile, an id or who gave it, and asks search engines to stay away. Shared badges
also show on the person's profile.

**Given or earned.** `badges.how`: `given` by an admin (`give_badge`, `take_back_badge`), or `earned` by itself:
`profile_complete`, `community_joiner`, `community_member` follow `user_achievements` (a trigger); `been_here` and
`one_month` follow stays, once a day (`private.earn_stay_badges`, pg_cron). Admins add given badges on the page; a new
earned one needs a migration.

`badge-art.ts` draws every badge as one SVG text (a drawing of the land on a scalloped seal). Tables and rules:
`instance/migrations/20270219900000_protopia_badges.sql`; test: `supabase/tests/badges-boundary.sql`.
"Plan a stay" on the public page is `/book?via=badge`, so a booking says it came from a badge.
