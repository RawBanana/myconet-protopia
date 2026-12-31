# People: leads and timelines

- **A lead is a person, not a form.** `public.leads` has one row per person; `lead_keys` holds what they're known by (phone, email, Instagram, account). Triggers on
  the tables where people first show up call `private.lead_seen`, which finds, makes or joins leads. An error there is a warning: it never stops a message.
- **Who isn't new:** the team, people who live here and test accounts have a row too (their timeline needs it), and the page leaves them out (`leadState` in `leads.ts`).
  Machines (no-reply addresses) and people only we wrote to get none.
- **Where someone stands isn't stored.** `leadState` works it out from their stay, their account and who has written. Only "not a lead" and "not interested" are kept,
  and someone who wasn't interested opens again by themselves when they write.
- **Two leads become one** when a booking, a form or someone on the team gives a number or email the other has. Two portal accounts never do, nor a couple with one phone.
- **One person's page never reads the whole list.** `leads_list(id)` gives that lead and the few with the same first name. A new column there: read its table once for the list, never per lead.
- **The same person twice?** `alike` guesses by name and `SamePerson` (`LeadActs.tsx`) shows them side by side on a person's page. Someone presses the button; names alone
  never join anyone. It can't be undone.
- **The timeline** (`public.person_timeline`, `Timeline.tsx`) is read when a page opens, the newest 60 first, and never for the list. Admins get everything; the
  hospitality lead gets the stay, tasks and events. Leads, messages and notes are for admins.
- **Live:** leads aren't on the live channel, because each message touches one and every open page would read itself again. `use-messages.ts` listens to the messages.
- **Another way in?** Add its table to `private.lead_on_change` and `private.leads_watch`, and its entries to `person_timeline` and `timeline-words.ts`.
- Checks: `leads.test.ts`, `supabase/tests/leads-boundary.sql` (needs the community's migrations).
