# 2026-12-31 — Growth and tracked links
- `20270509900000_protopia_growth.sql`: links, daily counts, what came by a link, and the sums for `/growth`. Safe to run twice. Runs before the portal part, after `20270507900000`. Not on the live channel.
- `growth` in `instance/config.jsonc` holds the website's address and the pages to choose from. No new secret.
- The website's own part (keeping the link during a visit, counting visits) comes after this; until then visits show a dash.
- Checked with made-up people on a local database at 1280 and 390 px, in English and Spanish, and with a pretend Postiz. Not tried on a real phone or with the real Postiz.
