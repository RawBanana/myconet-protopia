---
bump: minor
title: Data gaps are dealt with on their page
public:
  - On Data gaps, everything can be settled right there. What came in on WhatsApp and couldn't be placed has a button for the likely next step, such as setting what someone eats or planning next week.
  - Open gaps come before what was saved, with quick answers for prices and payments and a list of people to choose a lead from.
  - Anything saved can be changed, not only undone.
---
Roux: "You need to be able to action the data gaps from the data gaps page." `modules/gaps`: `ToSort`, `SortForm`, `SavedLately` and
`sort.ts` replace `Captures`. Migration `20270405900000_protopia_data_gaps_in_place.sql`.
