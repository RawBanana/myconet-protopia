---
bump: minor
title: One People page
public:
  - People and Members are one page now. Members see each other there as before.
  - The team sees everyone once, with where they are, their bed, dates, food and duties, and can look at it as hosting, kitchen, schedule, laundry or money.
  - Each person has one page with their stays, duties, tasks, laundry, contact and what happened.
---
The profile (`user_profiles.id`) is the one record; everything on `/people` is read through it with the viewer's own rights
(`web/src/modules/people`). No migration. `/members` and `/admin/people` keep their addresses as tabs of People. The "on site
now" count under Requests and payments no longer counts a party once for each companion.
