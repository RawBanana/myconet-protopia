# 2027-01-01 — A posting plan in Marketing assets, tied to the calendar and the order of events
- Migration `20270519900000_protopia_posting_plan.sql` goes before or after the deploy, either way; until then the page is empty and `/order` looks as it did.
- Posts only leave the portal once `POSTIZ_API_KEY` is set and the community's channels are in their own Postiz group. Each still needs an admin's yes.
- Not built: taking a scheduled post off by itself when its event moves (it is shown in red), likes and views from Postiz.
