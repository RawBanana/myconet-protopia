# Payments from Wise

Money that comes into the community's Wise account is put on the right stay and, when it is clear whose it is, marked as paid. Everything else
waits under "Who is this from?" on `/money` (admins). **It only reads.** Nothing here can send or move money, and the code has no call that could.

```
Wise ──signed notice──▶ POST /api/money/wise/webhook ─┐
Worker, every hour ───▶ POST /api/money/wise/run ─────┼─▶ wise_keep: one payment, one row ─▶ match.ts: clear? ─yes─▶ wise_settle: paid
Wise's email reader ──▶ POST /api/stays/payments/incoming ┘                                              └─no──▶ "Who is this from?"
```

## Files

- `parse.ts`: what Wise says (notices, statements, the activity list), and whether Wise signed it. `api.ts`: the calls to Wise, all GET.
- `match.ts`: whose payment it is. No network; the server and the page use the same answer.
- `server.ts`: keep, decide, settle, look. `../../money/WhoPaid.tsx`: the list. `api/money/wise`: its buttons (match, not a guest, undo, look now).
- `instance/migrations/20270526900000_protopia_wise.sql`: the counting, in the database. `supabase/tests/wise-boundary.sql`, `wise.test.ts`: the checks.

## Rules

- **One payment counts once**, however often and from wherever we hear of it: same number, or the same amount and currency within 48 hours with no
  other name. One an admin or the guest wrote down already is tied to it, not added.
- **Clear** is one of: its booking code; a guest's first and last name with an amount that fits; a sender an admin matched before. Never more than is
  still to pay, never another currency, never two possible stays, never money from more than 10 days ago. An email alone never marks anything as paid.
- **Less or more than the bill** is recorded as what it is. Another currency: a person says what it counts for.
- **Undo** puts the stay back as it was (a room that was held gets at least two more days), and the portal won't match that payment by itself again.
- Wise took it back (refunded, cancelled): it comes off the stay.
- A first payment that counts sends the guest the same "You're coming!" as an admin's Checked.
- Names and amounts that aren't a guest's are for admins only. Hosts see what is on a stay.

## Connecting it

Off until there is a key: notices get 503 (Wise tries again for two weeks), the hourly look 404, the page shows nothing. Secrets go in the hosting, never in
the repo, the database or a chat.

1. In the **company's** Wise account, make an API token (Settings, developer tools; the most limited kind it offers). `cd web && npx wrangler secret put WISE_API_TOKEN`.
2. In the same place add webhooks to `https://<portal>/api/money/wise/webhook`, for account details payments and for balance updates.
3. Press Look now on `/money`.

Optional: `WISE_PROFILE_ID`, when the key belongs to a person with several accounts. `WISE_WEBHOOK_KEY`, should Wise change its public key. `WISE_API_BASE`, for local checks.

## What Wise allows (docs.wise.com, read 1 January 2027)

- The notice has the sender's name, never the message they wrote. The statement has both, but for a personal token only in some countries (US, Canada,
  Australia, New Zealand, Singapore, Malaysia). Elsewhere the activity list is read instead: names, no message. The page says so.
- A notice is signed by Wise whoever's account it is about, so its profile has to be ours too.
- Tried with made-up notices in the shape of the documentation. The first real ones are worth a look.
