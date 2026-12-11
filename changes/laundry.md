---
bump: minor
title: Laundry, requests and a ledger of what each room owes
public: A Laundry tab where people ask for laundry for their room and see what they owe, and admins keep the ledger of what's waiting, owed and paid; with WhatsApp, guests can ask by message and the laundry person's weights come in by message too.
---
Roux (Protopia, 11 Dec): "someone goes to the portal and they say, hey, I have laundry … the laundry is $5 per kilo …
it needs to keep a ledger of paid and unpaid … the person weighs it and sends a message back … from one number, which
says the room number and the weight … then it can send a message to that room and say, hey, your laundry's on its way.
It'll cost X. Please pay with the payment link." A new optional module, `"laundry"` in `instance/config.jsonc` ›
modules (off by default): a Laundry item under You and the page `/laundry` (`web/src/app/laundry/page.tsx`,
`web/src/modules/laundry/`), for anyone signed in.

- Everyone: "I have laundry" with the room and WhatsApp number filled in from their current stay, and their own
  requests with the weight, what they owe and a Pay button (the payment link, once there is one).
- Admins: the ledger (To weigh, Owed, Paid, All, with totals), the weight (price copied at weighing, so a later price
  change never rewrites the ledger), Tell them on WhatsApp, Mark paid / Not paid, Cancel / Reopen, and the settings:
  price per kilo ($5), currency, the laundry person's number(s), payment link (empty for now: the message says the link
  will follow), the approved template for "on its way" after WhatsApp's 24 hours, and "Laundry on WhatsApp" (off until
  an admin turns it on).
- WhatsApp (needs the `whatsapp` module and its automatic-reply runner, `POST /api/whatsapp/rules/run`): each new
  inbound message goes to `web/src/modules/laundry/whatsapp.ts` before the rules. From the laundry person's number,
  "Room 4 3.2kg" (one bag per line) weighs the room's oldest open request (or logs one), tells the room "on its way,
  3.2 kg, $16, please pay with this link", and replies with what was recorded; a line with only a room or only a weight, or a room that doesn't exist, gets a question ("What did Room 4 weigh?") and the answer is read for 2 hours. From anyone else, a message about laundry
  with a room ("I've submitted laundry for room 4") is logged and acknowledged; without a room the number asks which,
  and reads the answer for 2 hours. Those messages get no automatic reply from the rules. Every laundry message is queued in `whatsapp_messages` (source 'laundry', a uuid `client_ref` derived from the request and message, so a retry queues once) for the Lovable site to send, after WhatsApp test mode's `automationAllowed`. Rooms are matched without
  filler words ("Private Room 4" = "room 4" = "#4"), against the accommodation in Bookings. Tests: `parse.test.ts`.
- Tables `laundry_requests` and `laundry_settings` (RLS: admins all, a person reads their own; the portal writes with the
  service role): `instance/migrations/20270127900000_protopia_laundry.sql`.
