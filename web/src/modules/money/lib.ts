/**
 * Money (instance/migrations/20270520900000_protopia_money.sql): what came in and went out each month, and what is already known for
 * the months ahead. The database sends the amounts once each; here they are put in months and added up, in dollars. No network.
 * Three things never mix: what came in or went out, what is agreed or planned, and what nobody knows (said, never filled in).
 */
export type Currency = string
export type Dir = 'in' | 'out'
export interface Line { kind: 'stay' | 'laundry' | 'shopping' | 'account' | 'entry'; id: string; dir: Dir; category: string; amount: number; currency: Currency; on_date: string; day_unsure: boolean; what: string; note: string | null; ref: string | null }
export interface Repeat { kind: 'entry' | 'account'; id: string; dir: Dir; category: string; what: string; amount: number; currency: Currency; on_date: string; until: string | null; every: 'month' | 'year'; note: string | null }
export type StayState = 'agreed' | 'elsewhere' | 'no_price' | 'unsure' | 'no_dates' | 'mixed'
export interface Stay { id: string; who: string; stage: string; check_in: string | null; currency: Currency; state: StayState; owed: number | null }
export interface Target { month: string; amount: number | null }
export interface Money {
  today: string; lines: Line[]; repeats: Repeat[]; stays: Stay[]; targets: Target[]; rate: number | null
  to_check: { claimed: number; unmatched: number }; shopping: { bought: number; unpriced: number }; accounts_unpriced: number
}

export const CATEGORIES: { key: string; label: string; dir: Dir | 'both'; auto?: boolean }[] = [
  { key: 'stays', label: 'Stays', dir: 'in' }, { key: 'events', label: 'Retreats and events', dir: 'both' }, { key: 'sales', label: 'Sales', dir: 'in' }, { key: 'grant', label: 'Funding and gifts', dir: 'in' },
  { key: 'laundry', label: 'Laundry', dir: 'in', auto: true },
  { key: 'wages', label: 'Pay for people', dir: 'out' }, { key: 'land', label: 'Rent and land', dir: 'out' }, { key: 'utilities', label: 'Power, water, internet', dir: 'out' }, { key: 'food', label: 'Food', dir: 'out' },
  { key: 'shopping', label: 'Shopping', dir: 'out', auto: true }, { key: 'building', label: 'Building and repairs', dir: 'out' }, { key: 'transport', label: 'Transport', dir: 'out' }, { key: 'marketing', label: 'Marketing', dir: 'out' },
  { key: 'software', label: 'Software and accounts', dir: 'out' }, { key: 'fees', label: 'Taxes, bank and legal', dir: 'out' }, { key: 'refund', label: 'Money given back', dir: 'out' }, { key: 'other', label: 'Something else', dir: 'both' },
]
export const catLabel = (k: string) => CATEGORIES.find(c => c.key === k)?.label ?? 'Something else'
/** What someone can pick; the others come from their own page by themselves */
export const pickable = (dir: Dir) => CATEGORIES.filter(c => !c.auto && (c.dir === dir || c.dir === 'both'))

// ── Months ───────────────────────────────────────────────────────────────────
export const monthOf = (d: string) => `${d.slice(0, 7)}-01`
export function addMonths(month: string, n: number): string {
  const [y, m] = month.split('-').map(Number), i = y * 12 + m - 1 + n
  return `${Math.floor(i / 12)}-${String((i % 12) + 1).padStart(2, '0')}-01`
}
/** The same day in another month, or its last day when it is shorter */
export function sameDay(day: string, month: string): string {
  const [y, m] = month.split('-').map(Number), last = new Date(Date.UTC(y, m, 0)).getUTCDate()
  return `${month.slice(0, 8)}${String(Math.min(Number(day.slice(8)), last)).padStart(2, '0')}`
}
export const AHEAD = 11

/** An amount in dollars, or null when there is no rate for it: then it is shown by itself, never mixed in */
export const toUsd = (n: number, c: Currency, rate: number | null) => (c === 'USD' ? n : c === 'CRC' && rate ? n / rate : null)

// ── Every amount, in its month ───────────────────────────────────────────────
export interface Item {
  key: string; kind: Line['kind'] | 'due'; id: string; dir: Dir; category: string; what: string; note: string | null; on: string; month: string
  amount: number; currency: Currency; usd: number | null
  /** done: came in or went out. ahead: agreed or planned */
  state: 'done' | 'ahead'
  /** Agreed, and its day has passed */
  late?: boolean; dayUnsure?: boolean; every?: 'month' | 'year'; stay?: string
}

export function items(m: Money): Item[] {
  const now = monthOf(m.today), end = addMonths(now, AHEAD), out: Item[] = []
  const state = (on: string): Item['state'] => (on > m.today ? 'ahead' : 'done')
  for (const l of m.lines) out.push({ key: `${l.kind}:${l.id}:${l.currency}`, kind: l.kind, id: l.id, dir: l.dir, category: l.category, what: l.what, note: l.note, on: l.on_date, month: monthOf(l.on_date), amount: l.amount, currency: l.currency, usd: toUsd(l.amount, l.currency, m.rate), state: state(l.on_date), dayUnsure: l.day_unsure, stay: l.ref ?? undefined })
  for (const r of m.repeats) {
    const step = r.every === 'year' ? 12 : 1
    for (let mo = monthOf(r.on_date); mo <= end; mo = addMonths(mo, step)) {
      const on = sameDay(r.on_date, mo)
      if (r.until && on > r.until) break
      if (mo < addMonths(now, -12)) continue
      out.push({ key: `${r.kind}:${r.id}:${mo}`, kind: r.kind, id: r.id, dir: r.dir, category: r.category, what: r.what, note: r.note, on, month: mo, amount: r.amount, currency: r.currency, usd: toUsd(r.amount, r.currency, m.rate), state: state(on), every: r.every })
    }
  }
  // The rest of a stay is paid before arriving; once that day has passed it is due now
  for (const s of m.stays) {
    if (s.state !== 'agreed' || !s.owed || s.stage === 'left' || !s.check_in) continue
    const late = s.check_in < m.today, on = late ? m.today : s.check_in
    out.push({ key: `due:${s.id}`, kind: 'due', id: s.id, dir: 'in', category: 'stays', what: s.who, note: null, on, month: monthOf(on), amount: s.owed, currency: s.currency, usd: toUsd(s.owed, s.currency, m.rate), state: 'ahead', late, stay: s.id })
  }
  return out.sort((a, b) => b.on.localeCompare(a.on) || b.amount - a.amount)
}

// ── Adding up ────────────────────────────────────────────────────────────────
export interface Side { done: number; ahead: number; n: number }
export interface Month { month: string; in: Side; out: Side; /** In less out, planned included; null while no cost is known for it */ left: number | null; target: number | null; apart: { dir: Dir; currency: Currency; amount: number }[]; /** Stays arriving then whose money isn't known */ unknown: number }

export const targetFor = (targets: Target[], month: string) => targets.filter(t => t.month <= month).sort((a, b) => b.month.localeCompare(a.month))[0]?.amount ?? null
const side = (xs: Item[]): Side => ({ done: xs.reduce((s, x) => s + (x.state === 'done' ? x.usd ?? 0 : 0), 0), ahead: xs.reduce((s, x) => s + (x.state === 'ahead' ? x.usd ?? 0 : 0), 0), n: xs.length })
export const sum = (s: Side) => s.done + s.ahead
/** Amounts in a currency there is no rate for, one line each way and currency */
export function apart(xs: Item[]): Month['apart'] {
  const m = new Map<string, Month['apart'][number]>()
  for (const x of xs) if (x.usd === null) { const k = x.dir + x.currency; m.set(k, { dir: x.dir, currency: x.currency, amount: (m.get(k)?.amount ?? 0) + x.amount }) }
  return [...m.values()]
}
export const isUnknown = (s: Stay) => s.state !== 'agreed'

export function months(m: Money, all: Item[], from: string, to: string): Month[] {
  const out: Month[] = []
  for (let mo = from; mo <= to; mo = addMonths(mo, 1)) {
    const xs = all.filter(x => x.month === mo), i = side(xs.filter(x => x.dir === 'in')), o = side(xs.filter(x => x.dir === 'out'))
    out.push({ month: mo, in: i, out: o, left: o.n ? sum(i) - sum(o) : null, target: targetFor(m.targets, mo), apart: apart(xs), unknown: m.stays.filter(s => isUnknown(s) && s.check_in && monthOf(s.check_in) === mo).length })
  }
  return out
}

export type View = 'around' | 'back' | 'ahead'
export const VIEWS: { key: View; label: string }[] = [{ key: 'around', label: 'Around now' }, { key: 'back', label: 'Last 12 months' }, { key: 'ahead', label: 'Next 12 months' }]
/** Around now starts where there is something to see, at most five months back and at least two */
export function range(view: View, today: string, all: Item[]): [string, string] {
  const now = monthOf(today)
  if (view === 'back') return [addMonths(now, -11), now]
  if (view === 'ahead') return [now, addMonths(now, AHEAD)]
  const first = all.reduce((f, x) => (x.month < f ? x.month : f), now)
  const from = [addMonths(now, -5), first].sort()[1]
  return [[from, addMonths(now, -2)].sort()[0], addMonths(now, 5)]
}

export interface Kind { key: string; done: number; ahead: number }
/** One way by kind, the most first */
export function byKind(xs: Item[], dir: Dir): Kind[] {
  const m = new Map<string, Kind>()
  for (const x of xs) if (x.dir === dir && x.usd !== null) { const k = m.get(x.category) ?? { key: x.category, done: 0, ahead: 0 }; k[x.state] += x.usd; m.set(x.category, k) }
  return [...m.values()].sort((a, b) => b.done + b.ahead - a.done - a.ahead || a.key.localeCompare(b.key))
}

// ── Words and axes ───────────────────────────────────────────────────────────
export const usd = (n: number) => `${n < 0 && Math.round(n) ? '−' : ''}$${Math.abs(Math.round(n)).toLocaleString('en')}`
export const cash = (n: number, c: Currency) => (c === 'USD' ? `$${n.toLocaleString('en', { minimumFractionDigits: n % 1 ? 2 : 0, maximumFractionDigits: 2 })}` : c === 'CRC' ? `₡${Math.round(n).toLocaleString('en')}` : `${c} ${n.toLocaleString('en')}`)
/** Round steps between two ends, zero among them */
export function ticks(lo: number, hi: number, most = 5): number[] {
  const size = Math.max(hi - lo, 1), p = 10 ** Math.floor(Math.log10(size / most)), s = [1, 2, 5, 10, 20].map(x => x * p).find(x => size / x <= most) ?? size
  const a = Math.floor(lo / s + 1e-9), b = Math.ceil(hi / s - 1e-9)
  return Array.from({ length: b - a + 1 }, (_, i) => (a + i) * s)
}
/** In full under 10,000 on an axis, else short: one way for the whole axis */
export const tickWord = (v: number, all: number[]) => (Math.max(...all.map(Math.abs)) >= 10_000 ? `${v < 0 ? '−' : ''}$${Math.abs(v) / 1000}${v ? 'K' : ''}` : usd(v))

const nums = <T extends object>(x: T, keys: (keyof T)[]): T => ({ ...x, ...Object.fromEntries(keys.map(k => [k, x[k] == null ? null : Number(x[k])])) })
/** The database's answer, or null when it isn't one */
export function readMoney(raw: unknown): Money | null {
  const m = raw as Money | null
  return m && typeof m === 'object' && [m.lines, m.repeats, m.stays, m.targets].every(Array.isArray)
    ? { ...m, rate: m.rate == null ? null : Number(m.rate), lines: m.lines.map(l => nums(l, ['amount'])), repeats: m.repeats.map(l => nums(l, ['amount'])), stays: m.stays.map(s => nums(s, ['owed'])), targets: m.targets.map(t => nums(t, ['amount'])) } : null
}
