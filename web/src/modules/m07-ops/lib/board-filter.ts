/**
 * The board's filter: several choices in each field. Within a field a card needs one of them, and every field in use has
 * to fit (as in Jira). Kept in the address: ?who=a,b&due=late,7&project=a,none&circle=a,b&team=a&tag=one&tag=two
 */
export const FIELDS = ['who', 'due', 'project', 'circle', 'team', 'tag'] as const
export type Field = (typeof FIELDS)[number]
export type BoardFilter = Record<Field, string[]>

/** No person, no date, no project */
export const NONE = 'none'
export const LATE = 'late'
export const DUE_DAYS = [0, 3, 7, 14, 30, 90]
export const NO_FILTER: BoardFilter = { who: [], due: [], project: [], circle: [], team: [], tag: [] }

/** What a card is filtered by. A bigger task counts its subtasks' people and dates as its own */
export type CardFacts = {
  who: string[]
  /** Someone without an account has it: it isn't with nobody */
  named?: boolean
  late: boolean
  /** Its dates, as 2026-12-30 */
  days: string[]
  project: string | null
  circle: string | null
  team: string | null
  tags: string[]
}

const isWithin = (v: string) => DUE_DAYS.includes(Number(v)) && String(Number(v)) === v

/** The day `n` days after `day` */
export function addDays(day: string, n: number): string {
  const [y, m, d] = day.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10)
}

/** Does this card have this choice? */
export function has(card: CardFacts, field: Field, value: string, today: string): boolean {
  switch (field) {
    case 'who': return value === NONE ? !card.who.length && !card.named : card.who.includes(value)
    case 'due':
      if (value === LATE) return card.late
      if (value === NONE) return !card.days.length
      return card.days.some(d => d >= today && d <= addDays(today, Number(value)))
    case 'project': return value === NONE ? !card.project : card.project === value
    case 'circle': return card.circle === value
    case 'team': return card.team === value
    case 'tag': return card.tags.some(t => t.toLowerCase() === value.toLowerCase())
  }
}

/** `except`: leave one field out, to count what each of its choices would show */
export const passes = (card: CardFacts, filter: BoardFilter, today: string, except?: Field) =>
  FIELDS.every(f => f === except || !filter[f].length || filter[f].some(v => has(card, f, v, today)))

/** Put a choice on or take it off. "Within 3 days" and "within 7 days" replace each other: the longer one holds the shorter */
export function toggled(filter: BoardFilter, field: Field, value: string): BoardFilter {
  const now = filter[field]
  if (now.includes(value)) return { ...filter, [field]: now.filter(v => v !== value) }
  const kept = field === 'due' && isWithin(value) ? now.filter(v => !isWithin(v)) : now
  return { ...filter, [field]: [...kept, value] }
}

type Params = { get(k: string): string | null; getAll(k: string): string[] }

/** `known`: drops what isn't there any more. Reads the older ?late=1 too */
export function readFilter(sp: Params, known: Partial<Record<Field, (v: string) => boolean>> = {}): BoardFilter {
  const list = (f: Field) => {
    // A tag may have a comma in it, so each stands on its own
    const raw = f === 'tag' ? sp.getAll('tag') : (sp.get(f) ?? '').split(',')
    return [...new Set(raw.map(v => v.trim()).filter(v => v && (known[f]?.(v) ?? true)))]
  }
  const due = list('due').filter(v => v === LATE || v === NONE || isWithin(v))
  const within = due.find(isWithin)
  return {
    who: list('who'), project: list('project'), circle: list('circle'), team: list('team'), tag: list('tag'),
    due: [...new Set([...(sp.get('late') === '1' ? [LATE] : []), ...due.filter(v => !isWithin(v) || v === within)])],
  }
}

export function writeFilter(url: URL, filter: BoardFilter) {
  url.searchParams.delete('late')
  for (const f of FIELDS) {
    url.searchParams.delete(f)
    if (f === 'tag') for (const t of filter.tag) url.searchParams.append('tag', t)
    else if (filter[f].length) url.searchParams.set(f, filter[f].join(','))
  }
}
