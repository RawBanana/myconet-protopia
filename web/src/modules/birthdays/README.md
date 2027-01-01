# Birthdays

- A day and a month for a profile, or for a guest with no profile yet. **No year is kept**, so no age can show.
- **Who sees it:** the person, admins and the hospitality lead. Everyone accepted sees it coming up only if the person ticked that in Edit profile; nobody can tick it for them.
- **Coming up:** Today shows it from 7 days before until the day, for people who are here (`birthdays_soon`): a line in "Needs the team", or a box "Birthdays" for everyone else. Your own never shows.
- **Missing ones** are data gaps (kind `birthday`), for people here now or with a confirmed stay. Each person is asked for their own on Today; nobody is asked for someone else's on WhatsApp, though telling it there works. The team sees them all on the data gaps page, and on Today only for guests with no profile or when something else is missing too. They don't count in the data gaps light. "Rather not say" closes the question for good.
- Nothing is sent to a guest. Checks: `birthdays.test.ts`, `supabase/tests/birthdays-boundary.sql` (needs the community's migrations).
