# 2026-12-28 — Four questions on the booking form (built, not deployed)

- "Introduce yourself" asks: what you do and are working on, what brings you and what you'd like to add, what a normal week here would
  look like, and what helps you live well with others and what you find hard. The last two are new, and campers aren't asked them.
- Kept in `stays.answers` as `typical_week` and `living_together`, so there is no migration. The team reads them on the stay, in its side
  panel and in the inbox. They never go on a profile, and someone else on the stay doesn't get them on their link.
- Stays that exist are unchanged. A member who answered on an earlier stay isn't asked again.
