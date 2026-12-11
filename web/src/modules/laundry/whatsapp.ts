import type { SupabaseClient } from '@supabase/supabase-js'
import { sendMessage } from '@/modules/whatsapp/api'
import { findRoom, fmtKg, fmtMoney, mentionsLaundry, parseWeighings, phoneDigits, words } from './parse'
import { createRequest, knownRooms, notifyReady, openRequestFor, readSettings, weigh } from './store'

/**
 * Laundry on WhatsApp. The automatic-reply runner (web/src/modules/whatsapp/runner.ts) hands each new inbound message
 * here first; when this answers true, the message was about laundry and the automatic-reply rules leave it alone.
 * Nothing happens until an admin turns on "Laundry on WhatsApp" in the Laundry tab's settings.
 *
 *   - From the laundry person's number: one bag per line, "Room 4 3.2kg". Each line weighs the oldest open request for
 *     that room (or logs one if there is none), tells the room "on its way, it costs X, pay with the link", and the
 *     laundry person gets one reply saying what was recorded.
 *   - From anyone else, a message about laundry with a room ("I've submitted laundry for room 4"): logged as a request
 *     and acknowledged. Without a room, the number asks which room; the answer ("room 4") is read for the next 2 hours.
 */

const INBOUND = ['inbound', 'incoming', 'in', 'received']
/** A Cloudflare Worker may make only 50 outside calls per request: a weighing takes about 6 */
const MAX_LINES = 6
const ASKED_WINDOW_MS = 2 * 60 * 60 * 1000

export async function handleLaundryMessage(db: SupabaseClient, messageId: string): Promise<boolean> {
  const settings = await readSettings(db).catch(() => null)
  if (!settings?.whatsapp_on) return false
  const { data: msg } = await db.from('whatsapp_messages').select('id, body, contact_phone, contact_name, message_type, created_at')
    .eq('id', messageId).maybeSingle()
  if (!msg || !msg.body || (msg.message_type && msg.message_type !== 'text')) return false
  const phone = phoneDigits(msg.contact_phone)
  const body = String(msg.body)
  const reply = (text: string, ref: string) => sendMessage(db, msg.contact_phone, { kind: 'text', text }, ref).catch(e => {
    console.log('[laundry] reply not sent:', e instanceof Error ? e.message : e)
  })

  // The laundry person's weights
  if (settings.staff_phones.includes(phone)) {
    const rooms = await knownRooms(db)
    const { weighings, unread } = parseWeighings(body, rooms)
    if (!weighings.length) {
      // A digit suggests they meant a weight; plain chat from the laundry person gets no answer
      if (/\d/.test(body)) await reply(words.staffHelp(), `laundry-staff-${messageId}`)
      return true
    }
    const lines: string[] = []
    for (const w of weighings.slice(0, MAX_LINES)) {
      try {
        const open = await openRequestFor(db, w.room)
          ?? await createRequest(db, { room: w.room, source: 'staff', messageId, currency: settings.currency })
        const weighed = await weigh(db, open.id, w.weightKg, settings, { messageId })
        const told = await notifyReady(db, weighed, settings, `laundry-ready-${weighed.id}-${messageId}`)
        lines.push(`${told.room}: ${fmtKg(w.weightKg)} = ${fmtMoney(weighed.amount ?? 0, settings.currency)}. ` +
          (told.notified_at ? 'Room told' : `Room not told (${told.notify_error ?? 'no number'})`) +
          (open.source === 'staff' ? ' · there was no open request, so I logged one' : ''))
      } catch (e) {
        lines.push(`${w.room}: not recorded (${e instanceof Error ? e.message : String(e)})`)
      }
    }
    const skipped = [...weighings.slice(MAX_LINES).map(w => w.line), ...unread]
    if (skipped.length) lines.push(`Not read, please send again: ${skipped.join(' / ')}`)
    await reply(lines.join('\n'), `laundry-staff-${messageId}`)
    return true
  }

  // A guest: "I have laundry for room 4", or the room after we asked for it
  const aboutLaundry = mentionsLaundry(body)
  if (!aboutLaundry && !(await askedForRoom(db, msg.contact_phone, msg.created_at))) return false
  const room = findRoom(body, await knownRooms(db))
  if (!room) {
    if (aboutLaundry) await reply(words.askRoom(), `laundry-ask-${messageId}`)
    // An answer to our question that still names no room: let the rules and the team see it
    return aboutLaundry
  }
  const open = await openRequestFor(db, room)
  if (open && phoneDigits(open.contact_phone) === phone) {
    await reply(words.alreadyOpen(open.room), `laundry-ack-${messageId}`)
    return true
  }
  const created = await createRequest(db, {
    room, phone, name: msg.contact_name, source: 'whatsapp', messageId, currency: settings.currency,
  })
  await reply(words.received(created.room, settings), `laundry-ack-${messageId}`)
  return true
}

/** Whether the number asked this person which room, in the 2 hours before their message */
async function askedForRoom(db: SupabaseClient, contactPhone: string, before: string): Promise<boolean> {
  const since = new Date(Date.parse(before) - ASKED_WINDOW_MS).toISOString()
  const { count } = await db.from('whatsapp_messages').select('id', { count: 'exact', head: true })
    .eq('contact_phone', contactPhone).not('direction', 'in', `(${INBOUND.join(',')})`)
    .eq('body', words.askRoom()).gte('created_at', since).lt('created_at', before)
  return !!count
}
