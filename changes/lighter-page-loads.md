---
bump: patch
title: Pages ask the database for much less
public:
  - Pages load reliably again when many people are in the portal at once.
---
`LiveRefresh` no longer loads the whole menu ahead after every page load, only the page someone points at or touches, and
other people's changes refresh an open page at most every 15 seconds (was 3). The Inbox asks for new messages every 20
seconds (was 5); live updates still show them at once.
