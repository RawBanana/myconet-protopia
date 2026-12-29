---
bump: patch
title: Each button saves by itself
public: Marking one thing as done no longer greys out all the others. You can go on with the next one straight away, and if something doesn’t save, it says so on that item.
---
Roux (29 Dec): on the dashboards, one Done button changed them all and blocked the page until it was saved.

- The cause: each list had one `busy` for all its rows. New hook `core/lib/use-each.ts` keeps it per row (`busy(id)`, `error(id)`), and
  a row stays busy until the page has its new state.
- Used on Today (guest steps, welcomes, still coming, tasks), Order of events, Decide together, the living brain, the guest
  checklists, Hand over, Data gaps, Shopping, a person's duties and tasks, circle leads and join requests, Drafts to confirm,
  money without a stay, and work-trade hours.
- Left as it was, on purpose: windows and forms with one Save, one stay's page, and the schedule, WhatsApp settings and calendar
  links, where each answer replaces the whole list.
- What it adds to the second brain: nothing. No migration.
