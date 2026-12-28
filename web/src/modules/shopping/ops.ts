/** The shopping list, delivery days and costs, as numbers and words (modules/shopping). No React, no database */

export type Currency = 'CRC' | 'USD'
export type Category = 'food' | 'cleaning' | 'house' | 'building' | 'garden' | 'other'
export const CATEGORIES: { key: Category; label: string }[] = [
  { key: 'food', label: 'Food' }, { key: 'cleaning', label: 'Cleaning' }, { key: 'house', label: 'House' },
  { key: 'building', label: 'Building' }, { key: 'garden', label: 'Garden' }, { key: 'other', label: 'Other' },
]
export const catLabel = (c: string) => CATEGORIES.find(x => x.key === c)?.label ?? 'Mixed'
/** Monday first; 0 = Sunday, as the database counts */
export const WEEKDAYS = [[1, 'Mon'], [2, 'Tue'], [3, 'Wed'], [4, 'Thu'], [5, 'Fri'], [6, 'Sat'], [0, 'Sun']] as const

export interface Day { id: string; name: string; kind: 'delivery' | 'run'; weekdays: number[]; from_time: string; to_time: string; closes_hours: number; buyer_id: string | null; categories: Category[]; note: string | null; guess: boolean }
export interface Trip { id: string; day_id: string | null; name: string; kind: 'delivery' | 'run' | 'bulk'; on_date: string; from_time: string; to_time: string; closes_at: string; buyer_id: string | null; buyer: string | null; categories: Category[]; note: string | null; status: 'planned' | 'done' | 'skipped'; sent_at: string | null; guess: boolean }
export interface Needed { id: string; name: string; qty: string | null; category: Category; note: string | null; urgent: boolean; initiative_id: string | null; asked_by: string | null; asked_name: string | null; via: string; trip_id: string | null; pinned: boolean; missed: number; created_at: string }
export interface Bought { id: string; name: string; qty: string | null; category: Category; note: string | null; initiative_id: string | null; asked_name: string | null; trip_id: string | null; bought_on: string; bought_name: string | null; cost: number | null; currency: Currency | null; receipt_id: string | null; used_up_on: string | null }
export interface Receipt { id: string; trip_id: string | null; on_date: string; amount: number; currency: Currency; note: string | null }
export interface Buyer { id: string; name: string; phone: string | null; language: 'en' | 'es'; user_id: string | null }
export interface Settings { currency: Currency; crc_per_usd: number | null; send_lists: boolean }
/** public.supply_board(). The parts with `?` are for the team */
export interface Board {
  role: 'team' | 'member'; today: string; me: string
  days: Day[]; trips: Trip[]; needed: Needed[]; known: string[]; projects: { id: string; name: string }[]
  admin?: boolean; heads?: { day: string; people: number }[]; settings?: Settings; buyers?: Buyer[]; bought?: Bought[]; receipts?: Receipt[]
}

// ── Money ────────────────────────────────────────────────────────────────────
export type Money = Record<Currency, number>
export const none = (): Money => ({ CRC: 0, USD: 0 })
export const plus = (a: Money, b: Money): Money => ({ CRC: a.CRC + b.CRC, USD: a.USD + b.USD })
export const money = (n: number, c: Currency): Money => ({ ...none(), [c]: n })
const grouped = (n: number, digits: number) => n.toFixed(digits).replace(/\B(?=(\d{3})+(?!\d))/g, ',')
export const fmt = (n: number, c: Currency) => (c === 'USD' ? `$${grouped(n, 2)}` : `₡${grouped(Math.round(n), 0)}`)
/** In one currency when there is an exchange rate, else both, each on its own */
export function fmtMoney(m: Money, s: Settings): string {
  const one = toOne(m, s)
  if (one !== null) return fmt(one, s.currency)
  return [m.CRC ? fmt(m.CRC, 'CRC') : '', m.USD ? fmt(m.USD, 'USD') : ''].filter(Boolean).join(' + ')
}
export function toOne(m: Money, s: Settings): number | null {
  const other: Currency = s.currency === 'CRC' ? 'USD' : 'CRC'
  if (!m[other]) return m[s.currency]
  if (!s.crc_per_usd) return null
  return s.currency === 'CRC' ? m.CRC + m.USD * s.crc_per_usd : m.USD + m.CRC / s.crc_per_usd
}
/** For the length of a bar: without a rate, dollars weigh as 500 colones. Never shown as a number */
export const weight = (m: Money, s: Settings) => m.CRC + m.USD * (s.crc_per_usd ?? 500)

/** "12.500", "12,500", "12 500" and "₡12500" are 12500; "4.50" and "4,5" are 4.5. Null when it isn't a price */
export function readAmount(text: string): number | null {
  let t = text.replace(/[₡$\s]/g, '')
  if (!/^\d[\d.,]*$/.test(t)) return null
  const last = Math.max(t.lastIndexOf('.'), t.lastIndexOf(','))
  const decimals = last >= 0 && t.length - last - 1 !== 3 ? t.length - last - 1 : 0
  if (decimals > 2) return null
  t = decimals ? `${t.slice(0, last).replace(/[.,]/g, '')}.${t.slice(last + 1)}` : t.replace(/[.,]/g, '')
  const n = Number(t)
  return Number.isFinite(n) && n > 0 && n < 1e8 ? n : null
}

// ── What was spent ───────────────────────────────────────────────────────────
export interface Spend { on: string; category: Category | 'mixed'; project: string | null; trip: string | null; amount: Money }
/**
 * Every amount once: a thing's own price, and what is left of each receipt after the things on it that have their own.
 * A receipt's rest goes to the kind and project all its things share, else "mixed".
 */
export function spending(bought: Bought[], receipts: Receipt[]): Spend[] {
  const on = new Map<string, Bought[]>()
  for (const b of bought) if (b.receipt_id) on.set(b.receipt_id, [...(on.get(b.receipt_id) ?? []), b])
  const known = new Set(receipts.map(r => r.id))
  const out: Spend[] = []
  for (const b of bought) if (b.cost && b.currency && !(b.receipt_id && known.has(b.receipt_id))) out.push({ on: b.bought_on, category: b.category, project: b.initiative_id, trip: b.trip_id, amount: money(b.cost, b.currency) })
  for (const r of receipts) {
    let rest = r.amount
    const open: Bought[] = []
    for (const b of on.get(r.id) ?? []) {
      // In another currency it can't be taken off the total
      if (b.cost && b.currency === r.currency) { const part = Math.min(b.cost, rest); rest -= part; if (part) out.push({ on: r.on_date, category: b.category, project: b.initiative_id, trip: r.trip_id, amount: money(part, r.currency) }) } else open.push(b)
    }
    if (rest <= 0) continue
    const share = <T,>(xs: T[]) => (xs.length && xs.every(x => x === xs[0]) ? xs[0] : null)
    out.push({ on: r.on_date, category: share(open.map(b => b.category)) ?? 'mixed', project: share(open.map(b => b.initiative_id)), trip: r.trip_id, amount: money(rest, r.currency) })
  }
  return out
}
export const total = (xs: Spend[]) => xs.reduce((m, x) => plus(m, x.amount), none())
export function by<K extends string>(xs: Spend[], key: (x: Spend) => K | null): { key: K; amount: Money }[] {
  const m = new Map<K, Money>()
  for (const x of xs) { const k = key(x); if (k !== null) m.set(k, plus(m.get(k) ?? none(), x.amount)) }
  return [...m].map(([k, amount]) => ({ key: k, amount }))
}

export const addDays = (day: string, n: number) => new Date(Date.parse(`${day}T12:00:00Z`) + n * 864e5).toISOString().slice(0, 10)
export const daysBetween = (a: string, b: string) => Math.round((Date.parse(`${b}T12:00:00Z`) - Date.parse(`${a}T12:00:00Z`)) / 864e5)
const monday = (day: string) => addDays(day, -((new Date(`${day}T12:00:00Z`).getUTCDay() + 6) % 7))
/** The last n weeks, oldest first, empty ones too */
export function weeks(xs: Spend[], today: string, n = 8): { week: string; amount: Money }[] {
  const first = monday(today)
  return Array.from({ length: n }, (_, i) => addDays(first, (i - n + 1) * 7)).map(week => ({ week, amount: total(xs.filter(x => monday(x.on) === week)) }))
}

/**
 * Food for one person for one day: food spend since the first purchase in the period, over the people fed on those days.
 * Null before a week of purchases (one big shop on the first day says nothing) or without head counts.
 */
export function foodPerDay(xs: Spend[], heads: { day: string; people: number }[], from: string, today: string): { amount: Money; days: number; people: number } | null {
  const counted = heads.filter(h => h.day <= today && h.people > 0)
  const food = xs.filter(x => x.category === 'food' && x.on >= from && x.on <= today && counted.length && x.on >= counted[0].day)
  if (!food.length) return null
  const start = food.reduce((a, x) => (x.on < a ? x.on : a), today)
  const eaten = counted.filter(h => h.day >= start)
  const people = eaten.reduce((n, h) => n + h.people, 0)
  if (daysBetween(start, today) < 7 || !people) return null
  const t = total(food)
  return { amount: { CRC: t.CRC / people, USD: t.USD / people }, days: eaten.length, people }
}
export const priced = (b: Bought) => b.cost !== null || !!b.receipt_id

// ── Use ──────────────────────────────────────────────────────────────────────
export interface Product { key: string; name: string; category: Category; qty: string | null; times: number; last: string; price: { amount: number; currency: Currency } | null; every: number | null; lasts: number | null; here: Bought[]; low: boolean }
const mean = (xs: number[]) => (xs.length ? Math.round(xs.reduce((a, b) => a + b, 0) / xs.length) : null)
export const keyOf = (name: string) => name.trim().toLowerCase().replace(/\s+/g, ' ')
/** Everything ever bought, once per thing: how often, how long it lasts, what it costs, and whether it's about to run out */
export function products(bought: Bought[], needed: Needed[], today: string): Product[] {
  const groups = new Map<string, Bought[]>()
  for (const b of bought) groups.set(keyOf(b.name), [...(groups.get(keyOf(b.name)) ?? []), b])
  const wanted = new Set(needed.map(n => keyOf(n.name)))
  return [...groups].map(([key, xs]) => {
    const sorted = [...xs].sort((a, b) => b.bought_on.localeCompare(a.bought_on))
    const days = [...new Set(sorted.map(b => b.bought_on))]
    const every = mean(days.slice(1).map((d, i) => daysBetween(d, days[i])))
    const lasts = mean(xs.filter(b => b.used_up_on).map(b => Math.max(1, daysBetween(b.bought_on, b.used_up_on!))))
    const p = sorted.find(b => b.cost !== null && b.currency)
    const here = sorted.filter(b => !b.used_up_on)
    const span = lasts ?? every
    return { key, name: sorted[0].name, category: sorted[0].category, qty: sorted[0].qty, times: days.length, last: days[0], price: p ? { amount: p.cost!, currency: p.currency! } : null, every, lasts, here,
      low: !wanted.has(key) && (here.length === 0 || (span !== null && daysBetween(days[0], today) >= span - 2)) }
  }).sort((a, b) => a.name.localeCompare(b.name))
}
/** Bought again within this long: likely needed again. A one-off (a drill) isn't */
export const regular = (p: Product) => p.times > 1 || p.lasts !== null

// ── Words ────────────────────────────────────────────────────────────────────
/** Needed things under the date they're on, dates in order; without a date last */
export function byTrip(needed: Needed[], trips: Trip[]): { trip: Trip | null; items: Needed[] }[] {
  const order = (a: Needed, b: Needed) => Number(b.urgent) - Number(a.urgent) || a.category.localeCompare(b.category) || a.created_at.localeCompare(b.created_at)
  const groups = trips.map(trip => ({ trip: trip as Trip | null, items: needed.filter(n => n.trip_id === trip.id).sort(order) })).filter(g => g.items.length)
  const placed = new Set(groups.flatMap(g => g.items.map(i => i.id)))
  const rest = needed.filter(n => !placed.has(n.id)).sort(order)
  return rest.length ? [...groups, { trip: null, items: rest }] : groups
}
export function whenWords(day: string, today: string): string {
  const n = daysBetween(today, day)
  return n === 0 ? 'today' : n === 1 ? 'tomorrow' : n === -1 ? 'yesterday' : ''
}
export function toCsv(b: Board): string {
  const cell = (v: unknown) => { const s = String(v ?? ''); const safe = /^[=+\-@\t]/.test(s) ? `'${s}` : s; return /[",\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe }
  const trip = new Map(b.trips.map(t => [t.id, t.name])), project = new Map(b.projects.map(p => [p.id, p.name]))
  const rows = (b.bought ?? []).map(x => [x.bought_on, 'thing', x.name, x.qty, catLabel(x.category), x.cost, x.cost !== null ? x.currency : '', x.receipt_id ? 'on a receipt' : '', x.bought_name, x.trip_id ? trip.get(x.trip_id) : '', x.initiative_id ? project.get(x.initiative_id) : '', x.used_up_on])
  const slips = (b.receipts ?? []).map(r => [r.on_date, 'receipt total', r.note, '', '', r.amount, r.currency, '', '', r.trip_id ? trip.get(r.trip_id) : '', '', ''])
  return [['Date', 'Kind', 'What', 'Quantity', 'Category', 'Price', 'Currency', 'Receipt', 'Bought by', 'Delivery or run', 'Project', 'Used up'], ...rows, ...slips].map(r => r.map(cell).join(',')).join('\n')
}
