import type { SupabaseClient } from '@supabase/supabase-js'
import { phoneDigits, windowFrom } from './rules'

/**
 * WhatsApp from the portal's side, on the server only. The portal never talks to WhatsApp and holds no WhatsApp secret:
 * it queues a message as a row in whatsapp_messages (direction 'outbound', status 'queued'), and the community's
 * Lovable site, which holds the WhatsApp Business connection, sends it and updates the row (sending → sent → delivered
 * → read, or failed with a reason). Approved templates come from the table whatsapp_templates, which the site keeps.
 */

export class WhatsAppError extends Error {
  constructor(message: string, public status = 502) { super(message) }
}

const missingTable = (e: { code?: string }) => e.code === 'PGRST205' || e.code === '42P01'

export interface Template {
  name: string
  language: string
  category: string
  body: string
  /** How many {{n}} values the body needs */
  params: number
}

/** The approved templates, as the Lovable site keeps them in whatsapp_templates */
export async function listTemplates(db: SupabaseClient): Promise<Template[]> {
  const { data, error } = await db.from('whatsapp_templates').select('*').eq('status', 'APPROVED')
  if (error) {
    if (missingTable(error)) throw new WhatsAppError('Template list not available yet.', 404)
    throw new WhatsAppError(`Could not read the templates: ${error.message}`, 500)
  }
  type Raw = { name: string; language?: string; category?: string; body?: string; components?: { type?: string; text?: string }[] | null }
  return ((data ?? []) as Raw[]).map(t => {
    const text = t.body ?? (Array.isArray(t.components) ? t.components.find(c => c.type?.toUpperCase() === 'BODY')?.text : '') ?? ''
    return { name: t.name, language: t.language ?? '', category: (t.category ?? '').toUpperCase(), body: text, params: new Set(text.match(/\{\{\s*\w+\s*\}\}/g) ?? []).size }
  }).sort((a, b) => a.name.localeCompare(b.name) || a.language.localeCompare(b.language))
}

export type Outgoing =
  | { kind: 'text'; text: string }
  | { kind: 'template'; name: string; language: string; params: string[] }

/** Who queued a message */
export type OutboxSource = 'portal' | 'automation' | 'laundry'

/** When the person last wrote to the business number, or null */
export async function lastInboundAt(db: SupabaseClient, phone: string): Promise<string | null> {
  const { data } = await db.from('whatsapp_messages').select('provider_timestamp, created_at')
    .eq('contact_phone', phone).in('direction', ['inbound', 'incoming', 'in', 'received']).neq('message_type', 'reaction')
    .order('created_at', { ascending: false }).limit(1).maybeSingle()
  return data ? (data.provider_timestamp ?? data.created_at) : null
}

/**
 * Queues one WhatsApp message for the Lovable site to send. A free-form text is refused outside the 24-hour window
 * (checked here, whatever the page thought). `clientRef` (a uuid) is unique: queuing the same reference twice adds one
 * row only, so a retry never sends twice.
 */
export async function enqueueWhatsApp(db: SupabaseClient, out: Outgoing & { to: string }, source: OutboxSource, clientRef: string):
  Promise<{ id: string | null; status: string; duplicate: boolean }> {
  const to = phoneDigits(out.to)
  if (!to) throw new WhatsAppError('No valid phone number.', 400)
  if (out.kind === 'text') {
    if (!out.text.trim()) throw new WhatsAppError('The message is empty.', 400)
    if (out.text.length > 4096) throw new WhatsAppError('WhatsApp messages are at most 4,096 characters.', 400)
    // Stored numbers may or may not carry a +; look both up
    const last = (await lastInboundAt(db, to)) ?? (await lastInboundAt(db, `+${to}`))
    if (!windowFrom(last).open) throw new WhatsAppError('More than 24 hours since their last message: only an approved template can be sent.', 409)
  }
  const row: Record<string, unknown> = {
    direction: 'outbound',
    status: 'queued',
    source,
    contact_phone: to,
    client_ref: clientRef,
    ...(out.kind === 'text'
      ? { message_type: 'text', body: out.text }
      : {
          message_type: 'template',
          template_name: out.name,
          template_language: out.language,
          template_components: out.params.length ? [{ type: 'body', parameters: out.params.map(text => ({ type: 'text', text })) }] : [],
        }),
  }
  const { data, error } = await db.from('whatsapp_messages').insert(row).select('id, status').single()
  if (error) {
    if (error.code === '23505') return { id: null, status: 'queued', duplicate: true }
    if (/invalid status/i.test(error.message)) throw new WhatsAppError('The website isn’t set up to send queued messages yet. Nothing was queued.', 503)
    throw new WhatsAppError(`Not queued: ${error.message}`, 500)
  }
  return { id: data.id, status: data.status, duplicate: false }
}

/** Reads a stored file from the private Storage bucket the Lovable site copies WhatsApp media into */
export const MEDIA_BUCKET = 'whatsapp-media'
