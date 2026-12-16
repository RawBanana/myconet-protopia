# 2026-12-16 — WhatsApp team step hands on non-team messages

- **Who:** Roux (with Claude)
- **Why:** Jimena (on the team list) sent a laundry voice note ("di mi ropa sucia hoy") and later asked where her laundry was. The team step caught both and answered "passed on to the team" / "no information".
- **What:** the team engine returns `hand_on` for messages about guest services (own laundry, a stay, prices, guest questions). The website's team step then lets the message through to laundry and the booking assistant (Lovable commit fb0857e2, which also carries the AI thread's Spanish/English laundry words, 2ae9dbb4).
- **Deploy:** Lovable site published twice (deployments 24263e42…, then 535989d1…), with Roux's OK.
- **Verified:** 14:56 UTC, with Roux's number added to the team list for the test: "How much is a month in the dorm?" was answered by the booking assistant (source ai). Roux's number was then removed from the team list again.
- **Backfill:** Jimena's laundry request was added by hand (laundry_requests 53e59b06…, Glass house 1, dated to her voice note at 02:26 UTC 16 Dec). Roux said "cabin 1", and the site describes Glass house 1 as a private cabin. Her stay record still says Female dorm bed 2. Laundry staff were not notified by this insert.
