import type { SupabaseClient } from '@supabase/supabase-js'
import { inTestScope, pickRules, replyText, windowFrom, type AutoRule } from './rules'
import { readRules, storeError } from './store'
import { enqueueWhatsApp, lastInboundAt, WhatsAppError } from './api'
import { automationAllowed, readTestSettings } from './test-mode'
import { moduleOn } from '@/core/lib/modules'
import { handleLaundryMessage } from '@/modules/laundry/whatsapp'

export { automationAllowed }

/**
 * One pass of the automatic replies (POST /api/whatsapp/rules/run, called by the database when a message arrives and
 * every minute while something waits):
 *   1. Each new inbound message in whatsapp_auto_queue is checked against the rules that are on; each rule that
 *      replies gets a run, due after its delay. The message is marked checked either way.
 *      A message about laundry (module 'laundry', web/src/modules/laundry/whatsapp.ts) is handled there first and gets
 *      no automatic reply.
 *   2. Each run whose delay is over is queued in whatsapp_messages for the Lovable site to send (a free-form reply only
 *      while the 24-hour window is still open). The portal itself never talks to WhatsApp.
 * Test mode (test-mode.ts) comes first: while it's on, a message from a number that isn't a test number is skipped
 * before anything handles it, and a reply waiting to go out is checked again before it's sent.
 * Small batches: a Cloudflare Worker may make only 50 outside calls per request, and the next call picks up the rest.
 */

const CHECK_BATCH = 5
const SEND_BATCH = 5
/** A message older than this when it's checked gets no automatic reply (the portal was down, say) */
const TOO_OLD_MS = 6 * 60 * 60 * 1000

const INBOUND = ['inbound', 'incoming', 'in', 'received']

export interface RunResult { checked: number; laundry: number; queued: number; sent: number; skipped: number; failed: number; errors: string[] }

export async function runRules(db: SupabaseClient, now = Date.now()): Promise<RunResult> {
  const result: RunResult = { checked: 0, laundry: 0, queued: 0, sent: 0, skipped: 0, failed: 0, errors: [] }

  // 1. New messages
  const { data: queue, error: qErr } = await db.from('whatsapp_auto_queue').select('message_id, contact_phone')
    .is('checked_at', null).order('queued_at').limit(CHECK_BATCH)
  if (qErr) throw new Error(storeError(qErr))
  if (queue?.length) {
    const rules = (await readRules(db)).filter(r => r.enabled)
    // Settings missing or unreadable count as test mode on with no numbers
    const { settings: test, error: testErr } = await readTestSettings(db)
    for (const q of queue) {
      // Mark first, so two calls at once don't both reply
      const { data: claimed } = await db.from('whatsapp_auto_queue').update({ checked_at: new Date(now).toISOString() })
        .eq('message_id', q.message_id).is('checked_at', null).select('message_id')
      if (!claimed?.length) continue
      result.checked++
      // Test mode: before any handler or rule looks at the message
      if (testErr || !inTestScope(test, q.contact_phone)) {
        if (rules.length) {
          await db.from('whatsapp_auto_rule_runs').insert({
            rule_id: null, rule_name: 'Test mode', message_id: q.message_id, contact_phone: q.contact_phone,
            status: 'skipped', error: testErr ? 'skipped: test mode (settings not set up yet)' : 'skipped: test mode (not a test number)',
          })
          result.skipped++
        }
        continue
      }
      if (moduleOn('laundry')) {
        try {
          if (await handleLaundryMessage(db, q.message_id)) { result.laundry++; continue }
        } catch (e) { result.errors.push(`laundry: ${e instanceof Error ? e.message : String(e)}`) }
      }
      if (!rules.length) continue
      try { result.queued += await checkMessage(db, rules, q.message_id, q.contact_phone, now) } catch (e) { result.errors.push(String(e instanceof Error ? e.message : e)) }
    }
  }

  // 2. Replies that are due
  const { data: due, error: dErr } = await db.from('whatsapp_auto_rule_runs').select('id, rule_id, contact_phone')
    .eq('status', 'pending').lte('due_at', new Date(now).toISOString()).order('due_at').limit(SEND_BATCH)
  if (dErr) throw new Error(storeError(dErr))
  for (const run of due ?? []) {
    const { data: claimed } = await db.from('whatsapp_auto_rule_runs').update({ status: 'sending' })
      .eq('id', run.id).eq('status', 'pending').select('id')
    if (!claimed?.length) continue
    const outcome = await sendRun(db, run.id, run.rule_id, run.contact_phone, now)
    await db.from('whatsapp_auto_rule_runs').update({
      status: outcome.status, error: outcome.error ?? null, wa_message_id: outcome.waMessageId ?? null,
      sent_at: outcome.status === 'sent' ? new Date().toISOString() : null,
    }).eq('id', run.id)
    result[outcome.status]++
  }
  return result
}

async function checkMessage(db: SupabaseClient, rules: AutoRule[], messageId: string, phone: string, now: number): Promise<number> {
  const { data: msg } = await db.from('whatsapp_messages').select('id, body, provider_timestamp, created_at')
    .eq('id', messageId).maybeSingle()
  if (!msg) return 0
  const at = msg.provider_timestamp ?? msg.created_at
  if (now - Date.parse(at) > TOO_OLD_MS) return 0

  // First message ever from this number: no earlier inbound message
  const { count } = await db.from('whatsapp_messages').select('id', { count: 'exact', head: true })
    .eq('contact_phone', phone).in('direction', INBOUND).neq('message_type', 'reaction').lt('created_at', msg.created_at)
  const isFirst = !count

  // When each rule last replied (or is about to) to this number
  const { data: past } = await db.from('whatsapp_auto_rule_runs').select('rule_id, created_at')
    .eq('contact_phone', phone).in('status', ['pending', 'sending', 'sent']).order('created_at', { ascending: false }).limit(100)
  const last = new Map<string, number>()
  for (const p of past ?? []) if (p.rule_id && !last.has(p.rule_id)) last.set(p.rule_id, Date.parse(p.created_at))

  const { picks } = pickRules(rules, { body: msg.body, at, isFirst }, id => last.get(id) ?? null, now)
  if (!picks.length) return 0
  const { error } = await db.from('whatsapp_auto_rule_runs').insert(picks.map(p => ({
    rule_id: p.rule.id,
    rule_name: p.rule.name,
    message_id: messageId,
    contact_phone: phone,
    due_at: new Date(now + p.rule.delay_seconds * 1000).toISOString(),
    status: 'pending',
    reply: replyText(p.rule),
  })))
  if (error) throw new Error(storeError(error))
  return picks.length
}

async function sendRun(db: SupabaseClient, runId: string, ruleId: string | null, phone: string, now: number):
  Promise<{ status: 'sent' | 'skipped' | 'failed'; error?: string; waMessageId?: string }> {
  if (!ruleId) return { status: 'skipped', error: 'The rule was deleted.' }
  const { data } = await db.from('whatsapp_auto_rules').select('*').eq('id', ruleId).maybeSingle()
  const rule = data as AutoRule | null
  if (!rule) return { status: 'skipped', error: 'The rule was deleted.' }
  if (!rule.enabled) return { status: 'skipped', error: 'The rule was turned off before its delay was over.' }
  if (!(await automationAllowed(db, phone))) return { status: 'skipped', error: 'skipped: test mode (not a test number)' }
  if (rule.response_kind === 'text' && !windowFrom(await lastInboundAt(db, phone), now).open) {
    return { status: 'skipped', error: 'The 24-hour window closed before the delay was over.' }
  }
  try {
    await enqueueWhatsApp(db, rule.response_kind === 'text'
      ? { kind: 'text', text: rule.response_text, to: phone }
      : { kind: 'template', name: rule.template_name ?? '', language: rule.template_language ?? 'en', params: rule.template_params ?? [], to: phone },
      'automation',
      // The run's id is the message's reference: if this is repeated, only one message is queued
      runId)
    // 'sent' here means handed to the site; the message's own row shows whether WhatsApp delivered it
    return { status: 'sent' }
  } catch (e) {
    return { status: 'failed', error: e instanceof WhatsAppError || e instanceof Error ? e.message : String(e) }
  }
}
