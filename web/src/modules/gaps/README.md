# Data gaps

What the portal doesn't know yet (Roux, 23 Dec 2026): missing emails, WhatsApp numbers, diets, leaving dates, event and project leads.

- Page: `/data-gaps` (admins and the hospitality lead). Today shows the team how many there are (a line in "Needs the team"), and everyone one quick question about themselves. Profiles show red badges.
- Everything is dealt with on the page (Roux, 28 Dec 2026): `ToSort` (what WhatsApp couldn't place: the likely next thing is its first button, guessed in `sort.ts`, saved only when someone presses Save), then the gaps, most urgent first, then `SavedLately`, folded, with Change and Undo. Every save shows an Undo for 12 seconds. `instance/migrations/20270405900000_protopia_data_gaps_in_place.sql`: `whatsapp_capture_sort`, `data_gap_change`, `data_gap_questions`.
- A price or payment is only ever saved from someone's yes or amount: the question shows the amount, and nothing is filled in for them.
- Database: `instance/migrations/20270227900000_protopia_data_gaps.sql`. Every 5 minutes `private.data_gaps_sweep()` updates the list from the portal's own data and, when "Send questions automatically" is on, asks one question at a time per person on WhatsApp.
- WhatsApp: an ordinary team question (`whatsapp_team_asks`, topic `data_gap`), so the website needs no change. A trigger reads the answer and fills the field; what it can't read waits as "Answer to read". Undo puts the old value back.
- Who is asked: Roux, for now (`whatsapp_team_people.only_gaps`): one question at a time, the next within a minute or two of an answer (job `protopia-data-gaps-next`), no daily limit, and an open one waits. Outside the 24-hour window it goes as the approved template `protopia_team_alert`. Without an open question Roux's number is a guest's, so the booking assistant can still be tested.
- Order: leads and brain questions of the two next steps, people here, arriving, events, projects.
- Contact emails and phones go in `profile_contacts`, never in the sign-in account.
- Add a kind: `private.data_gaps_now()` (find it), `data_gap_text` (ask it), `data_gap_fill` and `data_gap_act` (save and undo it), and `store.ts`.
- Anything else the brain doesn't know: `private.data_gap_add(key, about, question, question_es)`. Its answer is kept as a brain fact.
- Say anything (`instance/migrations/20270228900000_protopia_whatsapp_anything.sql`): people with `whatsapp_team_people.anything` can put several things in one message. The website reads it (`modules/whatsapp/team/anything.ts`, copied there byte for byte), `whatsapp_anything_apply` saves each part and writes the reply, `whatsapp_captures` keeps one row per part with its undo. What can't be placed, and any message nothing picked up, waits under "Still to sort from WhatsApp". Deleting, money and messages to others wait for a yes and are then done by a person.
