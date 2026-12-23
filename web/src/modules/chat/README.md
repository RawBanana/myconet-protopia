# Chat (/chat)

A live chat for the community, in topics. On with `"chat"` in `modules` (instance/config.jsonc).

- **Who reads what** is decided in the database (`private.chat_access`): `community` (joined, or has a stay), `arriving`
  (confirmed stay coming or here, and the team), `here` (on site now, and the team), `team`. The tables have no grants: the
  page, the API and notifications all go through the `chat_*` functions, which check each time. A topic with messages never
  opens to a bigger group.
- **Live** (`live.ts`): the private Realtime channel `chat` carries a message's number and topic, never words. The chat isn't on
  the `portal` channel: that one reads the whole page again on each change.
- **Notifications** (`webpush.ts`, `push-client.ts`, `public/sw.js`): Web Push with the platform's crypto. The keys are made on
  first use (`private.chat_keys`). Each person chooses per topic: every message, mentions, nothing. At most 40 devices a message.
- **The portal reads** (`server.ts › readChat`): topics with `portal_reads`, words only, sent to the assistant's model; ideas
  become feature requests in Admin › Reports. Each morning with Stays' daily jobs, or Read now in the topic's settings.
  Other server code (the living brain) can call `chat_for_portal()`, but it shares one bookmark with `chat_read_done`.
