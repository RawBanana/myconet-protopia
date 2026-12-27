# Shopping

- `/shopping`: List (anyone who is here), Deliveries (everyone reads, the team changes), Costs and What we have (the team).
- The database decides everything: `supply_board()` reads, `supply_act(jsonb)` changes, `supply_send_list(trip)` sends the list on
  WhatsApp, `supply_calendar(from, to)` feeds the Calendar. The tables can't be read directly. "Team" is `private.supply_role()`.
- A weekly day (`supply_days`) books dates (`supply_trips`) three weeks ahead. A thing goes on the next date that brings its
  kind and whose list is still open; an urgent one also goes on a closed list.
- Money: receipts, plus the own prices of things that aren't on a receipt. Colones and dollars stay apart until a rate is set.
- WhatsApp: whoever shops (`supply_buyers`) writes to the community's number; `modules/whatsapp/team/anything.ts` reads it.
- Sending the list has one switch (`supply_switch`, `Sending.tsx`), off until an admin turns it on. Off blocks sending by hand too.
- `ops.ts` holds the sums, with tests.
