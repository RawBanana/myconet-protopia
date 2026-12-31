---
bump: minor
title: Everyone new is a lead, with one timeline
public:
  - "For admins: People has a Leads tab. Everyone who writes, fills in a form, signs up or asks to stay shows there on their own."
  - Open someone to see everything with them in one timeline, messages, stay, money, tasks and notes, in the order it happened.
  - When someone is there twice, their page offers to make them one person.
---
A lead is made by the database when someone new gets in touch (WhatsApp, email, website form, newsletter, Instagram, a booking, an account), and the same
person on two channels is one lead. `/people/leads` lists them; someone's page (`/people/<id>`, or `/people/l-<lead>` before they have an account or a stay)
has the timeline, which replaces "What happened". The Inbox links to it and opens a conversation from it (`?open=`). Migration 20270507900000. How it works:
`web/src/modules/people/README.md`.
