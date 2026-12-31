# Shopping

- `/shopping`: List (anyone who is here), Bulk (the same), Deliveries (everyone reads, the team changes), Costs and What we have (the team).
- The database decides everything: `supply_board()` reads, `supply_act(jsonb)` changes, `supply_send_list(trip)` sends the list on
  WhatsApp, `supply_calendar(from, to)` feeds the Calendar. The tables can't be read directly. "Team" is `private.supply_role()`.
- A weekly day (`supply_days`) books dates (`supply_trips`) three weeks ahead. A thing goes on the next date that brings its
  kind and whose list is still open; an urgent one also goes on a closed list.
- Money: receipts, plus the own prices of things that aren't on a receipt. Colones and dollars stay apart until a rate is set.
- WhatsApp: whoever shops (`supply_buyers`) writes to the community's number; `modules/whatsapp/team/anything.ts` reads it.
- Sending the list has one switch (`supply_switch`, `Sending.tsx`), off until an admin turns it on. Off blocks sending by hand too.
- Bulk (`BulkList.tsx`, `bulk.ts`): the dry goods (`supply_staples`), counted about once a month (`supply_counts`). Used = left then +
  bought since - left now; what to buy lasts 35 days. `supply_bulk()` reads, `supply_bulk_act(jsonb)` changes. What's to buy is an
  ordinary list item with `bulk` set: it waits for a trip of kind `bulk`, never the next food run. Four weeks after a count the
  kitchen circle gets one task, which closes itself.
- Driver (`Driver.tsx`, `driver.ts`): what trips, shop runs and fetching things cost (`driver_prices`). Everyone here reads it and asks for a
  missing price, the team fills it in. One trip can hold several prices (one way, there and back, an option in words); `saves` is worked out by the
  database, only from two known prices. `driver_prices_list()` reads, `driver_prices_act(jsonb)` changes; the AI chat (`assistant/lib/live.ts`)
  and WhatsApp (`private.hub_actions`: driver_prices, driver_price_ask, driver_price_set) answer from the same rows, and never guess one.
- `ops.ts` holds the sums, with tests.
