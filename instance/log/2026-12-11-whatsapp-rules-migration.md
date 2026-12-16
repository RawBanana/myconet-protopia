# 2026-12-11 — Migration applied: 20270125900000_protopia_whatsapp_rules (WhatsApp automatic replies), approved by Roux
- Applied to the live project (shekagkenahesvjdktqc) by Claude for Roux, ahead of PR #397 being merged, in one
  transaction, and recorded in `supabase_migrations.schema_migrations`. Adds `whatsapp_auto_rules`,
  `whatsapp_auto_queue` and `whatsapp_auto_rule_runs` (RLS on: admins manage rules and read the rest), the trigger
  `whatsapp_rules_enqueue` on `whatsapp_messages` (queues inbound non-reaction messages; it catches every error, so it
  can't make the webhook's insert fail) and the pg_cron job `protopia-whatsapp-rules` (every minute, calls the portal
  only while something waits). No rules exist; every new rule starts off.
- Still needed before any automatic reply is sent: the Vault secret `whatsapp_rules_key` (`myconet_url` is already
  there), the PR merged and deployed, and the Worker secret `WHATSAPP_RULES_KEY` (same value as the Vault secret). The
  portal holds no WhatsApp secret: replies are queued as rows in `whatsapp_messages` and the Lovable site sends them. Until the Vault secret is set,
  the trigger and the job call nothing, and messages just wait in the queue. Messages older than 6 hours when they're
  checked never get an automatic reply.
- To undo: `select cron.unschedule('protopia-whatsapp-rules'); drop trigger whatsapp_rules_enqueue on public.whatsapp_messages;`
  then drop the three tables and the functions `private.whatsapp_rules_{poke,enqueue,sweep}`.
