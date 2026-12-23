# 2026-12-23 — Pages open at once and follow changes live (Claude, for Roux)

Roux: "the front end on wherever it's hosted right now is super slow, and the pages need to load instantly … And use
real-time subscriptions where it makes sense."

**Why it was slow** (measured signed in on portal.protopia.community, 23 Dec): Operations 4.2–4.5 s, Calendar 3–3.6 s,
Members and Circles 2.3–2.6 s, Dashboard 2–2.3 s. The database is in Oregon (AWS us-west-2); the Worker ran wherever the
reader entered Cloudflare (London in that test), and a page makes 10 to 20 trips to the database one after another.
Nothing showed until the last one was back.

**What changed**
- The Worker runs beside the database: `cloudflare.placement` in `instance/config.jsonc` → `placement` in wrangler.
  After the deploy, the response header `cf-placement` says where it ran.
- The session is checked by its signature on the server (`getClaims`) instead of asking Supabase Auth two or three times
  a page; one client per page render, so the layout and the page share what's loaded once.
- Operations, a task's page, Calendar, Dashboard and the layout ask for their data together.
- Every section has a `loading.tsx` (an outline the moment you click); pages you visited, point at or have in the menu are
  kept ready in the browser for five minutes.
- `LiveRefresh`: the database says "table X changed" (never what) on the private Realtime channel `portal`; open pages read
  themselves again and the kept copies are thrown away. Your own saves do the same at once.

**Database:** `instance/migrations/20270218900000_protopia_live_updates.sql`, applied live 23 Dec 2026 (61 tables; the two
Instagram tables don't exist yet: run `select private.watch_for_portal('instagram_messages')` and `…('instagram_contacts')`
after their migration). A new feature's migration adds its own tables the same way.

**Measured against a stand-in database with 140 ms per trip:** Operations 2.0 s → 0.6 s from the code alone; with 10 ms per
trip (beside the database) 0.08 s. A menu click on a page kept ready: about 13 ms.

**To know:** someone signed out elsewhere counts as signed in until their token ends (an hour at most), as the database
already treated it; what they may do is still read from their profile every time.

**Open:** deploy (waits on Roux's merge), then measure the live portal again.
