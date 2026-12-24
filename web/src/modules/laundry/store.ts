import type { SupabaseClient } from '@supabase/supabase-js'
import { moduleOn } from '@/core/lib/modules'
import { enqueueWhatsApp, lastInboundAt } from '@/modules/whatsapp/api'
import { windowFrom } from '@/modules/whatsapp/rules'
import { automationAllowed } from '@/modules/whatsapp/test-mode'
import { resolvePlace } from './ops'
import { amountFor, DEFAULT_SETTINGS, phoneDigits, roomKey, roomLabel, words, type LaundryRequest, type LaundrySettings } from './parse'

export type { LaundryRequest }

/**
 * Laundry requests and their ledger, read and written on the server with the service client after the route has
 * checked who's asking (instance/migrations/20270127900000_protopia_laundry.sql; the tables aren't in the generated types).
 */

export const MIGRATION = 'instance/migrations/20270127900000_protopia_laundry.sql'

export const REQUEST_COLUMNS =
  'id, room, room_key, profile_id, contact_phone, contact_name, source, note, status, weight_kg, price_per_kg, amount, currency, ' +
  'requested_at, weighed_at, notified_at, notify_error, paid_at, paid_note, updated_at, stay_id, booking_item_id, bags, ' +
  'collected_at, returned_at, charge_id'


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

/** The rooms and beds people stay in, by name and by code, to recognise them in messages */
export async function knownRooms(db: SupabaseClient): Promise<string[]> {
  return (await loadPlaces(db)).flatMap(p => (p.code ? [p.name, p.code] : [p.name]))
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

/** The oldest request for this room still waiting to be weighed (to collect, or at the laundry) */
export async function openRequestFor(db: SupabaseClient, room: string): Promise<LaundryRequest | null> {
  const key = resolvePlace(await loadPlaces(db), room)?.key ?? roomKey(room)
  const { data, error } = await db.from('laundry_requests').select(REQUEST_COLUMNS)
    .eq('room_key', key).in('status', ['requested', 'out']).order('requested_at').limit(1).maybeSingle()
  if (error) throw new Error(storeError(error))
  return data ? row(data as unknown as Record<string, unknown>) : null
}

export interface NewRequest {
  room: string
  stayId?: string | null
  itemId?: string | null
  bags?: number | null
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
  // "R4", "room 4" and "Private Room 4" are one room: stored with the team's label and the name's key
  const place = resolvePlace(await loadPlaces(db), n.room)
  const room = (place?.label ?? roomLabel(n.room)).slice(0, 80)
  const { data, error } = await db.from('laundry_requests').insert({
    room,
    room_key: place?.key ?? (roomKey(room) || room.toLowerCase()),
    profile_id: n.profileId ?? null,
    contact_phone: phoneDigits(n.phone) || null,
    contact_name: n.name?.trim().slice(0, 120) || null,
    source: n.source,
    note: n.note?.trim().slice(0, 500) || null,
    request_message_id: n.messageId ?? null,
    currency: n.currency,
    stay_id: n.stayId ?? null,
    booking_item_id: n.itemId ?? place?.itemId ?? null,
    bags: n.bags && n.bags > 0 ? Math.min(20, Math.round(n.bags)) : null,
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
  }).eq('id', id).in('status', ['requested', 'out', 'owed']).select(REQUEST_COLUMNS).maybeSingle()
  if (error) throw new Error(storeError(error))
  if (!data) throw new Error('This request is already paid or cancelled.')
  return row(data as unknown as Record<string, unknown>)
}

export async function setStatus(db: SupabaseClient, id: string, status: 'paid' | 'owed' | 'requested' | 'out' | 'cancelled', by: string, note?: string):
  Promise<LaundryRequest> {
  const now = new Date().toISOString()
  const patch: Record<string, unknown> = { status, updated_at: now, updated_by: by }
  if (status === 'paid') { patch.paid_at = now; patch.paid_note = note?.trim().slice(0, 300) || null }
  else { patch.paid_at = null; patch.paid_note = null }
  if (status === 'out') { patch.collected_at = now; patch.collected_by = by }
  if (status === 'requested') { patch.collected_at = null; patch.collected_by = null }
  let q = db.from('laundry_requests').update(patch).eq('id', id)
  // Owed needs a weight; back to waiting only before it was weighed
  if (status === 'owed') q = q.not('weight_kg', 'is', null)
  if (status === 'requested' || status === 'out') q = q.is('weight_kg', null)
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

/* ─── Operations: stays, places, collecting, the stay bill, the log ─── */

export interface Place { id: string; name: string; code: string | null }

/** Beds and rooms, with their codes (D1-3, R4) where the beds migration added them */
export async function loadPlaces(db: SupabaseClient): Promise<Place[]> {
  const withCode = await db.from('booking_items').select('id, name, code').eq('category', 'accommodation').limit(500)
  if (!withCode.error) return (withCode.data ?? []).map(r => ({ id: r.id as string, name: String(r.name), code: (r.code as string | null) ?? null }))
  const { data } = await db.from('booking_items').select('id, name').eq('category', 'accommodation').limit(500)
  return (data ?? []).map(r => ({ id: r.id as string, name: String(r.name), code: null }))
}

export interface StayRowLite {
  id: string; stage: string; check_in: string | null; check_out: string | null; item_id: string | null
  people: { id: string; profile_id: string | null; name: string; is_booker: boolean; phone: string | null }[]
}

/** Stays around now (from 90 days ago to 30 days ahead) with their people and phone numbers, to say whose laundry it is */
export async function loadStaysAround(db: SupabaseClient, now = new Date()): Promise<StayRowLite[]> {
  const from = new Date(now.getTime() - 90 * 86_400_000).toISOString().slice(0, 10)
  const to = new Date(now.getTime() + 30 * 86_400_000).toISOString().slice(0, 10)
  const { data: stays, error } = await db.from('stays').select('id, stage, check_in, check_out, item_id')
    .not('stage', 'in', '(not_coming,lead,new,talking,call_booked,waiting_list)')
    .or(`check_out.is.null,check_out.gte.${from}`).or(`check_in.is.null,check_in.lte.${to}`).limit(400)
  if (error || !stays?.length) return []
  const ids = stays.map(s => s.id as string)
  const { data: people } = await db.from('stay_people').select('id, stay_id, profile_id, first_name, last_name, is_booker').in('stay_id', ids)
  const pids = (people ?? []).map(p => p.id as string)
  const { data: contacts } = pids.length ? await db.from('stay_contacts').select('person_id, phone').in('person_id', pids) : { data: [] }
  const phone = new Map((contacts ?? []).map(c => [c.person_id as string, (c.phone as string | null) ?? null]))
  return stays.map(s => ({
    id: s.id as string, stage: s.stage as string, check_in: s.check_in as string | null, check_out: s.check_out as string | null,
    item_id: s.item_id as string | null,
    people: (people ?? []).filter(p => p.stay_id === s.id).map(p => ({
      id: p.id as string, profile_id: (p.profile_id as string | null) ?? null, is_booker: !!p.is_booker, phone: phone.get(p.id as string) ?? null,
      name: [p.first_name, p.last_name].filter(Boolean).join(' ') || 'Guest',
    })).sort((a, b) => Number(b.is_booker) - Number(a.is_booker)),
  }))
}

/** Marks requests as collected (at the laundry); only those still waiting to be collected */
export async function collect(db: SupabaseClient, ids: string[], by: string): Promise<LaundryRequest[]> {
  const now = new Date().toISOString()
  const { data, error } = await db.from('laundry_requests')
    .update({ status: 'out', collected_at: now, collected_by: by, updated_at: now, updated_by: by })
    .in('id', ids).eq('status', 'requested').select(REQUEST_COLUMNS)
  if (error) throw new Error(storeError(error))
  return ((data ?? []) as unknown as Record<string, unknown>[]).map(row)
}

/** The bag is back in the room */
export async function markReturned(db: SupabaseClient, id: string, by: string, back = true): Promise<LaundryRequest> {
  const now = new Date().toISOString()
  const { data, error } = await db.from('laundry_requests').update({ returned_at: back ? now : null, updated_at: now, updated_by: by })
    .eq('id', id).select(REQUEST_COLUMNS).maybeSingle()
  if (error) throw new Error(storeError(error))
  if (!data) throw new Error('Not found')
  return row(data as unknown as Record<string, unknown>)
}

export async function linkStay(db: SupabaseClient, id: string, stayId: string | null, by: string): Promise<LaundryRequest> {
  const { data, error } = await db.from('laundry_requests').update({ stay_id: stayId, updated_at: new Date().toISOString(), updated_by: by })
    .eq('id', id).select(REQUEST_COLUMNS).maybeSingle()
  if (error) throw new Error(storeError(error))
  if (!data) throw new Error('Not found')
  return row(data as unknown as Record<string, unknown>)
}

/**
 * Moves an owed request onto the guest's stay bill: a stay_charges row (kind 'laundry'), which the stay counts in what's
 * still to pay. The request is then settled here ("On the stay bill"), so it's never asked for twice.
 */
export async function billToStay(db: SupabaseClient, r: LaundryRequest, stayId: string, by: string): Promise<LaundryRequest> {
  if (r.status !== 'owed' || r.amount === null) throw new Error('Only weighed laundry that is still owed can go on the stay bill.')
  const note = `Laundry, ${r.room}${r.weight_kg ? `, ${r.weight_kg} kg` : ''}${r.weighed_at ? `, ${r.weighed_at.slice(0, 10)}` : ''}`
  const { data: charge, error: cErr } = await db.from('stay_charges')
    .insert({ stay_id: stayId, kind: 'laundry', amount: r.amount, currency: r.currency, note, created_by: by }).select('id').single()
  if (cErr) throw new Error(cErr.message)
  const now = new Date().toISOString()
  const { data, error } = await db.from('laundry_requests')
    .update({ status: 'billed', stay_id: stayId, charge_id: charge.id, updated_at: now, updated_by: by })
    .eq('id', r.id).eq('status', 'owed').select(REQUEST_COLUMNS).maybeSingle()
  if (error || !data) {
    // Someone else settled it meanwhile: take the charge back
    await db.from('stay_charges').delete().eq('id', charge.id)
    throw new Error(error ? storeError(error) : 'It was settled meanwhile.')
  }
  return row(data as unknown as Record<string, unknown>)
}

/** Takes a request off the stay bill again (the charge is removed): it's owed here once more */
export async function unbill(db: SupabaseClient, r: LaundryRequest, by: string): Promise<LaundryRequest> {
  if (r.status !== 'billed') throw new Error('Not on the stay bill.')
  if (r.charge_id) await db.from('stay_charges').delete().eq('id', r.charge_id)
  const now = new Date().toISOString()
  const { data, error } = await db.from('laundry_requests').update({ status: 'owed', charge_id: null, updated_at: now, updated_by: by })
    .eq('id', r.id).select(REQUEST_COLUMNS).maybeSingle()
  if (error || !data) throw new Error(error ? storeError(error) : 'Not found')
  return row(data as unknown as Record<string, unknown>)
}

export interface LaundryEvent { id: string; request_id: string; kind: string; from_status: string | null; to_status: string | null; weight_kg: number | null; amount: number | null; note: string | null; by_user: string | null; at: string }

/** The newest events (stage changes, weights, bills), empty before the operations migration */
/** Laundry WhatsApp messages WhatsApp refused in the last `days` days (only the team reads these) */
export async function listFailedLaundry(db: SupabaseClient, days = 30): Promise<import('./ops').FailedMsg[]> {
  const { data, error } = await db.from('whatsapp_messages')
    .select('client_ref, contact_phone, created_at, failed_at, template_name, error')
    .eq('source', 'laundry').eq('status', 'failed')
    .gte('created_at', new Date(Date.now() - days * 86_400_000).toISOString())
    .order('created_at', { ascending: false }).limit(200)
  if (error) return []
  return (data ?? []) as import('./ops').FailedMsg[]
}

/** client_ref of the website's "new laundry" alert for each request and laundry-person number, to the request id */
export async function staffAlertRefs(rows: LaundryRequest[], staffPhones: string[], days = 30): Promise<Map<string, string>> {
  const since = new Date(Date.now() - days * 86_400_000).toISOString()
  const pairs = rows.filter(r => r.requested_at >= since).flatMap(r => staffPhones.map(p => [r.id, phoneDigits(p)] as const))
  const refs = await Promise.all(pairs.map(async ([id, p]) => [await refUuid(`laundry-new-${id}-${p}`), id] as const))
  return new Map(refs)
}

export async function listEvents(db: SupabaseClient, limit = 400): Promise<LaundryEvent[]> {
  const { data, error } = await db.from('laundry_events').select('id, request_id, kind, from_status, to_status, weight_kg, amount, note, by_user, at')
    .order('at', { ascending: false }).limit(limit)
  if (error) return []
  return ((data ?? []) as Record<string, unknown>[]).map(e => ({ ...e, weight_kg: num(e.weight_kg), amount: num(e.amount) }) as LaundryEvent)
}

/** First names of the people who did things, for the log */
export async function namesOf(db: SupabaseClient, ids: string[]): Promise<Record<string, string>> {
  const unique = [...new Set(ids.filter(Boolean))]
  if (!unique.length) return {}
  const { data } = await db.from('user_profiles').select('id, first_name, username').in('id', unique)
  return Object.fromEntries((data ?? []).map(p => [p.id as string, (p.first_name as string | null) || (p.username as string | null) || 'Someone']))
}
