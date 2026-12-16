# 2026-12-15 — WhatsApp dispatch was down; URL fixed

- From about 15:56 UTC nothing on WhatsApp was processed: `public.whatsapp_dispatch_poke` posted to
  `https://protopia-community-hub.lovable.app/api/public/whatsapp/dispatch`. That host now redirects to
  protopiacommunity.com, and the redirect drops the Authorization header, so every call got a 401.
- Fixed 20:50 UTC with Roux's OK: the function now posts to `https://protopiacommunity.com/...` (the bare domain; www
  redirects too). Verified: next call 200, queue emptied, the queued laundry message was sent.
- The function was made by the Lovable site's own migration (`supabase/migrations/20261211215010_…` in that project),
  which still has the old URL; re-running it would break dispatch again.
