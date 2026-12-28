---
bump: minor
title: Accounts and logins
public: People has a new tab for the team, Accounts. It lists the accounts we have elsewhere, who looks after each one and what the next person needs to know. Passwords stay in the password manager.
---
Roux (Protopia, 28 Dec): every account tracked, with a handover for whoever needs it next, and a history of who did what.

- `/admin/accounts` (module `accounts`): whose each account is, who else gets in, the second step and recovery codes, the cost, a
  note for the next person, a link to the password's entry. What's missing shows on each. Copy one or all as a handover text.
- For admins and the people they let in; someone named on an account sees that one. Every change, opening and copy is written down.
- Text that looks like a password, a code or a key is refused.
- Hand over also lists the accounts of someone who leaves.
- What it adds to the second brain: nothing, on purpose; who holds which login stays in the portal.
- Migration: `instance/migrations/20270407900000_protopia_accounts.sql`. Run it before the page is deployed.
