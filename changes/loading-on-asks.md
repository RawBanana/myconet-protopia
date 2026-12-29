---
bump: patch
title: You can see that a question is being sent, and that a page is opening
public: Asking someone on the team shows "Sending…" until it’s sent, and a line that opens another page shows a spinner until that page is there.
---
Asked for by Roux (29 Dec 2026). Three places ask someone: the lines under "Needs the team" on Today, "Ask on WhatsApp"
on Data gaps, and "Ask someone" under Team check-ins, which now also says right below it how it went. The links in the traffic
lights get the same spinner. New: `LinkArrow` (`core/components/v4`), the arrow for a link inside a list, and a button with
`aria-busy` and an icon spins that icon. No database change.
