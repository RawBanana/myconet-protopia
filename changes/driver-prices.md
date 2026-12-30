---
bump: minor
title: What the driver charges, in one place
public:
  - Shopping has a new part, Driver: what trips, going to the shop and fetching things cost. Search for it, or ask for a price that isn't there yet.
  - The assistant in the chat and on WhatsApp answers from the same list, and says so when a price isn't known.
---
`modules/shopping/Driver.tsx`, `driver.ts`; migration `20270506900000_protopia_driver_prices.sql` (run it before the code; without it the tab isn't there).
