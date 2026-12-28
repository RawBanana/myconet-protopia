---
bump: minor
title: Info, one page with what you need quickly
public: A new page, Info, is in the phone's bottom bar. It has what to do in an emergency, the ten role cards, what to do in everyday situations, and the most used links. Roles on Today and the Schedule open their card.
---
Roux (Protopia, 28 Dec): role cards easy to find, and one bottom menu item that is literally an info sheet.

- `/info` (module `playbook`): emergencies first, then role cards, "What to do when", and links. It holds no facts of its own: every answer is
  a section of a Playbook page, read as the person asking, so editing the page changes the answer. Fire and who to call
  always show: 911 and the team until the Playbook says more, for visitors too.
- Role cards are Playbook pages in the section "Role cards", public, edited like any page. PDFs to print: `web/public/role-cards/`.
  A note only for people living here goes on the residents' page `role-card-notes`, under the card's title; it shows on the card for them.
- The phone's bottom bar always has Info. It takes the place of Calendar for members, Schedule for leads and Chat for admins; those stay in Menu.
- Phone numbers written as +506 0000 0000 in a guide can be tapped to call.
- What it adds to the second brain: nothing yet; the Playbook's pages, these included, are a follow-up there.
- Migration: `instance/migrations/20270403900000_protopia_role_cards.sql` (ten pages; run it before the release).
