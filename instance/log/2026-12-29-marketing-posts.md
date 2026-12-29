# 29 Dec 2026: Marketing assets into Postiz, and sorted by reason and use (Claude, for Roux)

- What: see `changes/marketing-posts.md` and `web/src/modules/marketing/README.md`.
- Migration: `instance/migrations/20270417900000_protopia_marketing_posts.sql`, after 20270415900000 and before the code.
- New secret: `POSTIZ_API_KEY`. Without it the page works and posting doesn't show.
- Checked: `supabase/tests/marketing-posts-boundary.sql`, unit tests, and the page against a stand-in for Postiz. Never
  against the real Postiz.
- Open: not released; the secret; the community's channels in Postiz, in a group with its name.
