/**
 * The year in three layers (/calendar/year; Roux, 21 Dec 2026). Pure functions: days are "YYYY-MM-DD" strings, both
 * ends included. Table: public.year_items (instance/migrations/20270216900000_protopia_year_and_core_team.sql).
 */
export type Layer = 'open_space' | 'flagship' | 'outside'
export type YearStatus = 'idea' | 'held' | 'confirmed' | 'dropped'

export interface YearItem {
  id: string
  title: string
  blurb: string | null
  notes: string | null
  layer: Layer
  status: YearStatus
  starts_on: string | null
  ends_on: string | null
  when_text: string | null
  decide_by: string | null
  lead_id: string | null
  lead_name: string | null
  people: number | null
  price: string | null
  yes_at: string | null
  interest_open: boolean
}
export interface YearPerson { id: string; name: string }
export interface BedWeek { week_start: string; places: number; taken: number }
/** What anyone may read (public.coming_up) */
export interface ComingItem {
  id: string; title: string; blurb: string | null; status: 'confirmed' | 'idea'
  starts_on: string | null; ends_on: string | null; when_text: string | null; interest_open: boolean
}

export const LAYERS: { id: Layer; label: string; hint: string }[] = [
  { id: 'open_space', label: 'Open space', hint: 'The rhythm that always runs' },
  { id: 'flagship', label: 'Flagship programs', hint: 'Ours' },
  { id: 'outside', label: 'Outside organisers', hint: 'Hosted by others' },
]
export const YEAR_STATUS_LABEL: Record<YearStatus, string> = { idea: 'Idea', held: 'Held', confirmed: 'Confirmed', dropped: 'Dropped' }

export const YEAR_COLUMNS = 'id, title, blurb, notes, layer, status, starts_on, ends_on, when_text, decide_by, lead_id, lead_name, people, price, yes_at, interest_open'

const DAY = 86400000
const ms = (d: string) => Date.parse(`${d}T00:00:00Z`)
export const addDays = (d: string, n: number) => new Date(ms(d) + n * DAY).toISOString().slice(0, 10)

/** What an event still needs before its dates are held (the plan of 21 Dec: a lead, a number of people, a price, a yes) */
export function stillNeeded(i: Pick<YearItem, 'starts_on' | 'ends_on' | 'lead_id' | 'lead_name' | 'people' | 'price' | 'yes_at'>): string[] {
  return [
    !(i.starts_on && i.ends_on) && 'dates',
    !(i.lead_id || i.lead_name?.trim()) && 'a lead',
    !i.people && 'a number of people',
    !i.price?.trim() && 'a price',
    !i.yes_at && 'a yes from an admin',
  ].filter((x): x is string => !!x)
}

/** Where a span sits on a year's line, in percent; null when it's outside the year */
export function place(from: string, to: string, year: number): { left: number; width: number } | null {
  const a = ms(`${year}-01-01`), z = ms(`${year + 1}-01-01`)
  const s = Math.max(ms(from), a), e = Math.min(ms(to) + DAY, z)
  if (e <= s) return null
  return { left: ((s - a) / (z - a)) * 100, width: ((e - s) / (z - a)) * 100 }
}

/** A bar this far into the year opens to the left, so its words stay on the line */
export const isLate = (left: number) => left > 80

/** Rows so that no bar, nor the name and dates under it, runs into the next one */
export function stack<T extends { title: string; starts_on: string | null; ends_on: string | null }>(items: T[], year: number, after: (i: T) => string = () => ''): T[][] {
  const rows: { end: number; items: T[] }[] = []
  const room = items.flatMap(i => {
    const at = i.starts_on && i.ends_on ? place(i.starts_on, i.ends_on, year) : null
    if (!at) return []
    const width = Math.max(at.width, 14 + (i.title.length + after(i).length) * 0.95), right = at.left + at.width
    return [isLate(at.left) ? { i, start: right - width, end: right } : { i, start: at.left, end: at.left + width }]
  })
  for (const r of room.sort((a, b) => a.start - b.start)) {
    const row = rows.find(x => x.end <= r.start)
    if (row) { row.items.push(r.i); row.end = r.end } else rows.push({ end: r.end, items: [r.i] })
  }
  return rows.map(r => r.items)
}

/** The fewest beds and rooms free on any week touching each month (0 = January); null when nothing is known */
export function freeByMonth(weeks: BedWeek[], year: number): (number | null)[] {
  return Array.from({ length: 12 }, (_, m) => {
    const from = `${year}-${String(m + 1).padStart(2, '0')}-01`
    const next = m === 11 ? `${year + 1}-01-01` : `${year}-${String(m + 2).padStart(2, '0')}-01`
    const mine = weeks.filter(w => w.week_start < next && addDays(w.week_start, 6) >= from)
    return mine.length ? Math.min(...mine.map(w => Math.max(0, w.places - w.taken))) : null
  })
}

/** Dates on the same days as this one, dropped ones and ideas aside: worth knowing before holding it */
export function sameDays(item: Pick<YearItem, 'starts_on' | 'ends_on'> & { id?: string }, all: YearItem[]): YearItem[] {
  if (!item.starts_on || !item.ends_on) return []
  return all.filter(o => o.id !== item.id && (o.status === 'held' || o.status === 'confirmed') && o.layer !== 'open_space'
    && !!o.starts_on && !!o.ends_on && o.starts_on <= item.ends_on! && o.ends_on >= item.starts_on!)
}

/** The rhythm: names that come back on at least `times` different days in the calendar's stretch read for it */
export function rhythm(events: { title: string; day: string }[], times = 3): string[] {
  const days = new Map<string, { name: string; days: Set<string> }>()
  for (const e of events) {
    const key = e.title.trim().toLowerCase()
    const at = days.get(key) ?? { name: e.title.trim(), days: new Set<string>() }
    at.days.add(e.day); days.set(key, at)
  }
  // "MORNING SYNC" on the calendar reads "Morning sync" here
  const calm = (s: string) => (s === s.toUpperCase() ? s.charAt(0) + s.slice(1).toLowerCase() : s)
  return [...days.values()].filter(d => d.days.size >= times).sort((a, b) => b.days.size - a.days.size).map(d => calm(d.name))
}
