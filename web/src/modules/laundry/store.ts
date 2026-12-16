import type { SupabaseClient } from '@supabase/supabase-js'
import { moduleOn } from '@/core/lib/modules'
import { enqueueWhatsApp, lastInboundAt } from '@/modules/whatsapp/api'
import { windowFrom } from '@/modules/whatsapp/rules'
import { automationAllowed } from '@/modules/whatsapp/test-mode'
import { amountFor, DEFAULT_SETTINGS, phoneDigits, roomKey, roomLabel, words, type LaundryRequest, type LaundrySettings } from './parse'

export type { LaundryRequest }

/**
 * Laundry requests and their ledger, read and written on the server with the service client after the route has
 * checked who's asking (instance/migrations/20270127900000_protopia_laundry.sql; the tables aren't in the generated types).
 */

export const MIGRATION = 'instance/migrations/20270127900000_protopia_laundry.sql'

export const REQUEST_COLUMNS =
  'id, room, room_key, profile_id, contact_phone, contact_name, source, note, status, weight_kg, price_per_kg, amount, currency, ' +
  'requested_at, weighed_at, notified_at, notify_error, paid_at, paid_note, updated_at'


/** A database error in words; a missing table means the migration hasn't been applied */
export function storeError(e: { code?: string; message: string }): string {
  if (e.code === 'PGRST205' || e.code === '42P01') return `Laundry needs a database change that hasn't been applied yet (${MIGRATION}).`
  return e.message
}

const num = (v: unknown) => (v === null || v === undefined ? null : Number(v))
const row = (r: Record<string, unknown>): LaundryRequest =>
  ({ ...r, weight_kg: num(r.weight_kg), price_per_kg: num(r.price_per_kg), amount: num(r.amount) }) as LaundryRequest

export async function readSettings(db: SupabaseClient): Promise<LaundrySettings> {
  const { data, error } = await db.from('laundry_settings').select('*').eq('id', true).maybeSingle()
  if (error) throw new Error(storeError(error))
  if (!data) return DEFAULT_SETTINGS
  return {
    price_per_kg: Number(data.price_per_kg ?? DEFAULT_SETTINGS.price_per_kg),
    currency: data.currency || DEFAULT_SETTINGS.currency,
    staff_phones: (data.staff_phones ?? []).map(phoneDigits).filter(Boolean),
    payment_link: data.payment_link ?? '',
    ready_template_name: data.ready_template_name || null,
    ready_template_language: data.ready_template_language || 'en',
    whatsapp_on: !!data.whatsapp_on,
  }
}

export async function saveSettings(db: SupabaseClient, s: LaundrySettings, by: string): Promise<void> {
  const { error } = await db.from('laundry_settings').upsert({ id: true, ...s, updated_at: new Date().toISOString(), updated_by: by })
  if (error) throw new Error(storeError(error))
}

/** The rooms and beds people stay in, to recognise them in messages */
export async function knownRooms(db: SupabaseClient): Promise<string[]> {
  const { data } = await db.from('booking_items').select('name').eq('category', 'accommodation').limit(500)
  return (data ?? []).map(r => String(r.name))
}

export async function listRequests(db: SupabaseClient, opts: { profileId?: string; limit?: number } = {}): Promise<LaundryRequest[]> {
  let q = db.from('laundry_requests').select(REQUEST_COLUMNS).order('requested_at', { ascending: false }).limit(opts.limit ?? 500)
  if (opts.profileId) q = q.eq('profile_id', opts.profileId)
  const { data, error } = await q
  if (error) throw new Error(storeError(error))
  return ((data ?? []) as unknown as Record<string, unknown>[]).map(row)
}

export async function getRequest(db: SupabaseClient, id: string): Promise<LaundryRequest | null> {
  const { data, error } = await db.from('laundry_requests').select(REQUEST_COLUMNS).eq('id', id).maybeSingle()
  if (error) throw new Error(storeError(error))
  return data ? row(data as unknown as Record<string, unknown>) : null
}

/** The oldest request for this room still waiting to be weighed */
export async function openRequestFor(db: SupabaseClient, room: string): Promise<LaundryRequest | null> {
  const { data, error } = await db.from('laundry_requests').select(REQUEST_COLUMNS)
    .eq('room_key', roomKey(room)).eq('status', 'requested').order('requested_at').limit(1).maybeSingle()
  if (error) throw new Error(storeError(error))
  return data ? row(data as unknown as Record<string, unknown>) : null
}

export interface NewRequest {
  room: string
  profileId?: string | null
  phone?: string | null
  name?: string | null
  source: LaundryRequest['source']
  note?: string | null
  messageId?: string | null
  by?: string | null
  currency: string
}

export async function createRequest(db: SupabaseClient, n: NewRequest): Promise<LaundryRequest> {
  const room = roomLabel(n.room).slice(0, 80)
  const { data, error } = await db.from('laundry_requests').insert({
    room,
    room_key: roomKey(room) || room.toLowerCase(),
    profile_id: n.profileId ?? null,
    contact_phone: phoneDigits(n.phone) || null,
    contact_name: n.name?.trim().slice(0, 120) || null,
    source: n.source,
    note: n.note?.trim().slice(0, 500) || null,
    request_message_id: n.messageId ?? null,
    currency: n.currency,
    updated_by: n.by ?? null,
  }).select(REQUEST_COLUMNS).single()
  if (error) throw new Error(storeError(error))
  return row(data as unknown as Record<string, unknown>)
}

/** Gives a request its weight and price (it is then owed). Doesn't send anything: see notifyReady */
export async function weigh(db: SupabaseClient, id: string, weightKg: number, s: LaundrySettings, opts: { messageId?: string | null; by?: string | null } = {}):
  Promise<LaundryRequest> {
  if (!(weightKg > 0) || weightKg > 100) throw new Error('The weight should be between 0 and 100 kg.')
  const { data, error } = await db.from('laundry_requests').update({
    status: 'owed',
    weight_kg: weightKg,
    price_per_kg: s.price_per_kg,
    amount: amountFor(weightKg, s.price_per_kg),
    currency: s.currency,
    weighed_at: new Date().toISOString(),
    weighed_message_id: opts.messageId ?? null,
    notified_at: null,
    notify_error: null,
    updated_at: new Date().toISOString(),
    updated_by: opts.by ?? null,
  }).eq('id', id).in('status', ['requested', 'owed']).select(REQUEST_COLUMNS).maybeSingle()
  if (error) throw new Error(storeError(error))
  if (!data) throw new Error('This request is already paid or cancelled.')
  return row(data as unknown as Record<string, unknown>)
}

export async function setStatus(db: SupabaseClient, id: string, status: 'paid' | 'owed' | 'requested' | 'cancelled', by: string, note?: string):
  Promise<LaundryRequest> {
  const now = new Date().toISOString()
  const patch: Record<string, unknown> = { status, updated_at: now, updated_by: by }
  if (status === 'paid') { patch.paid_at = now; patch.paid_note = note?.trim().slice(0, 300) || null }
  else { patch.paid_at = null; patch.paid_note = null }
  let q = db.from('laundry_requests').update(patch).eq('id', id)
  // Owed needs a weight; back to waiting only before it was weighed
  if (status === 'owed') q = q.not('weight_kg', 'is', null)
  if (status === 'requested') q = q.is('weight_kg', null)
  const { data, error } = await q.select(REQUEST_COLUMNS).maybeSingle()
  if (error) throw new Error(storeError(error))
  if (!data) throw new Error(status === 'owed' ? 'Add the weight first.' : 'Not changed.')
  return row(data as unknown as Record<string, unknown>)
}

/**
 * "Your laundry's on its way, it costs X, please pay with the link" to the request's WhatsApp number, queued in
 * whatsapp_messages for the Lovable site to send (the portal never talks to WhatsApp itself). A free-form
 * text while the 24-hour window is open, else the approved template from the settings. Records when it went or why
 * it didn't. `ref` makes a retry safe: the same reference is queued once.
 */
export async function notifyReady(db: SupabaseClient, r: LaundryRequest, s: LaundrySettings, ref: string): Promise<LaundryRequest> {
  let notified_at: string | null = null
  let notify_error: string | null = null
  const phone = phoneDigits(r.contact_phone)
  if (!moduleOn('whatsapp')) notify_error = 'WhatsApp isn’t on for this portal.'
  else if (!phone) notify_error = 'No WhatsApp number on this request.'
  else if (r.weight_kg === null || r.amount === null) notify_error = 'Not weighed yet.'
  // WhatsApp test mode (Admin › WhatsApp): while it's on, only test numbers get messages
  else if (!(await automationAllowed(db, phone))) notify_error = 'WhatsApp test mode is on and this isn’t a test number.'
  else {
    try {
      // Stored numbers may or may not carry a +
      const open = windowFrom((await lastInboundAt(db, phone)) ?? (await lastInboundAt(db, `+${phone}`))).open
      if (open) {
        await enqueueWhatsApp(db, { kind: 'text', text: words.ready(r.room, r.weight_kg, r.amount, s), to: phone }, 'laundry', await refUuid(ref))
      } else if (s.ready_template_name) {
        await enqueueWhatsApp(db, {
          kind: 'template', name: s.ready_template_name, language: s.ready_template_language,
          params: words.readyParams(r.room, r.weight_kg, r.amount, s), to: phone,
        }, 'laundry', await refUuid(ref))
      } else {
        throw new Error('More than 24 hours since they last wrote, and no approved template is set in Laundry settings.')
      }
      notified_at = new Date().toISOString()
    } catch (e) {
      notify_error = e instanceof Error ? e.message : String(e)
    }
  }
  const { data } = await db.from('laundry_requests').update({ notified_at, notify_error }).eq('id', r.id).select(REQUEST_COLUMNS).maybeSingle()
  return data ? row(data as unknown as Record<string, unknown>) : { ...r, notified_at, notify_error }
}

/** A uuid that is always the same for the same key ("laundry-ready-<id>-<message>"), so a repeated call queues one message */
export async function refUuid(key: string): Promise<string> {
  const h = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(key))).slice(0, 16)
  h[6] = (h[6] & 0x0f) | 0x50
  h[8] = (h[8] & 0x3f) | 0x80
  const x = [...h].map(b => b.toString(16).padStart(2, '0')).join('')
  return `${x.slice(0, 8)}-${x.slice(8, 12)}-${x.slice(12, 16)}-${x.slice(16, 20)}-${x.slice(20)}`
}
