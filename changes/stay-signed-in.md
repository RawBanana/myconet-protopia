---
bump: patch
title: You stay signed in on your phone
public:
  - The portal no longer asks you to sign in again after a moment when it couldn’t check your session.
  - Signing out signs out only the device you’re on.
---
Roux: "every time I go onto the app or the PWA, it makes me log in again". The access token lasts an hour, so nearly
every visit from a phone refreshes it. Supabase's client deletes the session's cookies on any answer but 502–504, also
on "not now" (409, 429, 500), so one bad moment signed a person out while their session was still good.

- `core/lib/supabase/keep-session.ts`: a refresh that gets "not now" is tried again twice, and if it still fails the
  cookies stay. The page then says "One moment, reconnecting…" and reloads itself, instead of the signed-out Welcome.
  A session that is really over (400, 401, 403) still signs out. In the browser "not now" reads as 503, which
  Supabase's client retries by itself.
- `/api/auth/keep`: the server writes the browser's session cookies again after each sign-in and refresh. Safari and
  every iPhone browser drop a cookie written by the page after seven days.
- `middleware.ts`: a redirect carries the refreshed cookies (they were lost), and someone signed in who opens
  /auth/login goes to /dashboard instead of Edit profile.
- Sign out is `scope: 'local'`: it was every device.

No migration.
