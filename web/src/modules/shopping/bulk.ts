/** The dry goods: what is left, what gets used between counts, and what to buy (public.supply_bulk). No React, no database */
import { addDays, daysBetween } from './ops.ts'

export interface Count { on: string; left: number; by: string | null }
export interface Staple {
  id: string; name: string; unit: string | null; category: string; store: string | null; mine: boolean
  /** Newest first */
  counts: Count[]
  /** Bought since the first of those counts; n is null when the amount can't be read ("two sacks") */
  got: { on: string; n: number | null; qty: string | null }[]
  /** On the bulk list now */
  buy: { id: string; n: number | null; qty: string | null } | null
  /** On the list for an ordinary food run */
  also: string | null
}
/** A list lasts until the next monthly trip, with a week to spare */
export const COVER_DAYS = 35
export const COUNT_EVERY = 28
/** Fewer days than this say nothing about how much gets used */
const ENOUGH_DAYS = 7

export interface Use {
  /** Null until two counts at least a week apart */
  perDay: number | null
  /** What should be there today; the last count itself when the use isn't known */
  now: number | null
  suggest: number | null
  /** Why the time between the last two counts couldn't be used */
  problem: { kind: 'amount'; qty: string | null } | { kind: 'more' } | null
}
/**
 * Used between two counts = left then + bought since - left now, over the last three times that add up.
 * What was bought on the day of a count comes after it: counting is done before new shopping is put away.
 */
export function use(s: Pick<Staple, 'counts' | 'got' | 'unit'>, today: string, leftToday?: number | null): Use {
  const counts = (leftToday === undefined ? s.counts : [...(leftToday === null ? [] : [{ on: today, left: leftToday, by: null }]), ...s.counts.filter(c => c.on !== today)])
  let used = 0, days = 0, problem: Use['problem'] = null
  for (let i = 0, good = 0; i + 1 < counts.length && good < 3; i++) {
    const b = counts[i], a = counts[i + 1]
    const got = s.got.filter(g => g.on >= a.on && g.on < b.on)
    const vague = got.find(g => g.n === null)
    const gone = a.left + got.reduce((n, g) => n + (g.n ?? 0), 0) - b.left
    if (vague || gone < 0) { if (i === 0) problem = vague ? { kind: 'amount', qty: vague.qty } : { kind: 'more' }; continue }
    used += gone; days += daysBetween(a.on, b.on); good++
  }
  const last = counts[0]
  const perDay = days >= ENOUGH_DAYS ? used / days : null
  if (!last) return { perDay, now: null, suggest: null, problem }
  const now = Math.max(0, last.left + s.got.filter(g => g.on >= last.on).reduce((n, g) => n + (g.n ?? 0), 0) - (perDay ?? 0) * daysBetween(last.on, today))
  return { perDay, now, suggest: perDay === null ? null : roundUp(Math.max(0, perDay * COVER_DAYS - now), s.unit), problem }
}
/** Up to a half for a few kilos or litres, else to a whole one */
export function roundUp(n: number, unit: string | null): number {
  const exact = Math.round(n * 100) / 100
  return exact < 5 && /^(kg|kilos?|l|lit(er|re)s?)$/i.test(unit ?? '') ? Math.ceil(exact * 2) / 2 : Math.ceil(exact)
}
export const amount = (n: number, unit: string | null) => `${Math.round(n * 10) / 10}${unit ? ` ${unit}` : ''}`

/** "2,5" and "2.5"; null when empty, undefined when it isn't an amount */
export function readNumber(text: string): number | null | undefined {
  const t = text.trim().replace(',', '.')
  if (!t) return null
  return /^\d{1,5}(\.\d{1,2})?$/.test(t) ? Number(t) : undefined
}
export const splitNames = (text: string) => text.split(/[,;\n]/).map(x => x.trim()).filter(Boolean)

/** By shop, the ones without a shop first: they still need one */
export function byStore<T>(xs: T[], store: (x: T) => string | null): { store: string | null; items: T[] }[] {
  const groups = new Map<string, { store: string | null; items: T[] }>()
  for (const x of xs) {
    const s = store(x), key = (s ?? '').trim().toLowerCase()
    const g = groups.get(key) ?? { store: s, items: [] }
    g.items.push(x); groups.set(key, g)
  }
  return [...groups].sort(([a], [b]) => a.localeCompare(b)).map(([, g]) => g)
}
export function counted(xs: Staple[]): { last: string | null; next: string | null } {
  const last = xs.flatMap(s => s.counts.slice(0, 1).map(c => c.on)).sort().at(-1) ?? null
  return { last, next: last && addDays(last, COUNT_EVERY) }
}
