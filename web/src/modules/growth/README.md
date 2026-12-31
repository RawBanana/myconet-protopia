# Growth: people in and out, where they come from, tracked links

`/growth`, for admins and circle leads. One read, `public.growth_now()`: sums only, never a name.

- **A tracked link** is six letters and figures. Short address `/go/<code>` (counts it, then sends on with the UTM tags), or the page's own address with
  the tags on it. The code is `utm_content` everywhere, so it is the one thing that travels. On WhatsApp it is in the message: `(via k7m2pq)`.
- **Who came by it.** The website and `/book` pass the code on with what is saved: `growth_arrived('stay' | 'form' | 'interest', …)`. A WhatsApp message is
  read as it is. The first link someone came by counts. Someone's page says which (`growth_link_of`, admins only).
- **Where someone came from**, in this order: their link, what their stay says, what they answered to "how did you hear about us", else **Not known**.
- **Counting is without cookies.** `growth_hits` has a number per day, kind, link, source and page. Nothing about a visitor is kept, not even for a day,
  so someone who comes back tomorrow can't be told apart. Robots aren't counted (`isRobot`). Kept 13 months. Anyone
  can send a count, so a day has a limit: past 300 different lines the rest goes on one line, past 20,000 nothing more is written.
- **The projection** (`project` in `lib.ts`): what is booked, plus the arrivals a week that usually still get booked at shorter notice than that week is away
  (the last 8 full weeks), each staying as long as the middle guest of the last half year. With under 4 full weeks, or under 5 arrivals whose booking day is
  known, there is none and the page says why. Cancellations and longer stays aren't in it.
- **Missing isn't zero.** Before the first visit is counted, the visits show a dash, and the page has a list of what it can't show yet.
- **Every scheduled post** gets a link (`postiz-server.ts`). Where a link in the words can be pressed, our page in them becomes the short link, or it is
  added under them. If the link can't be made, the post still goes out.
- **Settings:** `growth` in `instance/config.jsonc`: the website, our addresses, and the pages to choose from. Without it posts get no links.
- **Not on the live channel:** a visit must not make every open page read itself again.
- Checks: `lib.test.ts`, `supabase/tests/growth-boundary.sql` (needs the community's migrations).
