import type { SupabaseClient } from '@supabase/supabase-js'
import type { Db } from '@/core/types/database'
import { createStay } from '@/modules/m20-stays/lib/create'
import { windowFrom } from '@/modules/whatsapp/rules'
import type { IgEvent } from './instagram-parse'

/**
 * Admin › Inbox, the Instagram side, on the server only. Meta calls POST /api/instagram/webhook for each DM to the
 * community's Instagram professional account (and each reply sent from the Instagram app). `saveEvents` keeps them in
 * public.instagram_messages, adds the person to public.instagram_contacts with their username and name (from Meta's
 * user profile API), and makes someone new a lead (a stay at stage 'lead'). `sendDm` answers from the Inbox through
 * the Instagram API, inside Meta's 24-hour window.
 * Secrets: INSTAGRAM_ACCESS_TOKEN (the account's long-lived Instagram user token), INSTAGRAM_APP_SECRET,
 * INSTAGRAM_VERIFY_TOKEN. Tables: instance/migrations/20270215900000_protopia_inbox_instagram.sql
 */

export const INSTAGRAM_MIGRATION = 'instance/migrations/20270215900000_protopia_inbox_instagram.sql'
const GRAPH = 'https://graph.instagram.com/v27.0'

/** Instagram is on for this community (config "inbox.instagram") */
export const instagramOn = () => process.env.INSTAGRAM_ON === '1'
export const canSendInstagram = () => instagramOn() && Boolean(process.env.INSTAGRAM_ACCESS_TOKEN)

export interface IgContact { ig_id: string; username: string | null; name: string | null; stay_id: string | null; first_seen_at: string; last_seen_at: string }
export interface IgMessage {
  id: string
  direction: 'inbound' | 'outbound'
  source: string
  contact_ig_id: string
  body: string | null
  attachments: { type: string; url: string | null }[]
  deleted: boolean
  status: 'received' | 'sending' | 'sent' | 'failed'
  error: string | null
  sent_at: string | null
  created_at: string
  updated_at: string
}

export class InstagramError extends Error {
  constructor(message: string, public status = 500) { super(message) }
}
function friendly(e: { code?: string; message: string }): InstagramError {
  if (e.code === 'PGRST205' || e.code === '42P01') return new InstagramError(`Instagram needs a database change that hasn't been applied yet (${INSTAGRAM_MIGRATION}).`, 503)
  return new InstagramError(e.message)
}

const MSG_COLUMNS = 'id, direction, source, contact_ig_id, body, attachments, deleted, status, error, sent_at, created_at, updated_at'

/** The newest DMs and everyone in them, or (with `since`) what changed after then. Service client, after the admin check */
export async function readInstagram(db: SupabaseClient, since?: string): Promise<{ messages: IgMessage[]; contacts: IgContact[] }> {
  let q = db.from('instagram_messages').select(MSG_COLUMNS)
  q = since ? q.gt('updated_at', since).order('updated_at', { ascending: false }).limit(500) : q.order('created_at', { ascending: false }).limit(300)
  const { data, error } = await q
  // Before the tables exist Instagram simply isn't connected yet: the page says so instead of an error
  if (error && (error.code === 'PGRST205' || error.code === '42P01')) return { messages: [], contacts: [] }
  if (error) throw friendly(error)
  const messages = (data ?? []) as unknown as IgMessage[]
  const ids = [...new Set(messages.map(m => m.contact_ig_id))]
  if (!ids.length) return { messages, contacts: [] }
  const c = await db.from('instagram_contacts').select('ig_id, username, name, stay_id, first_seen_at, last_seen_at').in('ig_id', ids)
  if (c.error) throw friendly(c.error)
  return { messages, contacts: (c.data ?? []) as IgContact[] }
}

/** Their username and name from Meta (best effort: a failure leaves them empty) */
async function profileOf(igId: string): Promise<{ username: string | null; name: string | null }> {
  const token = process.env.INSTAGRAM_ACCESS_TOKEN
  if (!token) return { username: null, name: null }
  try {
    const res = await fetch(`${GRAPH}/${igId}?fields=name,username`, { headers: { Authorization: `Bearer ${token}` }, cache: 'no-store' })
    if (!res.ok) return { username: null, name: null }
    const b = await res.json() as { name?: string; username?: string }
    return { username: b.username?.slice(0, 100) ?? null, name: b.name?.slice(0, 200) ?? null }
  } catch { return { username: null, name: null } }
}

/** Someone new on Instagram becomes a lead: a stay at stage 'lead', from Instagram, with their handle in its note */
async function makeLead(db: SupabaseClient, c: { ig_id: string; username: string | null; name: string | null }, firstText: string | null): Promise<string | null> {
  if (process.env.INSTAGRAM_AUTO_LEAD !== '1') return null
  const shown = (c.name || (c.username ? `@${c.username}` : '') || 'Instagram contact').trim()
  const [first, ...rest] = shown.split(/\s+/)
  try {
    const stay = await createStay(db as unknown as Db, {
      checkIn: null, checkOut: null, itemId: null, nothingFree: false, wish: firstText ? firstText.slice(0, 500) : null,
      people: [{ firstName: first.slice(0, 80), lastName: rest.join(' ').slice(0, 80), email: null, isChild: false, age: null }],
      phone: null, hoursPerWeek: null, skills: [], answers: {}, lead: true,
    }, { enteredVia: 'hand', createdBy: null, vouched: false, source: { channel: 'instagram', by: null, note: c.username ? `@${c.username}` : `Instagram ${c.ig_id}` } })
    return stay.id
  } catch (e) {
    console.error('instagram: could not make a lead', e)
    return null
  }
}

/** Saves one webhook delivery's messages. Returns how many were new */
export async function saveEvents(db: SupabaseClient, events: IgEvent[]): Promise<number> {
  let saved = 0
  for (const ev of events) {
    const { data: known, error: ce } = await db.from('instagram_contacts').select('ig_id, stay_id').eq('ig_id', ev.contact).maybeSingle()
    if (ce) throw friendly(ce)
    if (!known) {
      const p = await profileOf(ev.contact)
      const { error } = await db.from('instagram_contacts').insert({ ig_id: ev.contact, username: p.username, name: p.name })
      if (error && error.code !== '23505') throw friendly(error)
      if (!error && ev.direction === 'inbound') {
        const stayId = await makeLead(db, { ig_id: ev.contact, ...p }, ev.text)
        if (stayId) await db.from('instagram_contacts').update({ stay_id: stayId }).eq('ig_id', ev.contact)
      }
    } else if (ev.direction === 'inbound') {
      await db.from('instagram_contacts').update({ last_seen_at: new Date().toISOString() }).eq('ig_id', ev.contact)
    }
    if (ev.deleted) {
      await db.from('instagram_messages').update({ deleted: true }).eq('ig_message_id', ev.mid)
      continue
    }
    const { error } = await db.from('instagram_messages').insert({
      direction: ev.direction, source: ev.echo ? 'phone_app' : 'instagram', ig_message_id: ev.mid, contact_ig_id: ev.contact,
      body: ev.text, attachments: ev.attachments, status: ev.direction === 'inbound' ? 'received' : 'sent', sent_at: ev.at,
    })
    if (error) {
      // A repeat, or the echo of a reply the Inbox already saved
      if (error.code === '23505') continue
      throw friendly(error)
    }
    saved++
  }
  return saved
}

/** Sends a DM from the Inbox, inside the 24 hours after their last message; a retry with the same reference sends once */
export async function sendDm(db: SupabaseClient, by: string, input: { to: string; text: string; clientRef: string }): Promise<{ id: string | null; duplicate: boolean }> {
  if (!instagramOn()) throw new InstagramError('Instagram isn’t on for this community.', 404)
  const token = process.env.INSTAGRAM_ACCESS_TOKEN
  if (!token) throw new InstagramError('Replies need the INSTAGRAM_ACCESS_TOKEN secret first. Nothing was sent.', 503)
  const to = input.to.trim()
  if (!/^\d{3,40}$/.test(to)) throw new InstagramError('Not an Instagram contact.', 400)
  const text = input.text.trim()
  if (!text) throw new InstagramError('The message is empty.', 400)
  if (text.length > 1000) throw new InstagramError('Instagram messages are at most 1,000 characters.', 400)
  const { data: last, error: le } = await db.from('instagram_messages').select('sent_at, created_at')
    .eq('contact_ig_id', to).eq('direction', 'inbound').order('created_at', { ascending: false }).limit(1).maybeSingle()
  if (le) throw friendly(le)
  if (!windowFrom(last ? last.sent_at ?? last.created_at : null).open) throw new InstagramError('More than 24 hours since their last message: Instagram doesn’t allow a reply now.', 409)

  const { data: row, error } = await db.from('instagram_messages').insert({
    direction: 'outbound', source: 'portal', status: 'sending', contact_ig_id: to, body: text, client_ref: input.clientRef, sent_by: by,
  }).select('id').single()
  if (error) {
    if (error.code === '23505') return { id: null, duplicate: true }
    throw friendly(error)
  }
  let mid: string | null = null
  let failure: string | null = null
  try {
    const res = await fetch(`${GRAPH}/me/messages`, {
      method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ recipient: { id: to }, message: { text } }),
    })
    const b = await res.json().catch(() => ({})) as { message_id?: string; error?: { message?: string } }
    if (!res.ok) failure = b.error?.message ?? `Instagram answered ${res.status}`
    else mid = b.message_id ?? null
  } catch (e) {
    failure = e instanceof Error ? e.message : String(e)
  }
  await db.from('instagram_messages').update(failure
    ? { status: 'failed', error: failure.slice(0, 1000) }
    : { status: 'sent', sent_at: new Date().toISOString(), ig_message_id: mid }).eq('id', row.id)
  if (failure) throw new InstagramError(`Not sent: ${failure}`, 502)
  return { id: row.id, duplicate: false }
}
