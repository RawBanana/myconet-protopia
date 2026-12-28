# Playbook (optional)

How the community works, in one place: for visitors, for the people living here and for the team. Route `/playbook`,
on with `"playbook"` in `instance/config.jsonc` › modules. Asked for by Roux, 21 Dec 2026.

| Who reads it (`audience`) | Who that is |
|---|---|
| `everyone` | Anyone, without an account |
| `residents` | People with a confirmed stay, now or coming, anyone marked on site, and the team |
| `team` | Circle leads, project leads, the hospitality lead and admins |

An account alone opens nothing internal, because joining is instant. The database decides (`playbook_level()` and row
security on `playbook_pages`): every read goes through the person's own session, never the service client.

- `lib.ts`: words, search, grouping, checking what the editor sends (tests: `lib.test.ts`). `store.ts`: reads.
- `PlaybookEditor.tsx`, `/playbook/edit`, `/api/playbook`: admins write markdown pages. Saving is refused when the page
  changed since it was opened. Every earlier version is kept (`playbook_versions`) and can be put back; a deleted page's
  text stays there too.
- `[[slug]]` in a page links another page. Text is rendered by m17-org's `GuideText` (React elements only, no HTML).
- The portal assistant answers from the pages the person asking may read.
- The section "Role cards" holds the volunteer role cards; `/info` lists them and answers everyday questions from these pages (`modules/info`).
- A circle's own roles and guides stay in Circles › Roles & guides; the Playbook links there.

**The pages' text is not in this repo, which is public.** Migration: `instance/migrations/20270213900000_protopia_playbook.sql`.
