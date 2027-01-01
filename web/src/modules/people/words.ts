import { fmtDate } from '@/core/lib/format'
import { daysTo, type BoardDuty, type BoardPerson } from './lenses'

/** How People writes a person's facts, the same on the list and on their page */

const DIET: Record<string, string> = { vegetarian: 'Vegetarian', vegan: 'Vegan', gluten_free: 'Gluten-free', dairy_free: 'Dairy-free' }

export const dietWords = (f: NonNullable<BoardPerson['food']>): string =>
  !f.answered ? 'Not told us yet' : [...f.diet.map(d => DIET[d]).filter(Boolean), f.other].filter(Boolean).join(', ') || 'Eats everything'

const d = (x: string) => fmtDate(x.slice(0, 10), 'day', { yearIfOther: true })

/** "Leaves 28 Dec · 5 days", "Arrives tomorrow · to 4 Jan", "No end date" */
export function whenWords(p: Pick<BoardPerson, 'where' | 'from' | 'to' | 'ongoing' | 'stayId' | 'away' | 'back'>, today: string): { main: string; sub: string | null; late?: boolean } {
  const near = (n: number | null) => (n === 0 ? 'today' : n === 1 ? 'tomorrow' : null)
  if (p.where === 'here') {
    if (p.ongoing || !p.to) return { main: 'No end date', sub: p.to ? `at the latest ${d(p.to)}` : null }
    const n = daysTo(p.to, today)!
    if (n < 0) return { main: `Was leaving ${d(p.to)}`, sub: 'Still here?', late: true }
    return { main: `Leaves ${near(n) ?? d(p.to)}`, sub: n > 1 ? `${n} days left` : null }
  }
  if (p.where === 'away') return { main: p.back ? `Back ${near(daysTo(p.back, today)) ?? d(p.back)}` : 'Away', sub: p.to && !p.ongoing ? `leaves ${d(p.to)}` : null }
  if (p.where === 'coming') {
    if (!p.from) return { main: 'No dates yet', sub: null }
    return { main: `Arrives ${near(daysTo(p.from, today)) ?? d(p.from)}`, sub: p.to ? `to ${d(p.to)}` : null }
  }
  if (p.where === 'asking') return p.from ? { main: `Asks for ${d(p.from)}`, sub: p.to ? `to ${d(p.to)}` : null } : { main: 'No dates yet', sub: null }
  if (p.where === 'left' && p.to) return { main: `Left ${d(p.to)}`, sub: null }
  if (p.away) return { main: 'Away', sub: p.to && p.to > today ? `stay ends ${d(p.to)}` : null }
  return { main: '', sub: null }
}

export const weekday = (day: string) => fmtDate(day, 'dow')

/** "Dinner Wed, Sat · Sweeping daily" */
export function dutyWords(duties: BoardDuty[]): string {
  const by = new Map<string, string[]>()
  for (const x of duties) by.set(x.name, [...(by.get(x.name) ?? []), x.day])
  return [...by].map(([name, days]) => `${name} ${days.length >= 7 ? 'every day' : days.map(weekday).join(', ')}`).join(' · ')
}

/** A day as said aloud: "today", "yesterday", "21 Dec" */
export function agoWords(x: string, today: string): string {
  const n = daysTo(x, today)
  return n === 0 ? 'today' : n === -1 ? 'yesterday' : n === 1 ? 'tomorrow' : d(x)
}

export const offWords = (o: NonNullable<BoardPerson['off']>): string =>
  `${o.kind === 'away' ? 'Away' : 'Off'} ${o.from === o.to ? d(o.from) : `${d(o.from)} to ${d(o.to)}`}`
