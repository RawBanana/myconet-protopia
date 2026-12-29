---
bump: minor
title: Marketing assets in folders
public: Posters, photos, clips and logos have their own page, in folders. Add files, keep the words that go with them, see what's approved and where it was posted, download, and copy a link.
---
New page `/marketing` (menu › Work), module `web/src/modules/marketing`. Files are private; an approved one can get a public link
(`/api/marketing/<id>.<ext>`) so a posting tool can fetch it. Needs a community's migration (`instance/migrations/20270415900000`).
