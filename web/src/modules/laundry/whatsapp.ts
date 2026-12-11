import type { SupabaseClient } from '@supabase/supabase-js'
import { enqueueWhatsApp } from '@/modules/whatsapp/api'
import { answerTo, findRoom, fmtKg, fmtMoney, mentionsLaundry, parseWeighings, phoneDigits, roomKey, words } from './parse'
import { createRequest, knownRooms, notifyReady, openRequestFor, readSettings, refUuid, weigh } from './store'

/**
 * Laundry on WhatsApp. The automatic-reply runner (web/src/modules/whatsapp/runner.ts) hands each new inbound message
 * here first; when this answers true, the message was about laundry and the automatic-reply rules leave it alone.
 * Nothing happens until an admin turns on "Laundry on WhatsApp" in the Laundry tab's settings.
 *
 *   - From the laundry person's number: one bag per line, "Room 4 3.2kg". Each line weighs the oldest open request for
 *     that room (or logs one if there is none), tells the room "on its way, it costs X, pay with the link", and the
 *     laundry person gets one reply saying what was recorded. A line with only a room or only a weight, or a room
 *     that doesn't exist, gets a question ("What did Room 4 weigh?"), and their answer is read for the next 2 hours.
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
  // Replies are queued for the Lovable site to send; the runner already checked test mode for this number
  const reply = async (text: string, ref: string) => {
    try { await enqueueWhatsApp(db, { kind: 'text', text, to: msg.contact_phone }, 'laundry', await refUuid(ref)) }
    catch (e) { console.log('[laundry] reply not queued:', e instanceof Error ? e.message : e) }
  }

  // The laundry person's weights
  if (settings.staff_phones.includes(phone)) {
    const rooms = await knownRooms(db)
    let { weighings, unread } = parseWeighings(body, rooms)
    // An answer to the question we just asked them ("What did Room 4 weigh?" → "3.2")
    if (!weighings.length) {
      const question = await lastQuestionTo(db, msg.contact_phone, msg.created_at)
      const answered = question ? answerTo(question, body, rooms) : null
      if (answered) { weighings = [answered]; unread = [] }
    }
    if (!weighings.length && !unread.some(u => u.room || u.weightKg)) {
      // A digit suggests they meant a weight; plain chat from the laundry person gets no answer
      if (/\d/.test(body)) await reply(words.staffHelp(), `laundry-staff-${messageId}`)
      return true
    }
    const lines: string[] = []
    const questions: string[] = []
    for (const w of weighings.slice(0, MAX_LINES)) {
      try {
        let open = await openRequestFor(db, w.room)
        // A room we don't know and nobody asked for: ask rather than guess
        if (!open && rooms.length && !rooms.some(r => roomKey(r) === roomKey(w.room))) {
          questions.push(`${words.unknownRoom(w.room)} ${words.askRoomFor(w.weightKg)}`)
          continue
        }
        const logged = !open
        open ??= await createRequest(db, { room: w.room, source: 'staff', messageId, currency: settings.currency })
        const weighed = await weigh(db, open.id, w.weightKg, settings, { messageId })
        const told = await notifyReady(db, weighed, settings, `laundry-ready-${weighed.id}-${messageId}`)
        lines.push(`${told.room}: ${fmtKg(w.weightKg)} = ${fmtMoney(weighed.amount ?? 0, settings.currency)}. ` +
          (logged ? 'There was no open request for this room, so I logged it as owed. ' : '') +
          (told.notified_at ? 'The room has been told.' : `The room wasn’t told: ${told.notify_error ?? 'no WhatsApp number'}`))
      } catch (e) {
        lines.push(`${w.room}: not recorded (${e instanceof Error ? e.message : String(e)})`)
      }
    }
    for (const w of weighings.slice(MAX_LINES)) lines.push(`Not recorded, please send again: ${w.line}`)
    for (const u of unread) {
      if (u.room) questions.push(words.askWeight(u.room))
      else if (u.weightKg) questions.push(words.askRoomFor(u.weightKg))
      else lines.push(`I couldn’t read “${u.line}”. Send it like “Room 4 3.2kg”.`)
    }
    await reply([...lines, ...questions].join('\n'), `laundry-staff-${messageId}`)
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
    .in('contact_phone', samePhone(contactPhone)).not('direction', 'in', `(${INBOUND.join(',')})`)
    .eq('body', words.askRoom()).gte('created_at', since).lt('created_at', before)
  return !!count
}

/** The last message the number sent the laundry person in the 2 hours before theirs, if it asked them something */
async function lastQuestionTo(db: SupabaseClient, contactPhone: string, before: string): Promise<string | null> {
  const since = new Date(Date.parse(before) - ASKED_WINDOW_MS).toISOString()
  const { data } = await db.from('whatsapp_messages').select('body')
    .in('contact_phone', samePhone(contactPhone)).not('direction', 'in', `(${INBOUND.join(',')})`)
    .gte('created_at', since).lt('created_at', before).order('created_at', { ascending: false }).limit(1).maybeSingle()
  const body = (data?.body as string | null) ?? ''
  return /\?/.test(body) ? body : null
}

/** Inbound rows may store the number with a +, queued replies store digits only: look up both */
const samePhone = (p: string) => { const d = phoneDigits(p); return [d, `+${d}`] }
