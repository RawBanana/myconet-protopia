# The Wise payments reader (stays, step 7)

Since 1 January 2027 Wise can be read directly (`../wise/README.md`), which is better: this reader is only needed where that isn't possible. Its payments
go through the same matching and count once. An email alone never marks anything as paid.

Today Wise emails the community's inbox when money arrives, and someone has to look. This reader makes each
payment show on its stay ("Wise received $500") without anyone reading the inbox. **It never decides anything:** an
admin still taps Checked on the stay (Admin › Stays). Proposal: "Coming to Protopia" › Payments.

```
The team inbox ──filter: only Wise's "you received"──▶ payments Gmail (its own account)
                                                        │ wise-reader.gs, every hour
                                                        ▼
            POST /api/stays/payments/incoming  (x-stays-key = STAYS_PAYMENTS_SECRET)
                                                        │
          a stay's reference (STAY-4821) found? ──yes──▶ the stay: "Wise received $500", source wise-email
                                                 └─no───▶ /money: "Who is this from?"
```

## What it reads and sends

- Only the payments mailbox, and in it only Wise's emails (the `QUERY` setting). It reads the amount, the currency,
  who sent it, the reference the payer typed, the subject and when it arrived, and sends those facts. Not the email.
- Each email is labelled once it's in the portal: `stays-done`; a Wise email that isn't money coming in:
  `stays-not-a-payment`; one the portal couldn't read: `stays-problem` (look at it by hand). If the portal is down,
  nothing is labelled and the next run tries again. The portal keeps each email once (by Gmail's message id), so a
  second send does nothing.
- Google's limits for a free account (developers.google.com/apps-script/guides/services/quotas, read 28 Nov 2026):
  90 minutes of timed runs a day, 6 minutes a run, 20,000 web calls a day. One run takes seconds.

## Setting it up (once, at go-live)

1. **A payments Gmail account**, only for this (its password in Bitwarden).
2. **In the community's inbox**, forward only Wise's "you received" emails to it: Settings › Forwarding (verify the
   address), then a filter `from:(wise.com) subject:(received OR "sent you")` → Forward to the payments address.
   Whoever runs the inbox does this; nobody else needs its password.
3. **One real Wise "you received" email** in the payments mailbox (it holds a payer's name: it stays out of the repo).
4. **The secret**: make a long random value, put it in Bitwarden, then
   `cd web && npx wrangler secret put STAYS_PAYMENTS_SECRET` (the portal), and the same value as `SECRET` below.
5. **The script**: signed in to the payments account, open script.google.com › New project, paste
   `wise-reader.gs`, and in Project Settings › Script properties add `ENDPOINT`
   (`https://<portal>/api/stays/payments/incoming`), `SECRET`, `PREFIX` (your community's reference prefix, `STAY` by default).
6. Run **`testParse`** (it asks for permission to read the mailbox and to call the portal). Its log shows what it
   would send for the newest emails. If the amount, currency, sender or reference come out empty, adjust the
   patterns in `amount_`, `sender_` or `reference_` for Wise's wording, or `QUERY`, and run it again.
7. Run **`installTrigger`**: from then on it runs every hour.

To stop it: delete the trigger (Triggers, left menu), or remove `STAYS_PAYMENTS_SECRET` from the portal.

## In the portal

- `web/src/app/api/stays/payments/incoming/route.ts`: takes up to 25 at a time, answers per email (`matched`,
  `unmatched`, `duplicate`, `invalid`, `error`), so the script labels only what it can let go.
- `web/src/modules/m20-stays/lib/incoming.ts`: the matching. A guest's "I paid" for about the same amount gets what
  Wise saw; otherwise the stay gets a payment with source `wise-email`. Never checked. The team is emailed
  "Wise received $500 for STAY-4821 (Lena)".
- `stay_incoming_payments` (migration `20270106000000_stays_incoming_payments.sql`): every email's facts, readable by
  admins and the hospitality lead, kept 12 months. Admins match money with no stay found by its reference, or set
  it aside ("Not for a stay"), on Admin › Stays › Today; it's also in the morning summary.
