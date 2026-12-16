---
bump: minor
title: Admin › WhatsApp, incoming messages as they arrive
public: Admins of a community with a WhatsApp Business number see every message it receives in Admin › WhatsApp, a few seconds after it arrives.
---
Roux (Protopia, 11 Dec): "a new page which just shows all the WhatsApp messages as they come in". A new optional
module, `"whatsapp"` in `instance/config.jsonc` › modules (off by default): an Admin › WhatsApp menu item and the page
`/admin/whatsapp` (`web/src/app/admin/whatsapp/page.tsx`, `web/src/modules/whatsapp/`), admins only. It reads
`public.whatsapp_messages`, which the community's own WhatsApp webhook fills (Protopia: the main website); the table
isn't in core's migrations, so the module is only for a community that has it. The page reads on the server with the
service role after checking the person is an admin (the table isn't exposed to the Data API), and asks
`GET /api/admin/whatsapp?since=` for new or changed messages every 5 seconds while the tab is visible. Laid out like a
chat app: conversations (one per phone number, newest first, with a count of new messages) on the left, the chosen
conversation as bubbles on the right. Emoji reactions show on the message they react to; voice notes, photos, videos,
stickers and files play or show through `GET /api/admin/whatsapp/media/<id>`, which reads them from the private Storage bucket
`whatsapp-media` at `whatsapp_messages.media_storage_path` (the Lovable site copies each file there; until it has,
the page says "Voice note not saved yet").

A right-hand column: the conversation's 24-hour window (open with the time left, or closed), automatic replies, and
WhatsApp's rules for sending in plain words. Under the chat, a reply box: free text while the window is open, an
approved template (from `whatsapp_templates`, which the Lovable site keeps) otherwise. The portal never talks to
WhatsApp and holds no WhatsApp secret: `POST /api/admin/whatsapp/send` checks the window again and queues the message as
a row in `whatsapp_messages` (direction 'outbound', status 'queued', source 'portal', a uuid `client_ref` so a retry
never queues twice); the Lovable site sends it and updates the row, which the chat shows as Queued → Sending → Sent →
Delivered → Read, or Failed with the reason. Automatic replies queue the same way (source 'automation'), and other
modules use `enqueueWhatsApp(db, message, source, clientRef)` from `web/src/modules/whatsapp/api.ts`.
Automatic replies: rules (first message / any message / keywords / outside opening hours → a text or a template,
after a delay, at most once per N hours per number, in order), each off until an admin turns it on, with a Test that
sends nothing. Rules, test mode and laundry's WhatsApp handling run in the Lovable website's dispatcher ("Protopia
Community Hub"), not in the portal: the trigger on `whatsapp_messages` wakes the dispatcher, and the existing
once-a-minute pg_cron job (`private.whatsapp_rules_sweep`) now calls `public.whatsapp_dispatch_poke('rules')` for
delayed replies (applied live on 11 Dec 2026). The portal's own runner route (`POST /api/whatsapp/rules/run` with
`WHATSAPP_RULES_KEY`) is no longer called, and neither `WHATSAPP_RULES_KEY` nor the Vault secret `whatsapp_rules_key`
is needed. The portal still owns the admin page, the rules and test-mode tables
(`instance/migrations/20270125900000_protopia_whatsapp_rules.sql`) and the outbox inserts.
Test mode (on by default): while it's on, automations only answer the test numbers an admin lists (with labels; "Add
this conversation" adds the open chat's number); everyone else is skipped before any handler runs and shows as
"skipped: test mode" in the log. Turning it off asks first. The dispatcher applies it; the portal's `automationAllowed(db, phone)`
(`web/src/modules/whatsapp/test-mode.ts`) reads the same setting. Stored in `whatsapp_auto_settings`
(`instance/migrations/20270126900000_protopia_whatsapp_test_mode.sql`, applied 11 Dec 2026); without it, automations
send nothing.
