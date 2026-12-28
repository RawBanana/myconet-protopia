/**
 * The regular week: what happens every week (public.regular_sessions,
 * instance/migrations/20270401900000_protopia_regular_week.sql). Times are the community's own, "HH:MM".
 */
export const MIGRATION = '20270401900000_protopia_regular_week.sql'
export const COLUMNS = 'id, name, about, kind, days, starts_at, ends_at, every_weeks, place, program, status, is_public, starts_on, ends_on, calendar_names'

export type Kind = 'move' | 'work' | 'together' | 'land' | 'food'
export const KINDS: Record<Kind, string> = { move: 'Movement', work: 'Work', together: 'Together', land: 'The land', food: 'Meals' }

export interface Session {
  id: string
  name: string
  about: string | null
  kind: Kind
  /** ISO days, 1 Monday … 7 Sunday */
  days: number[]
  starts_at: string
  ends_at: string | null
  /** 2 = every second week */
  every_weeks: number
  place: string | null
  program: string | null
  status: 'regular' | 'suggested'
  is_public: boolean
  /** Runs only between these days, both included */
  starts_on: string | null
  ends_on: string | null
  /** The same thing's names on the calendar */
  calendar_names: string[]
}
export type Draft = Omit<Session, 'id'>

export const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'] as const
export const DAYS_LONG = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'] as const

export const hm = (t: string) => t.slice(0, 5)
export const timeWords = (s: Pick<Session, 'starts_at' | 'ends_at'>) => s.ends_at ? `${hm(s.starts_at)}–${hm(s.ends_at)}` : `from ${hm(s.starts_at)}`

/** "Every day", "Mon–Fri", "Mon and Thu" */
export function dayWords(days: number[]): string {
  const d = [...new Set(days)].sort((a, b) => a - b)
  if (d.length === 7) return 'Every day'
  if (d.length > 2 && d[d.length - 1] - d[0] === d.length - 1) return `${DAYS[d[0] - 1]}–${DAYS[d[d.length - 1] - 1]}`
  const names = d.map(n => DAYS[n - 1])
  return names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`
}

export const everyWords = (n: number) => n === 1 ? '' : n === 2 ? 'every second week' : `every ${n} weeks`

/** Stretches of days in a row, so Monday to Friday is one bar: [1,2,3,5] → [[1,3],[5,5]] */
export function stretches(days: number[]): [number, number][] {
  const out: [number, number][] = []
  for (const d of [...new Set(days)].sort((a, b) => a - b)) {
    const last = out[out.length - 1]
    if (last && last[1] === d - 1) last[1] = d
    else out.push([d, d])
  }
  return out
}

/** The sessions that run at some point in the week from `monday`, in the order of the day */
export function inWeek(all: Session[], monday: string, sunday: string): Session[] {
  return all
    .filter(s => (!s.starts_on || s.starts_on <= sunday) && (!s.ends_on || s.ends_on >= monday))
    .sort((a, b) => a.starts_at.localeCompare(b.starts_at) || b.days.length - a.days.length || a.name.localeCompare(b.name))
}

export type Part = 'Morning' | 'Afternoon' | 'Evening'
export const PARTS: Part[] = ['Morning', 'Afternoon', 'Evening']
/** Lunch opens the afternoon, dinner the evening */
export const partOf = (s: Session): Part => s.starts_at < '13:00' ? 'Morning' : s.starts_at < '18:00' ? 'Afternoon' : 'Evening'

/** Programs still ahead or running, each with a day to look at its week from */
export function programs(all: Session[], today: string): { name: string; from: string; to: string | null }[] {
  const out = new Map<string, { name: string; from: string; to: string | null }>()
  for (const s of all) {
    if (!s.program || !s.starts_on || (s.ends_on && s.ends_on < today)) continue
    const had = out.get(s.program)
    if (!had) out.set(s.program, { name: s.program, from: s.starts_on, to: s.ends_on })
    else {
      if (s.starts_on < had.from) had.from = s.starts_on
      if (s.ends_on && (!had.to || s.ends_on > had.to)) had.to = s.ends_on
    }
  }
  return [...out.values()].sort((a, b) => a.from.localeCompare(b.from))
}

const plain = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()

/** What's on the calendar that week and isn't one of the regular sessions */
export function onlyThisWeek<E extends { title: string }>(events: E[], sessions: Session[]): E[] {
  const known = new Set(sessions.flatMap(s => [s.name, ...s.calendar_names]).map(plain))
  return events.filter(e => !known.has(plain(e.title)))
}

const T = /^([01]\d|2[0-3]):[0-5]\d$/
/** What's wrong with a draft, in words, or '' */
export function problem(d: Draft): string {
  if (!d.name.trim()) return 'Give it a name.'
  if (!d.days.length) return 'Choose at least one day.'
  if (!T.test(hm(d.starts_at))) return 'What time does it start?'
  if (d.ends_at && hm(d.ends_at) <= hm(d.starts_at)) return 'It has to end after it starts.'
  if (d.starts_on && d.ends_on && d.ends_on < d.starts_on) return 'The last day is before the first.'
  return ''
}
