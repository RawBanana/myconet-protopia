---
bump: minor
title: One box for what needs the team, and a calmer Laundry
public:
  - For the team, Today has one box, Needs the team, with arrivals to check, what was left with nobody, suggestions and data gaps. Arrivals are answered right there.
  - Laundry says its numbers in one line. Tap one to see only those bags.
  - Laundry writes out its most urgent warning and counts the others, one tap away, so the bags come first.
---
Roux (28 Dec 2026): "We need to streamline it whilst keeping all of that complexity active". Round three of the usability review.
`m00-dashboard/NeedsTeam.tsx`; `GapsNotice` keeps only the question about yourself, `TiesNotices` only what stopped and your own hand-over.
`laundry/LaundryOps.tsx` › `Numbers`, `Alerts`; `ops.ts` › `leavingIds`. No migration, no address changed.
