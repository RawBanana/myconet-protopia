/**
 * Laundry: reading rooms and weights out of WhatsApp messages, the price, and the words the number sends. Plain
 * functions (no database, no network), so the portal, the WhatsApp side and the tests decide the same way.
 * Tests: parse.test.ts.
 */

export type LaundryStatus = 'requested' | 'owed' | 'paid' | 'cancelled'

export const STATUS_LABEL: Record<LaundryStatus, string> = {
  requested: 'Waiting to be weighed',
  owed: 'Owed',
  paid: 'Paid',
  cancelled: 'Cancelled',
}

export interface LaundrySettings {
  price_per_kg: number
  currency: string
  staff_phones: string[]
  payment_link: string
  ready_template_name: string | null
  ready_template_language: string
  whatsapp_on: boolean
}

export const DEFAULT_SETTINGS: LaundrySettings = {
  price_per_kg: 5,
  currency: 'USD',
  staff_phones: [],
  payment_link: '',
  ready_template_name: null,
  ready_template_language: 'en',
  whatsapp_on: false,
}

/** Words that say nothing about which room: "Private Room 4", "room #4" and "habitación 4" all become "4" */
const FILLER = new Set(['private', 'room', 'rm', 'habitacion', 'cuarto', 'no', 'nr', 'num', 'number', 'the', 'my', 'for', 'de', 'la', 'el', 'in'])

const plain = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()

/** The room as it is matched: lower case, no accents or punctuation, no filler words ("Male dorm – bed 3" → "male dorm bed 3") */
export function roomKey(room: string): string {
  return plain(room).replace(/(\d)[.,](\d)/g, '$1.$2').replace(/[^a-z0-9.]+|\.(?!\d)|(?<!\d)\./g, ' ')
    .split(' ').filter(w => w && !FILLER.has(w)).join(' ')
}

/** "4" → "Room 4"; anything else as written, tidied */
export function roomLabel(room: string): string {
  const t = room.trim().replace(/\s+/g, ' ')
  return /^#?\d{1,3}$/.test(t) ? `Room ${t.replace('#', '')}` : t
}

/** Digits only, as whatsapp_messages.contact_phone is compared ("+506 8888-7777" → "50688887777") */
export const phoneDigits = (p: string | null | undefined) => (p ?? '').replace(/\D/g, '')

const LAUNDRY_WORDS = /\b(laundry|laundries|lavanderia|washing)\b/

/** A message about laundry ("I've submitted laundry for room 4", "lavandería cuarto 2") */
export const mentionsLaundry = (text: string | null | undefined) => LAUNDRY_WORDS.test(plain(text ?? ''))

const EXPLICIT_ROOM = /(?:\broom|\brm|\bhabitacion|\bcuarto|#)\s*(?:no\.?|number|#)?\s*(\d{1,3})\b/

/**
 * The room a message names, or null. In order: "room 4" / "#4" / "habitación 4"; a known room name ("Glass house 1",
 * "Male dorm bed 3", longest first); a lone number ("laundry 4"). Returns the known room's own name when one fits.
 */
export function findRoom(text: string, knownRooms: string[] = []): string | null {
  const p = plain(text)
  const known = knownRooms.map(name => ({ name, key: roomKey(name) })).filter(r => r.key)
  const byKey = (key: string) => known.find(r => r.key === key)?.name ?? null

  const explicit = p.match(EXPLICIT_ROOM)
  if (explicit) return byKey(explicit[1]) ?? `Room ${explicit[1]}`

  const textKey = ` ${roomKey(text)} `
  const named = known.filter(r => /[a-z]/.test(r.key)).sort((a, b) => b.key.length - a.key.length)
    .find(r => textKey.includes(` ${r.key} `))
  if (named) return named.name

  const numbers = p.match(/(?<![\d.,])\d{1,3}(?![\d.,])/g) ?? []
  if (numbers.length === 1) return byKey(numbers[0]) ?? `Room ${numbers[0]}`
  return null
}

const WEIGHT = /(\d{1,3}(?:[.,]\d{1,3})?)\s*(?:kgs?|kilos?|kilogram(?:me)?s?|kilogramos?|k)\b/

export interface Weighing { room: string; weightKg: number; line: string }

/**
 * What the laundry person sends: one bag per line, "Room 4 3.2kg", "4 - 3,2 kilos", "Glass house 1: 2.5". Each line
 * needs a room and a weight; with no unit, "room N" and one other number. Lines that don't read are left out.
 */
export function parseWeighings(text: string, knownRooms: string[] = []): { weighings: Weighing[]; unread: string[] } {
  const weighings: Weighing[] = []
  const unread: string[] = []
  for (const raw of text.split(/\n|;/)) {
    const line = raw.trim()
    if (!line) continue
    const p = plain(line)
    let weight: number | null = null
    let rest = p
    const w = p.match(WEIGHT)
    if (w) {
      weight = Number(w[1].replace(',', '.'))
      rest = p.replace(w[0], ' ')
    } else {
      const explicit = p.match(EXPLICIT_ROOM)
      if (explicit) {
        const others = p.replace(explicit[0], ' ').match(/\d{1,3}(?:[.,]\d{1,3})?/g) ?? []
        if (others.length === 1) { weight = Number(others[0].replace(',', '.')); rest = p.replace(others[0], ' ') }
      } else {
        // "Glass house 1: 2.5": a known name, then one more number
        const room = findRoom(p, knownRooms.filter(r => /[a-z]/i.test(roomKey(r))))
        if (room) {
          const others = ` ${roomKey(p)} `.replace(` ${roomKey(room)} `, ' ').match(/\d{1,3}(?:\.\d{1,3})?/g) ?? []
          if (others.length === 1) { weight = Number(others[0]); rest = room }
        }
      }
    }
    const room = weight ? findRoom(rest, knownRooms) : null
    if (!room || !weight || !(weight > 0) || weight > 100) { unread.push(line); continue }
    weighings.push({ room, weightKg: Math.round(weight * 100) / 100, line })
  }
  return { weighings, unread }
}

export const amountFor = (weightKg: number, pricePerKg: number) => Math.round(weightKg * pricePerKg * 100) / 100

export function fmtMoney(amount: number, currency = 'USD'): string {
  try {
    return new Intl.NumberFormat('en-US', { style: 'currency', currency, minimumFractionDigits: amount % 1 ? 2 : 0, maximumFractionDigits: 2 }).format(amount)
  } catch {
    return `${amount.toFixed(2)} ${currency}`
  }
}

export const fmtKg = (kg: number) => `${Number(kg.toFixed(2))} kg`

/** The words the WhatsApp number sends */
export const words = {
  received: (room: string, s: Pick<LaundrySettings, 'price_per_kg' | 'currency'>) =>
    `Got it! Laundry for ${room} is logged It's ${fmtMoney(s.price_per_kg, s.currency)} per kilo. We'll message you when it's washed and weighed.`,
  alreadyOpen: (room: string) =>
    `Laundry for ${room} is already logged We'll message you when it's washed and weighed.`,
  askRoom: () =>
    'Thanks! Which room is the laundry for? Please reply with your room number, for example “laundry room 4”.',
  ready: (room: string, weightKg: number, amount: number, s: Pick<LaundrySettings, 'price_per_kg' | 'currency' | 'payment_link'>) =>
    `Hi! Your laundry for ${room} is washed and on its way It weighed ${fmtKg(weightKg)}, so it's ` +
    `${fmtMoney(amount, s.currency)} (${fmtMoney(s.price_per_kg, s.currency)} per kilo). ` +
    (s.payment_link ? `Please pay with this link: ${s.payment_link}` : 'We’ll send you the payment link shortly.'),
  /** {{1}} room, {{2}} weight, {{3}} amount, {{4}} link, for the approved template */
  readyParams: (room: string, weightKg: number, amount: number, s: Pick<LaundrySettings, 'currency' | 'payment_link'>) =>
    [room, fmtKg(weightKg), fmtMoney(amount, s.currency), s.payment_link || 'to follow'],
  staffHelp: () =>
    'I couldn’t read a room and a weight. Send one bag per line, for example “Room 4 3.2kg”.',
}

export interface LaundryRequest {
  id: string
  room: string
  room_key: string
  profile_id: string | null
  contact_phone: string | null
  contact_name: string | null
  source: 'portal' | 'whatsapp' | 'staff' | 'admin'
  note: string | null
  status: LaundryStatus
  weight_kg: number | null
  price_per_kg: number | null
  amount: number | null
  currency: string
  requested_at: string
  weighed_at: string | null
  notified_at: string | null
  notify_error: string | null
  paid_at: string | null
  paid_note: string | null
  updated_at: string
}

/** Ledger totals: still to weigh, owed, paid */
export function totals(rows: LaundryRequest[]) {
  const t = { waiting: 0, owedCount: 0, owed: 0, paidCount: 0, paid: 0, kg: 0 }
  for (const r of rows) {
    if (r.status === 'requested') t.waiting++
    if (r.status === 'owed') { t.owedCount++; t.owed += r.amount ?? 0 }
    if (r.status === 'paid') { t.paidCount++; t.paid += r.amount ?? 0 }
    if (r.status !== 'cancelled') t.kg += r.weight_kg ?? 0
  }
  t.owed = Math.round(t.owed * 100) / 100
  t.paid = Math.round(t.paid * 100) / 100
  return t
}
