import type { SupabaseClient } from '@supabase/supabase-js'
import { ADMIN_STOP, DEFAULT_FACTS, normaliseConversation, normaliseSettings, teachFacts, type AiSettings, type Conversation } from './engine'
import { enqueueWhatsApp } from '../api'

/**
 * Admin › WhatsApp › AI assistant: its settings, one number's conversation and the log, read and written by the portal's
 * server with the service client after the route has checked the person is an admin. The Lovable site runs the
 * assistant itself. Tables: instance/migrations/20270128900000_protopia_whatsapp_ai.sql.
 */

export const AI_MIGRATION = 'instance/migrations/20270128900000_protopia_whatsapp_ai.sql'
export const AI_CONFIG_MIGRATION = 'instance/migrations/20270129900000_protopia_whatsapp_ai_config.sql'

export function aiStoreError(e: { code?: string; message: string }): string {
  if (e.code === 'PGRST204' || e.code === '42703') return `The AI settings need a database change that hasn't been applied yet (${AI_CONFIG_MIGRATION}).`
  if (e.code === 'PGRST205' || e.code === '42P01') return `The AI assistant needs a database change that hasn't been applied yet (${AI_MIGRATION}).`
  return e.message
}

export interface AiRun {
  id: string
  message_id: string | null
  contact_phone: string
  intent: string | null
  action: string
  stage_before: string | null
  stage_after: string | null
  reply: string | null
  handoff_team: string | null
  flags: string[]
  problems: string[]
  model: string | null
  input_tokens: number
  output_tokens: number
  error: string | null
  created_at: string
}

export interface Room { id: string; name: string }

/** The settings; empty knowledge shows the starting text from the website, for the admin to check and save */
export async function readAiSettings(db: SupabaseClient): Promise<AiSettings> {
  const { data, error } = await db.from('whatsapp_ai_settings').select('*').eq('id', true).maybeSingle()
  if (error) throw new Error(aiStoreError(error))
  const s = normaliseSettings(data)
  return s.facts.length ? s : normaliseSettings({ ...(data ?? {}), facts: DEFAULT_FACTS })
}

/** Saves the settings (the knowledge text is rebuilt from the facts) and keeps a copy in the history */
export async function saveAiSettings(db: SupabaseClient, s: AiSettings, by: string, note?: string): Promise<AiSettings> {
  const clean = normaliseSettings(s as unknown as Record<string, unknown>)
  const { error } = await db.from('whatsapp_ai_settings').upsert({ id: true, ...clean, updated_at: new Date().toISOString(), updated_by: by })
  if (error) throw new Error(aiStoreError(error))
  await db.from('whatsapp_ai_settings_history').insert({ settings: clean, note: note ?? null, changed_by: by })
  return clean
}

export interface SettingsChange { id: string; note: string | null; changed_by: string | null; who: string | null; created_at: string; settings: AiSettings }

/** The last saves, newest first, with who made them */
export async function readSettingsHistory(db: SupabaseClient, limit = 20): Promise<SettingsChange[]> {
  const { data, error } = await db.from('whatsapp_ai_settings_history').select('id, note, changed_by, created_at, settings').order('created_at', { ascending: false }).limit(limit)
  if (error) throw new Error(aiStoreError(error))
  const rows = (data ?? []) as Omit<SettingsChange, 'who'>[]
  const ids = [...new Set(rows.map(r => r.changed_by).filter(Boolean))] as string[]
  const names = new Map<string, string>()
  if (ids.length) {
    const { data: people } = await db.from('user_profiles').select('id, first_name, last_name, username').in('id', ids)
    for (const p of (people ?? []) as { id: string; first_name: string | null; last_name: string | null; username: string }[]) {
      names.set(p.id, [p.first_name, p.last_name].filter(Boolean).join(' ') || p.username)
    }
  }
  return rows.map(r => ({ ...r, who: r.changed_by ? names.get(r.changed_by) ?? null : null, settings: normaliseSettings(r.settings as unknown as Record<string, unknown>) }))
}

/* ---------- Questions people asked ---------- */

export interface AiQuestion {
  id: string
  contact_phone: string
  contact_name: string | null
  question: string
  answered: boolean
  status: 'open' | 'answered' | 'dismissed'
  team: string | null
  answer: string | null
  taught: boolean
  answered_at: string | null
  created_at: string
}

const Q_COLUMNS = 'id, contact_phone, contact_name, question, answered, status, team, answer, taught, answered_at, created_at'

export async function readQuestions(db: SupabaseClient, which: 'open' | 'all', limit = 100): Promise<{ questions: AiQuestion[]; open: number }> {
  let q = db.from('whatsapp_ai_questions').select(Q_COLUMNS).order('created_at', { ascending: false }).limit(limit)
  if (which === 'open') q = q.eq('status', 'open')
  const [list, count] = await Promise.all([q, db.from('whatsapp_ai_questions').select('id', { count: 'exact', head: true }).eq('status', 'open')])
  if (list.error) throw new Error(aiStoreError(list.error))
  return { questions: (list.data ?? []) as AiQuestion[], open: count.count ?? 0 }
}

/**
 * The team answers a question: optionally sends the answer to the guest on WhatsApp (queued; within the 24-hour
 * window only), optionally teaches it to the AI (added to the facts), and marks it answered.
 */
export async function answerQuestion(db: SupabaseClient, id: string, answer: string, opts: { send: boolean; teach: boolean; clientRef: string }, by: string): Promise<void> {
  const text = answer.trim()
  if (!text) throw new Error('Write the answer first.')
  if (text.length > 2000) throw new Error('Keep the answer under 2,000 characters.')
  const { data: q, error } = await db.from('whatsapp_ai_questions').select(Q_COLUMNS).eq('id', id).maybeSingle()
  if (error) throw new Error(aiStoreError(error))
  if (!q) throw new Error('That question is gone.')
  if (opts.send) await enqueueWhatsApp(db, { kind: 'text', text, to: (q as AiQuestion).contact_phone }, 'portal', opts.clientRef)
  if (opts.teach) {
    const s = await readAiSettings(db)
    await saveAiSettings(db, { ...s, facts: teachFacts(s.facts, (q as AiQuestion).question, text) }, by, `Taught: ${(q as AiQuestion).question.slice(0, 120)}`)
  }
  const { error: e2 } = await db.from('whatsapp_ai_questions')
    .update({ status: 'answered', answer: text, taught: opts.teach, answered_by: by, answered_at: new Date().toISOString() }).eq('id', id)
  if (e2) throw new Error(aiStoreError(e2))
}

export async function setQuestionStatus(db: SupabaseClient, id: string, status: 'open' | 'dismissed'): Promise<void> {
  const { error } = await db.from('whatsapp_ai_questions').update({ status }).eq('id', id)
  if (error) throw new Error(aiStoreError(error))
}

/** The places the booking link can open on (booking_items in the accommodation category) */
export async function readRooms(db: SupabaseClient): Promise<Room[]> {
  const { data } = await db.from('booking_items').select('id, name').eq('category', 'accommodation').order('name')
  return ((data ?? []) as Room[]).map(r => ({ id: String(r.id), name: r.name }))
}

const RUN_COLUMNS = 'id, message_id, contact_phone, intent, action, stage_before, stage_after, reply, handoff_team, flags, problems, model, input_tokens, output_tokens, error, created_at'

export async function readConversation(db: SupabaseClient, phone: string): Promise<{ conversation: Conversation | null; runs: AiRun[] }> {
  const digits = phone.replace(/\D/g, '')
  const phones = [digits, `+${digits}`]
  const [c, r] = await Promise.all([
    db.from('whatsapp_ai_conversations').select('*').in('contact_phone', phones).limit(1).maybeSingle(),
    db.from('whatsapp_ai_runs').select(RUN_COLUMNS).in('contact_phone', phones).order('created_at', { ascending: false }).limit(15),
  ])
  if (c.error) throw new Error(aiStoreError(c.error))
  if (r.error) throw new Error(aiStoreError(r.error))
  return { conversation: c.data ? normaliseConversation(c.data, digits) : null, runs: (r.data ?? []) as AiRun[] }
}

export async function readRecentRuns(db: SupabaseClient, limit = 25): Promise<AiRun[]> {
  const { data, error } = await db.from('whatsapp_ai_runs').select(RUN_COLUMNS).order('created_at', { ascending: false }).limit(limit)
  if (error) throw new Error(aiStoreError(error))
  return (data ?? []) as AiRun[]
}

/**
 * Hand back: the AI answers this number again, from where the funnel was (a handed-off stage goes back to exploring).
 * Stop: the team has it; the AI stays quiet for this number until handed back.
 */
export async function setConversationStatus(db: SupabaseClient, phone: string, to: 'ai' | 'handed_off', by: string): Promise<void> {
  const digits = phone.replace(/\D/g, '')
  const { data: existing } = await db.from('whatsapp_ai_conversations').select('contact_phone, stage').in('contact_phone', [digits, `+${digits}`]).limit(1).maybeSingle()
  const key = (existing?.contact_phone as string | undefined) ?? digits
  const row = to === 'ai'
    ? { contact_phone: key, status: 'ai', stage: existing?.stage === 'handed_off' || !existing ? 'exploring' : existing.stage, handoff_team: null, handoff_reason: null, replies_today: 0, injection_strikes: 0, waiting_since: null }
    : { contact_phone: key, status: 'handed_off', stage: 'handed_off', handoff_team: 'admin', handoff_reason: ADMIN_STOP }
  const { error } = await db.from('whatsapp_ai_conversations').upsert({ ...row, updated_at: new Date().toISOString(), updated_by: by })
  if (error) throw new Error(aiStoreError(error))
}
