# 2026-12-28 — Shopping: the bulk list and the monthly stock count
- `/shopping?view=bulk`: what's left of each dry good, how much to buy and in which shop; from the second count on, how much gets used and a suggested amount.
- Migration `20270404900000_protopia_stock_count.sql`: run it before the page is deployed (without it the page leaves Bulk out). It replaces `supply_place`, `supply_current_trip`, `supply_buy` and `supply_daily`. No new timed job; it sends nothing.
- Sending the list on WhatsApp stays off, and a bulk trip never gets the food runs' shopper by itself.
