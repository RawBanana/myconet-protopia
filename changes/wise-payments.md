---
bump: minor
title: Payments from Wise find their guest
public:
  - Once the community's Wise account is connected, money that comes in is put on the right stay and marked as paid by itself when it's clear whose it is.
  - Anything unclear waits on the Money page under "Who is this from?". One tap puts it on someone's stay, and the same sender is known next time.
  - Every match can be undone, and the same payment never counts twice.
---
Roux (1 Jan 2027): read the Wise account, match each payment to the guest and mark it as paid. `m20-stays/wise/` (README there), `money/WhoPaid.tsx`, `api/money/wise` (buttons, `webhook`, `run`), `worker.ts`
(hourly). Only reads. Off until `WISE_API_TOKEN` is set. Replaces "Money with no stay found" on Admin › Stays. Guests' Pay with Wise button is unchanged.
Migration: `instance/migrations/20270526900000_protopia_wise.sql`, run before this version goes live.
