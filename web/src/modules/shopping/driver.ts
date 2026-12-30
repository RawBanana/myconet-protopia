/** What our driver charges (public.driver_prices_list). No React, no database */
import { fmt, type Currency } from './ops.ts'

export type Kind = 'trip' | 'shop' | 'fetch'
export type Per = 'one_way' | 'return' | 'person' | 'hour' | 'errand'
export interface DriverPrice { id: string; what: string; kind: Kind; driver: string | null; amount: number | null; currency: Currency | null; per: Per | null; note: string | null; asked_name: string | null; mine: boolean; priced_on: string | null }

export const KINDS: { key: Kind; label: string; one: string }[] = [
  { key: 'trip', label: 'Trips', one: 'A trip' }, { key: 'shop', label: 'Going to the shop', one: 'Going to the shop' }, { key: 'fetch', label: 'Fetching things', one: 'Fetching something' },
]
export const PER: { key: Per; label: string }[] = [
  { key: 'one_way', label: 'one way' }, { key: 'return', label: 'there and back' }, { key: 'person', label: 'a person' }, { key: 'hour', label: 'an hour' }, { key: 'errand', label: 'for the errand' },
]
export const perLabel = (p: Per | null) => PER.find(x => x.key === p)?.label ?? ''

/** Whole dollars without cents: "$45", but "$4.50" */
export const priceWords = (p: Pick<DriverPrice, 'amount' | 'currency'>) => (p.amount === null || !p.currency ? '' : fmt(p.amount, p.currency).replace(/\.00$/, ''))

/** Accents and capitals don't matter, every word has to be there: "tilaran bus" finds "Bus station in Tilarán" */
const plain = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
export function findPrices(rows: DriverPrice[], text: string): DriverPrice[] {
  const words = plain(text).split(/\s+/).filter(Boolean)
  return rows.filter(r => { const all = plain([r.what, r.note, r.driver].filter(Boolean).join(' ')); return words.every(w => all.includes(w)) })
}

/** For the assistant: one line each, and plainly when a price isn't known */
export const priceLines = (rows: DriverPrice[]) => rows.map(r => `- ${r.what}: ${r.amount === null ? 'price not known yet' : [priceWords(r), perLabel(r.per)].filter(Boolean).join(' ')}${r.driver ? `, ${r.driver}` : ''}${r.priced_on ? `, price from ${r.priced_on}` : ''}${r.note ? ` (${r.note})` : ''}`).join('\n')
