/**
 * Laundry operations: the numbers and lists the Laundry tab shows, as plain functions over the requests, the stays and
 * the events (no database, no network). Tests: ops.test.ts.
 *
 * Stages: requested (to collect) → out (at the laundry) → owed (back, weighed) → paid, or billed (on the stay bill).
 */
import { roomKey, type LaundryRequest, type LaundryStatus } from './parse.ts'

export const STAGES: LaundryStatus[] = ['requested', 'out', 'owed', 'paid']
export const OPEN: LaundryStatus[] = ['requested', 'out', 'owed']
export const SETTLED: LaundryStatus[] = ['paid', 'billed']

/**
 * The bed or room a name from a message or the form stands for ("R4", "room 4", "Private Room 4" are one room): its
 * label (the code the team uses, else the name), the key requests are matched on (roomKey of its name, as older requests
 * were stored) and its id. Null when no place has that key.
 */
export function resolvePlace(places: { id: string; name: string; code: string | null }[], room: string): { label: string; key: string; itemId: string } | null {
  const k = roomKey(room)
  if (!k) return null
  const p = places.find(x => placeKeys(x.name, x.code).includes(k))
  return p ? { label: p.code || p.name, key: roomKey(p.name) || k, itemId: p.id } : null
}

/** Someone staying, for the requests that name their bed or room */
export interface StayLite {
  id: string
  name: string
  /** The bed or room's code (D1-3, R4) or name */
  place: string | null
  /** The bed or room's keys (roomKey of its code and name) */
  keys: string[]
  check_in: string | null
  check_out: string | null
  stage: string
  phone: string | null
  profile_ids: string[]
}

/** A bed or room: the label the team uses (its code, else its name) and every key a message may use for it */
export interface PlaceLite { id: string; label: string; name: string; code: string | null; keys: string[] }

export function placeKeys(name: string, code?: string | null): string[] {
  const keys = new Set<string>()
  const k = roomKey(name)
  if (k) keys.add(k)
  if (code) {
    keys.add(roomKey(code))
    // R4 is "room 4": the private rooms' code is the room number
    const r = code.trim().match(/^r\s*(\d{1,3})$/i)
    if (r) keys.add(r[1])
  }
  return [...keys]
}

export interface EventLite { request_id: string; kind: string; at: string; by_name?: string | null; weight_kg?: number | null; note?: string | null }

const DAY = 86_400_000
const round2 = (n: number) => Math.round(n * 100) / 100
const day = (iso: string) => iso.slice(0, 10)

/** The stay a request belongs to: its own stay_id, else the person's stay, else whoever was in that bed or room that day */
export function stayFor(r: LaundryRequest, stays: StayLite[]): StayLite | null {
  if (r.stay_id) { const s = stays.find(x => x.id === r.stay_id); if (s) return s }
  const on = day(r.requested_at)
  const during = (s: StayLite) => (!s.check_in || s.check_in <= on) && (!s.check_out || s.check_out >= on)
  if (r.profile_id) { const s = stays.find(x => x.profile_ids.includes(r.profile_id!) && during(x)); if (s) return s }
  const inPlace = stays.filter(s => s.keys.includes(r.room_key) && during(s))
  if (inPlace.length === 1) return inPlace[0]
  // A shared room: the one with this phone number
  if (r.contact_phone) { const s = inPlace.find(x => x.phone && x.phone.replace(/\D/g, '') === r.contact_phone); if (s) return s }
  return null
}

/** Days from `iso` to `now`, whole and rounded down */
export const daysSince = (iso: string | null | undefined, now = Date.now()) => iso ? Math.max(0, Math.floor((now - Date.parse(iso)) / DAY)) : 0

/** How long it took from asking to coming back, in hours, or null */
export function turnaroundHours(r: LaundryRequest): number | null {
  if (!r.weighed_at) return null
  return Math.max(0, (Date.parse(r.weighed_at) - Date.parse(r.requested_at)) / 3_600_000)
}

export function median(xs: number[]): number | null {
  if (!xs.length) return null
  const s = [...xs].sort((a, b) => a - b)
  const m = Math.floor(s.length / 2)
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2
}

export interface Kpis {
  toCollect: number
  out: number
  /** Out for more than 2 days */
  outLate: number
  owedCount: number
  owed: number
  /** Owed for more than 7 days */
  owedOld: number
  paidWeek: number
  paidMonth: number
  billedMonth: number
  kgWeek: number
  bagsWeek: number
  /** Median hours from asking to coming back, last 30 days */
  turnaround: number | null
  /** Owed, by guests whose stay ends within 2 days */
  leavingOwed: number
  leavingIds: string[]
}

/** The numbers at the top. Paid and kilos count by when they happened, in the last 7 and 30 days */
export function kpis(rows: LaundryRequest[], stays: StayLite[], now = Date.now(), paidAt = (r: LaundryRequest) => r.paid_at): Kpis {
  const k: Kpis = { toCollect: 0, out: 0, outLate: 0, owedCount: 0, owed: 0, owedOld: 0, paidWeek: 0, paidMonth: 0, billedMonth: 0, kgWeek: 0, bagsWeek: 0, turnaround: null, leavingOwed: 0, leavingIds: [] }
  const week = now - 7 * DAY, month = now - 30 * DAY
  const turn: number[] = []
  for (const r of rows) {
    if (r.status === 'requested') k.toCollect++
    if (r.status === 'out') { k.out++; if (daysSince(r.collected_at ?? r.requested_at, now) > 2) k.outLate++ }
    if (r.status === 'owed') {
      k.owedCount++; k.owed += r.amount ?? 0
      if (daysSince(r.weighed_at ?? r.requested_at, now) > 7) k.owedOld += r.amount ?? 0
      const s = stayFor(r, stays)
      if (s?.check_out && Date.parse(s.check_out) - now <= 2 * DAY) { k.leavingOwed += r.amount ?? 0; k.leavingIds.push(r.id) }
    }
    const p = paidAt(r)
    if (r.status === 'paid' && p) {
      const t = Date.parse(p)
      if (t >= week) k.paidWeek += r.amount ?? 0
      if (t >= month) k.paidMonth += r.amount ?? 0
    }
    if (r.status === 'billed' && Date.parse(r.updated_at) >= month) k.billedMonth += r.amount ?? 0
    if (r.weighed_at && r.status !== 'cancelled' && Date.parse(r.weighed_at) >= week) { k.kgWeek += r.weight_kg ?? 0; k.bagsWeek += r.bags ?? 1 }
    const h = turnaroundHours(r)
    if (h !== null && r.status !== 'cancelled' && Date.parse(r.weighed_at!) >= month) turn.push(h)
  }
  k.owed = round2(k.owed); k.owedOld = round2(k.owedOld); k.paidWeek = round2(k.paidWeek); k.paidMonth = round2(k.paidMonth)
  k.billedMonth = round2(k.billedMonth); k.kgWeek = round2(k.kgWeek); k.leavingOwed = round2(k.leavingOwed)
  k.turnaround = median(turn)
  return k
}

export interface Balance {
  key: string
  name: string
  place: string | null
  stay: StayLite | null
  owed: number
  owedCount: number
  paid: number
  billed: number
  oldestOwedDays: number
  checkOut: string | null
  phone: string | null
  ids: string[]
}

/** What each guest (or room, when nobody's known) owes, has paid and has on the stay bill; most owed first */
export function balances(rows: LaundryRequest[], stays: StayLite[], now = Date.now()): Balance[] {
  const by = new Map<string, Balance>()
  for (const r of rows) {
    if (r.status === 'cancelled') continue
    const s = stayFor(r, stays)
    const key = s ? `stay:${s.id}` : r.profile_id ? `person:${r.profile_id}` : r.contact_phone ? `phone:${r.contact_phone}` : `room:${r.room_key}`
    const b = by.get(key) ?? {
      key, name: s?.name ?? r.contact_name ?? (r.contact_phone ? `+${r.contact_phone}` : r.room), place: s?.place ?? r.room, stay: s,
      owed: 0, owedCount: 0, paid: 0, billed: 0, oldestOwedDays: 0, checkOut: s?.check_out ?? null, phone: s?.phone ?? r.contact_phone, ids: [],
    }
    b.ids.push(r.id)
    if (r.status === 'owed') { b.owed += r.amount ?? 0; b.owedCount++; b.oldestOwedDays = Math.max(b.oldestOwedDays, daysSince(r.weighed_at ?? r.requested_at, now)) }
    if (r.status === 'paid') b.paid += r.amount ?? 0
    if (r.status === 'billed') b.billed += r.amount ?? 0
    by.set(key, b)
  }
  return [...by.values()].map(b => ({ ...b, owed: round2(b.owed), paid: round2(b.paid), billed: round2(b.billed) }))
    .sort((a, b) => b.owed - a.owed || b.oldestOwedDays - a.oldestOwedDays || a.name.localeCompare(b.name))
}

/** Owed money by how long it has been owed: 0–3 days, 4–7, 8–14, over 14 */
export function aging(rows: LaundryRequest[], now = Date.now()): { label: string; amount: number; count: number }[] {
  const buckets = [
    { label: '0–3 days', max: 3, amount: 0, count: 0 },
    { label: '4–7 days', max: 7, amount: 0, count: 0 },
    { label: '8–14 days', max: 14, amount: 0, count: 0 },
    { label: 'Over 14 days', max: Infinity, amount: 0, count: 0 },
  ]
  for (const r of rows) {
    if (r.status !== 'owed') continue
    const d = daysSince(r.weighed_at ?? r.requested_at, now)
    const b = buckets.find(x => d <= x.max)!
    b.amount += r.amount ?? 0; b.count++
  }
  return buckets.map(({ label, amount, count }) => ({ label, amount: round2(amount), count }))
}

/** Money and kilos per week (Monday first), newest last, for the last `weeks` weeks */
export function weekly(rows: LaundryRequest[], weeks = 8, now = Date.now()): { week: string; kg: number; charged: number; paid: number; bags: number }[] {
  const monday = (t: number) => { const d = new Date(t); const wd = (d.getUTCDay() + 6) % 7; d.setUTCHours(0, 0, 0, 0); return d.getTime() - wd * DAY }
  const start = monday(now) - (weeks - 1) * 7 * DAY
  const out = Array.from({ length: weeks }, (_, i) => ({ week: new Date(start + i * 7 * DAY).toISOString().slice(0, 10), kg: 0, charged: 0, paid: 0, bags: 0 }))
  const at = (iso: string | null | undefined) => { if (!iso) return null; const i = Math.floor((monday(Date.parse(iso)) - start) / (7 * DAY)); return i >= 0 && i < weeks ? out[i] : null }
  for (const r of rows) {
    if (r.status === 'cancelled') continue
    const w = at(r.weighed_at)
    if (w) { w.kg += r.weight_kg ?? 0; w.charged += r.amount ?? 0; w.bags += r.bags ?? 1 }
    const p = r.status === 'paid' ? at(r.paid_at) : null
    if (p) p.paid += r.amount ?? 0
  }
  return out.map(w => ({ ...w, kg: round2(w.kg), charged: round2(w.charged), paid: round2(w.paid) }))
}

/** What needs someone today, most urgent first: leaving and owing, out too long, owed long, waiting to be collected */
export interface Alert { tone: 'bad' | 'attention'; text: string; ids: string[] }

/** A laundry WhatsApp message that WhatsApp refused, as stored in whatsapp_messages (source 'laundry', status 'failed') */
export interface FailedMsg { client_ref: string | null; contact_phone: string; created_at: string; failed_at: string | null; template_name: string | null; error: unknown }
/** Who wasn't told about a bag, when and why */
export interface FailedTell { request_id: string; to: 'laundry person' | 'guest'; at: string; reason: string }

/** WhatsApp's refusal in plain words ("(#132001) … template name (x) does not exist in es" → the template isn't there) */
export function failReason(error: unknown, template: string | null): string {
  let e: unknown = error
  if (e && typeof e === 'object' && 'body' in e && typeof (e as { body: unknown }).body === 'string') {
    try { e = JSON.parse((e as { body: string }).body) } catch { /* keep it */ }
  }
  const inner = (e && typeof e === 'object' && 'error' in e ? (e as { error: unknown }).error : e) as { code?: number; message?: string; error_data?: { details?: string } } | null
  const code = inner?.code
  const details = inner?.error_data?.details ?? inner?.message ?? (typeof error === 'string' ? error : '')
  if (code === 132001) {
    const lang = /does not exist in (\S+)/.exec(details)?.[1]
    return `The WhatsApp template “${template ?? '?'}” isn't approved${lang ? ` in “${lang}”` : ''} at Meta`
  }
  if (code === 131047) return 'More than 24 hours since they last wrote, and no template could be used'
  if (code === 131026) return 'This number can’t get WhatsApp messages'
  return details ? String(details).slice(0, 160) : 'WhatsApp refused it'
}

/**
 * Matches refused messages to bags. An alert to the laundry person is found by its exact reference (staffRefs: the
 * client_ref the website gives "laundry-new-<request>-<phone>", to request id). Anything else refused to a guest's number
 * belongs to that number's latest bag asked before it.
 */
export function matchFailures(rows: LaundryRequest[], msgs: FailedMsg[], staffRefs: Map<string, string>): FailedTell[] {
  const out: FailedTell[] = []
  const digits = (p: string | null | undefined) => (p ?? '').replace(/\D/g, '')
  for (const m of msgs) {
    const at = m.failed_at ?? m.created_at
    const reason = failReason(m.error, m.template_name)
    const staffFor = m.client_ref ? staffRefs.get(m.client_ref) : undefined
    if (staffFor) { out.push({ request_id: staffFor, to: 'laundry person', at, reason }); continue }
    const phone = digits(m.contact_phone)
    const r = rows
      .filter(x => phone && digits(x.contact_phone) === phone && x.requested_at <= m.created_at)
      .sort((a, b) => b.requested_at.localeCompare(a.requested_at))[0]
    if (r) out.push({ request_id: r.id, to: 'guest', at, reason })
  }
  return out
}

export function alerts(rows: LaundryRequest[], stays: StayLite[], fmt: (n: number) => string, now = Date.now(), failures: FailedTell[] = []): Alert[] {
  const out: Alert[] = []
  const byId = new Map(rows.map(r => [r.id, r]))
  const staffMissed = [...new Set(failures.filter(f => f.to === 'laundry person' && ['requested', 'out'].includes(byId.get(f.request_id)?.status ?? '')).map(f => f.request_id))]
  if (staffMissed.length) {
    const why = failures.find(f => f.request_id === staffMissed[0] && f.to === 'laundry person')!.reason
    out.push({ tone: 'bad', text: `The laundry person wasn't told about ${staffMissed.length} bag${staffMissed.length === 1 ? '' : 's'} on WhatsApp (${staffMissed.map(id => byId.get(id)!.room).join(', ')}). ${why}.`, ids: staffMissed })
  }
  const guestMissed = [...new Set(failures.filter(f => f.to === 'guest' && byId.get(f.request_id)?.status === 'owed').map(f => f.request_id))]
  if (guestMissed.length) out.push({ tone: 'bad', text: `${guestMissed.length} guest${guestMissed.length === 1 ? '' : 's'} didn't get our WhatsApp about their laundry. ${failures.find(f => f.request_id === guestMissed[0] && f.to === 'guest')!.reason}.`, ids: guestMissed })
  for (const b of balances(rows, stays, now)) {
    if (b.owed > 0 && b.checkOut && Date.parse(b.checkOut) - now <= 2 * DAY) {
      out.push({ tone: 'bad', text: `${b.name} (${b.place ?? 'no room'}) leaves ${b.checkOut} and owes ${fmt(b.owed)}`, ids: b.ids })
    }
  }
  const late = rows.filter(r => r.status === 'out' && daysSince(r.collected_at ?? r.requested_at, now) > 2)
  if (late.length) out.push({ tone: 'attention', text: `${late.length} bag${late.length === 1 ? ' has' : 's have'} been at the laundry more than 2 days`, ids: late.map(r => r.id) })
  const old = rows.filter(r => r.status === 'owed' && daysSince(r.weighed_at ?? r.requested_at, now) > 7)
  if (old.length) out.push({ tone: 'attention', text: `${old.length} owed for more than a week (${fmt(round2(old.reduce((s, r) => s + (r.amount ?? 0), 0)))})`, ids: old.map(r => r.id) })
  const untold = rows.filter(r => r.status === 'owed' && !r.notified_at)
  if (untold.length) out.push({ tone: 'attention', text: `${untold.length} weighed but not told on WhatsApp`, ids: untold.map(r => r.id) })
  const waiting = rows.filter(r => r.status === 'requested' && daysSince(r.requested_at, now) >= 1)
  if (waiting.length) out.push({ tone: 'attention', text: `${waiting.length} waiting since yesterday or earlier to be collected`, ids: waiting.map(r => r.id) })
  return out
}

/** Free-text search over room, guest, phone, note */
export function matches(r: LaundryRequest, s: StayLite | null, q: string): boolean {
  if (!q.trim()) return true
  const hay = [r.room, r.contact_name, r.contact_phone, r.note, s?.name, s?.place].filter(Boolean).join(' ').toLowerCase()
  return q.toLowerCase().split(/\s+/).every(w => hay.includes(w))
}

const csvCell = (v: unknown) => {
  const t = v === null || v === undefined ? '' : String(v)
  return /[",\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t
}

/** The ledger as CSV, for the accounts */
export function toCsv(rows: LaundryRequest[], stays: StayLite[]): string {
  const head = ['Asked', 'Room', 'Guest', 'Phone', 'Source', 'Bags', 'Status', 'Collected', 'Weighed', 'Kg', 'Price per kg', 'Amount', 'Currency', 'Paid', 'Paid how', 'Note']
  const lines = rows.map(r => {
    const s = stayFor(r, stays)
    return [r.requested_at, s?.place ?? r.room, s?.name ?? r.contact_name, r.contact_phone, r.source, r.bags, r.status, r.collected_at, r.weighed_at,
      r.weight_kg, r.price_per_kg, r.amount, r.currency, r.paid_at, r.paid_note, r.note].map(csvCell).join(',')
  })
  return [head.join(','), ...lines].join('\n')
}
