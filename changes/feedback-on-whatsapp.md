---
bump: minor
title: Feedback goes to WhatsApp
public: '"Report a bug" in the menu under your name is now "Feedback on WhatsApp": it opens a chat with the community''s WhatsApp, where bugs, ideas and requests all come in. Older reports stay in Admin › Reports.'
---
Roux (Protopia, 23 Dec): "remove the outdated feedback button … I know we have the WhatsApp, so that should be the main
entry point, we should be processing everything that comes in." The menu item `Report a bug` (`AppTopBar.tsx`, with
the screen capture and `ReportDialog`) becomes `Feedback on WhatsApp`: it opens `wa.me/50684840605` in a new tab with
"Portal feedback (<page>): " filled in. An hourly run reads what arrives there and builds what makes sense.
`ReportDialog.tsx`, `/api/reports`, `bug_reports` and Admin › Reports stay, so the reports already sent can still be
read and marked done. No migration.
