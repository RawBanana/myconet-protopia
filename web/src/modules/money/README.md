# Money: in and out each month, and the months ahead

`/money`, admins only. One read, `public.money_now()`; one way to change things, `public.money_act()`. Both check it's an admin.

- **Each amount lives in one place.** Payments on stays, paid laundry, prices and receipts in Shopping and costs in Accounts are read from there.
  What no page has (rent, pay, repairs, a retreat's deposit) is entered here: `money_entries`, once or every month.
- **Three things never mix:** what came in or went out (`done`), what is agreed or planned (`ahead`), and what nobody knows. A stay without an
  agreed total, with a total to confirm, or with its money in the team's sheet is counted under "What isn't in these numbers", never priced.
- **The rest of a stay** is expected in the month they arrive; once that day has passed, this month. Someone who left without paying isn't expected.
- **No costs, no rest:** a month with nothing going out shows a dash for what's left, or it would look like profit.
- **Colones** are added up with one rate for every month (`supply_settings.crc_per_usd`, shared with Shopping). Without it they stand apart.
- **The day of a payment:** `stay_payments.paid_on`, else when the guest said so or Wise saw it, else the day it was written down ("Day not sure").
- **Targets** count from their month until the next one (`money_targets`), for money in.
- Taken out entries are kept (`removed_at`) and never counted.
- **"Who is this from?"** (`WhoPaid.tsx`, `who.ts`): payments from Wise nobody is matched to yet, and the ones matched lately, with Undo. Shown once Wise is connected (`../m20-stays/wise/README.md`).
- Checks: `lib.test.ts`, `supabase/tests/money-boundary.sql` (needs the community's migrations).
