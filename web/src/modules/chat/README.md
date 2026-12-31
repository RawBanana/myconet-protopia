# Chat (/chat)

A live chat for the community, in topics. On with `"chat"` in `modules` (instance/config.jsonc).

- **Who reads what** is decided in the database (`private.chat_access`): `community` (joined, or has a stay), `arriving`
  (confirmed stay coming or here, and the team), `here` (on site now, and the team), `team`. The tables have no grants: the
  page, the API and notifications all go through the `chat_*` functions, which check each time. A topic with messages never
  opens to a bigger group.
- **Groups** (`StartDialog.tsx`, `GroupDialog.tsx`): a topic with the audience `group`, in which only `chat_members` read and write.
  `group_kind` says who gets in: `private` (whoever someone in it adds), `open` (everyone in the community finds it and joins),
  `outside` (also people who aren't in the community, by the group's link) and `direct` (two people, one chat per pair). A group
  with messages never opens to more people. With `leads_write` only those who look after it write (a trigger on
  `chat_messages`). Several people may look after a group; they rename it, take people out, share its link or close it.
  Someone taken out can't come back by themselves, and the link changes. Admins see no group they aren't in, only a message
  someone reported from it. The portal never reads one. Every check goes through `private.chat_in`: use that, never
  `chat_access` alone, for a topic.
- **People from outside** (`InvitePage.tsx`, `/chat/invite/<code>`): the link's page says the group's name, never who is in it.
  They make an account without joining the community; the code travels in the sign-up (`chat_invite` in the user's metadata),
  so the confirmation email brings them back in any browser. `chat_home().access` is empty for them: they have the groups they
  were let into and nothing else, can't add people, start groups or ask the assistant. Everyone in such a group sees that
  people from outside can be there.
- **Blocking** (`chat_blocks`): someone you block can't write to you alone or add you to a group. What they write elsewhere reaches
  you without its words (`private.chat_row`), isn't counted and sends you nothing. They aren't told.
- **Live** (`live.ts`): the private Realtime channel `chat` carries a message's number and topic, never words. The chat isn't on
  the `portal` channel: that one reads the whole page again on each change.
- **Typing** has a channel per topic, `chat:<topic id>`, open to those who may read the topic (a policy on `realtime.messages`).
  It carries an id, on or off; nothing is saved.
- **GIFs** (`GifPicker.tsx`): the browser asks KLIPY itself and shows the answer in its order, as KLIPY's terms want ("Search
  KLIPY" in the field too). An admin adds the key in the GIF window (`chat_gif_key_save`); it's made to be seen by browsers.
  Without one, a link from GIPHY or KLIPY becomes the GIF. The database takes GIFs from those two only. The asked words and the
  reader's address reach KLIPY or GIPHY, as with any picture from elsewhere.
- **Photos and voice notes** (`media.ts` in the browser, `files.ts` and `/api/chat/send` on the server, `FileView.tsx`): the
  browser makes a photo at most 1600 pixels and the server leaves out every note in it, such as where it was taken. A voice
  note has five minutes at most, MP4 where the browser can record it, since every phone plays that. Files lie in the private
  bucket `chat`, which has no policies: only the server opens it. `/api/chat/file/<message>` asks the database each time
  (`chat_file_open`): who is in the conversation, and an admin when someone reported that message. `chat_messages.file` says
  what it is, `chat_files` where it lies. Removing a message shuts its file at once and the server deletes it
  (`sweepFiles`, also every hour), with those whose message never came. Nothing else is deleted: all files together may take
  300 MB (`private.chat_files_most`), admins hear on Today and in the chat from 80% on, and once it's full new ones are
  refused while writing goes on. The portal doesn't listen to voice notes.
- **Ask the assistant** (`AiRoom.tsx`, `/chat?ask`): one's own conversations with `/api/assistant`, kept in `chat_ai` and
  `chat_ai_messages`, opened only by their owner. Every source is read with the asker's rights. Questions and answers are also
  in Admin › Questions, as from the pop-up; the page says so.
- **Notifications** (`webpush.ts`, `push-client.ts`, `public/sw.js`): Web Push with the platform's crypto. The keys are made on
  first use (`private.chat_keys`). Each person chooses per topic: every message, mentions, nothing. At most 40 devices a message.
  In the iPhone and Android app the phone shows them itself: its address is kept in `chat_push` as `fcm:<token>` and `fcm.ts`
  sends through Google, which hands iPhones' on to Apple. It needs the secret `FIREBASE_SERVICE_ACCOUNT`; without it the app's
  phones get nothing and browsers go on as before. Signing out stops them on that device (`pausePush`).
- **The portal reads** (`server.ts › readChat`): topics with `portal_reads`, never the team's or a group, with numbers instead
  of names, once for two things. Ideas become feature requests in Admin › Reports. A question nobody answered, a problem or a
  request is marked in `chat_important` (the mark only, never the words) and shows in Admin › Inbox with who wrote it, until
  someone else answers it there or in the topic, or an admin says Done. Every hour (`web/worker.ts`), once a talk has been quiet
  for 20 minutes or has waited two hours; or Read now in the topic's settings. The topic says all this to everyone in it.
  There is one bookmark (`chat_read_done`): a new use goes in this same reading, never in a second reader of `chat_for_portal()`.
