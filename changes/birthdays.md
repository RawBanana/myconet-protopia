---
bump: minor
title: Birthdays
public:
  - You can add your birthday in your profile, day and month only. The team sees it; everyone at Protopia sees it on the day only if you tick that.
  - For the team, Today says whose birthday is coming up, from a week before, and data gaps ask for the missing ones of people who are here or coming.
---
Roux (1 Jan 2027) wants birthdays known for guests who are here or coming, and a heads-up before each one. How it works: `web/src/modules/birthdays/README.md`.
No year is stored, so nobody's age shows. "Rather not say" closes the question. Nothing is sent to a guest. Also from WhatsApp and `/api/mcp`
(`birthdays_soon`, `birthday_get`, `birthday_set`). Second brain: nothing new lands there; a birthday stays on the person.
Migration: `instance/migrations/20270521900000_protopia_birthdays.sql` (table `birthdays`, data gap kind `birthday`), then `20270522900000_protopia_birthdays_asked_in_portal.sql` (each person is asked for their own on Today, never one person for everyone's on WhatsApp).
