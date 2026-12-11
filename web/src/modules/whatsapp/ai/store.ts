import type { SupabaseClient } from '@supabase/supabase-js'
import { DEFAULT_KNOWLEDGE, normaliseConversation, normaliseSettings, type AiSettings, type Conversation } from './engine'

/**
 * Admin › WhatsApp › AI assistant: its settings, one number's conversation and the log, read and written by the portal's
 * server with the service client after the route has checked the person is an admin. The Lovable site runs the
 * assistant itself. Tables: instance/migrations/20270128900000_protopia_whatsapp_ai.sql.
 */

export const AI_MIGRATION = 'instance/migrations/20270128900000_protopia_whatsapp_ai.sql'

export function aiStoreError(e: { code?: string; message: string }): string {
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
  return s.knowledge.trim() ? s : { ...s, knowledge: DEFAULT_KNOWLEDGE }
}

export async function saveAiSettings(db: SupabaseClient, s: AiSettings, by: string): Promise<void> {
  const clean = normaliseSettings(s as unknown as Record<string, unknown>)
  const { error } = await db.from('whatsapp_ai_settings').upsert({ id: true, ...clean, updated_at: new Date().toISOString(), updated_by: by })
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
    ? { contact_phone: key, status: 'ai', stage: existing?.stage === 'handed_off' || !existing ? 'exploring' : existing.stage, handoff_team: null, handoff_reason: null, replies_today: 0, injection_strikes: 0 }
    : { contact_phone: key, status: 'handed_off', stage: 'handed_off', handoff_team: 'admin', handoff_reason: 'Stopped by an admin' }
  const { error } = await db.from('whatsapp_ai_conversations').upsert({ ...row, updated_at: new Date().toISOString(), updated_by: by })
  if (error) throw new Error(aiStoreError(error))
}
