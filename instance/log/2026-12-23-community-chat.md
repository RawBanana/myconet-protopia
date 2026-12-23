# 2026-12-23 — Community chat at /chat (built, not deployed)
- Roux: a live chat with topics, one for people about to arrive, notifications, and the portal reading it to find improvements.
- Migration `instance/migrations/20270221900000_protopia_chat.sql` (needs the live updates one, 20270218900000, only for its
  Realtime setup; its own channel is "chat"). First topics: General, Arriving soon, Around the house, Ideas, Team.
- No new secret: the keys that sign notifications are made on first use and kept in `private.chat_keys` (server only).
- The portal reads General and Ideas (it says so in the topic). An admin turns it on or off per topic; never Team.
- Second brain: ideas land in Admin › Reports as feature requests. Messages themselves are private talk and are not written there.
