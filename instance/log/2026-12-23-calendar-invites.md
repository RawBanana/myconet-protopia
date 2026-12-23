# 2026-12-23: calendar invites for everyone on site (Claude, for Roux), built, not live
- Calendar › **Invites** (admins): on/off (off by default), which kinds of event (core and community; not daily), how many
  days ahead (3: with 14 the first send was about 20 emails each), who gets them, who has no email, what would go out, "Send me a test". Each event's pop-up can say otherwise.
- One email per person, only their own address in it, from the bookings' Gmail (`STAYS_SMTP_PASSWORD`). No new secret: the
  hourly run uses `STAYS_DAILY_SECRET`. At most 300 a day (Gmail allows about 500, and bookings share it).
- A repeating event from a linked calendar is one invite that repeats. A run compares what each person's calendar holds
  (`calendar_invites.snapshot`) with what it should hold, so arrivals, departures, changes and deletions are all one rule.
- Left out from the start: "Coherence Session w. Circle Leads" (not for everyone); tick it on the event to include it.
- Localhost shows it all and sends nothing; only the deployed Worker sends.
- Second brain: nothing new lands there (an event's own knowledge is the event; addresses are personal data).
- Migration `instance/migrations/20270224900000_protopia_calendar_invites.sql`: applied 23 Dec 2026 (days_ahead was 14 then,
  set to 3 in the window afterwards). Reads `profile_contacts` (20270225900000, data gaps) when it's there.
- Not checked yet: a real invite opened in Gmail, Outlook and Apple Calendar ("Send me a test", after the deploy).
