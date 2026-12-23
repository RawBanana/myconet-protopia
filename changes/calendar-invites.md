---
bump: minor
title: Calendar invites for everyone on site
public:
  - People on site can get the community’s events in their own calendar, by email. Changes and cancellations follow by themselves.
  - Admins choose which kinds of event send invites, and see who has no email address.
---
Roux: "send calendar invites to everyone on site if we have their email address". Off until an admin turns it on (Calendar ›
Invites). What to send: `m14-events/lib/invite-plan.ts` (tested); sending: `lib/invites.ts`; the hourly run: `web/worker.ts`.
Migration: `instance/migrations/20270224900000_protopia_calendar_invites.sql`.
