import type { SupabaseClient } from '@supabase/supabase-js'

/**
 * What holds the community together when people come and go: who arrives and who greets them, what someone still holds
 * when they leave, and what in the portal has stopped. The database decides who sees what (public.ties_now and
 * public.handover_board, 20270321900000_protopia_ties.sql); this file only reads and words it.
 */
export interface Coming { stay: string; way: 'in' | 'out'; day: string; names: string; /** The team confirmed they're here */ here?: boolean; host: string | null; mine: boolean }
export interface Leaving { id: string; name: string; me: boolean; leaves_on: string; gone: boolean; n: number }
export interface Stopped { key: string; means: string; since: string }
export interface Ties { comings: Coming[]; leaving: Leaving[]; asks: number; broken: Stopped[] }

/** An arrival in the next 3 days that the team hasn't checked yet (public.still_coming_list, 20270326900000) */
export interface StillComing { stay: string; ref: string; day: string; names: string; place: string | null }

/** Never throws: empty for anyone who doesn't host guests, and before the migration */
export async function loadStillComing(db: unknown): Promise<StillComing[]> {
  const { data } = await (db as SupabaseClient).rpc('still_coming_list')
  return Array.isArray(data) ? (data as StillComing[]) : []
}

/** "Arrives tomorrow · R4" */
export function stillComingLine(c: StillComing, today: string): string {
  const days = Math.round((Date.parse(c.day) - Date.parse(today)) / 86400000)
  const when = days === 1 ? 'tomorrow' : `in ${days} days`
  return [`Arrives ${when}`, c.place, c.ref].filter(Boolean).join(' · ')
}

/** Has someone arrived (`in`) or left (`out`)? Until the team answers; then your own answer for an hour, with Undo (`done`).
 *  public.day_questions, 20270518900000. `came` false: nobody confirmed they ever came */
export interface DayQuestion { stay: string; ref: string; kind: 'in' | 'out'; day: string; names: string; many: boolean; place: string | null; came: boolean; done: 'arrived' | 'left' | null }

/** Never throws: empty for anyone who doesn't host guests, and before the migration */
export async function loadDayQuestions(db: unknown): Promise<DayQuestion[]> {
  const { data } = await (db as SupabaseClient).rpc('day_questions')
  return Array.isArray(data) ? (data as DayQuestion[]) : []
}

/** "Arrival day is today · R4 · PROTO-1", "Last day was yesterday · R4" */
export function dayQuestionLine(q: Pick<DayQuestion, 'kind' | 'day' | 'place' | 'ref'>, today: string): string {
  const days = Math.round((Date.parse(today) - Date.parse(q.day)) / 86400000)
  const when = q.kind === 'in'
    ? days === 0 ? 'Arrival day is today' : days === 1 ? 'Arrival day was yesterday' : `Arrival day was ${days} days ago`
    : days === 0 ? 'Last day is today' : days === 1 ? 'Last day was yesterday' : `Last day was ${days} days ago`
  return [when, q.place, q.ref].filter(Boolean).join(' · ')
}

export type HoldKind = 'project' | 'step' | 'date' | 'big_task' | 'task' | 'role' | 'circle' | 'account'
/** `act`: can be passed on from the hand-over page. Roles, circles and accounts are changed on their own pages */
export interface Held { kind: HoldKind; id: string | null; title: string; href: string; act: boolean; due: string | null }
export interface Moved { log: string; kind: HoldKind; title: string; to: string | null }
export interface Handover { id: string; name: string; me: boolean; leaves_on: string; gone: boolean; items: Held[]; moved: Moved[] }

export const HOLD_LABEL: Record<HoldKind, string> = {
  project: 'Project', step: 'Step in the order of events', date: 'Date in the year', big_task: 'Bigger task', task: 'Task', role: 'Core role', circle: 'Circle lead', account: 'Account',
}

export const NO_TIES: Ties = { comings: [], leaving: [], asks: 0, broken: [] }

/** Never throws: Today and the bell show without it when the database doesn't have it yet */
export async function loadTies(db: unknown): Promise<Ties> {
  const { data } = await (db as SupabaseClient).rpc('ties_now')
  return { ...NO_TIES, ...((data ?? {}) as Partial<Ties>) }
}

/** "Arrives today", "Arrive Fri 1 Jan" for several people (their names come joined with "and") */
export function comingWord(c: Pick<Coming, 'way' | 'day' | 'names' | 'here'>, today: string): string {
  if (c.way === 'in' && (c.here || c.day < today)) return 'Arrived'
  return (c.way === 'in' ? 'Arrive' : 'Leave') + (c.names.includes(' and ') ? '' : 's')
}

const things = (n: number) => (n === 1 ? '1 thing' : `${n} things`)

/** "Ada", "Ada and Bo", "Ada, Bo and 2 more" */
export function nameList(names: string[]): string {
  if (names.length <= 2) return names.join(' and ')
  return names.length === 3 ? `${names[0]}, ${names[1]} and ${names[2]}` : `${names.slice(0, 2).join(', ')} and ${names.length - 2} more`
}

/** One line for the team about what leaving people still hold: those who left first, else those about to leave */
export function heldLine(leaving: Leaving[]): { title: string; line: string } | null {
  const others = leaving.filter(l => !l.me)
  const gone = others.filter(l => l.gone), list = gone.length ? gone : others
  if (!list.length) return null
  const n = list.reduce((sum, l) => sum + l.n, 0)
  const who = nameList(list.map(l => l.name))
  return gone.length
    ? { title: `${things(n)} left with nobody here`, line: `Still in the name of ${who}, who ${list.length === 1 ? 'has' : 'have'} left` }
    : { title: `${things(n)} to pass on`, line: `${who} ${list.length === 1 ? 'leaves' : 'leave'} soon` }
}

/** One line for what the living brain asks the team */
export const asksLine = (n: number) => ({ title: n === 1 ? '1 suggestion waits for an answer' : `${n} suggestions wait for an answer`, line: 'A yes or a no is enough' })

export interface TieNeed { key: string; icon: 'handshake' | 'flag' | 'alert'; title: string; line: string; href: string }

/** What the bell says needs this person */
export function tieNeeds(t: Ties): TieNeed[] {
  const needs: TieNeed[] = []
  const me = t.leaving.find(l => l.me)
  if (me) needs.push({ key: 'handover-me', icon: 'handshake', title: `Pass on ${things(me.n)}`, line: me.gone ? 'You’ve left' : 'Before you leave', href: '/handover' })
  const held = heldLine(t.leaving)
  if (held) needs.push({ key: 'handover', icon: 'handshake', title: held.title, line: held.line, href: '/handover' })
  if (t.asks) needs.push({ key: 'brain-asks', icon: 'flag', ...asksLine(t.asks), href: '/order#answers' })
  for (const b of t.broken) needs.push({ key: `stopped-${b.key}`, icon: 'alert', title: b.means, line: 'Admins', href: '/dashboard' })
  return needs
}
