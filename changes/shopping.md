---
bump: minor
title: Shopping, what we need, when it comes and what it costs
public: Anyone who is here can add to one shopping list. It goes on the next delivery or shopping run by itself, and the team marks what was bought and what it cost.
---
Roux (Protopia, 23 Dec): "define delivery days and rough times for things and start booking them in properly ... people can
put the shopping list on the portal ... then we can mark them as bought ... it's really important to track the costs". New
optional module `"shopping"`: `/shopping` (List, Deliveries, Costs, What we have), `POST /api/shopping`,
`web/src/modules/shopping/`, and deliveries on the Calendar's Daily layer. Needs
`instance/migrations/20270304900000_protopia_supply.sql`; everything is read and changed through its functions.
