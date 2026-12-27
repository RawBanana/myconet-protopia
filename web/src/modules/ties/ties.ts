import type { SupabaseClient } from '@supabase/supabase-js'

/**
 * What holds the community together when people come and go: who arrives and who greets them, what someone still holds
 * when they leave, and what in the portal has stopped. The database decides who sees what (public.ties_now and
 * public.handover_board, 20270321900000_protopia_ties.sql); this file only reads and words it.
 */
export interface Coming { stay: string; way: 'in' | 'out'; day: string; names: string; host: string | null; mine: boolean }
export interface Leaving { id: string; name: string; me: boolean; leaves_on: string; gone: boolean; n: number }
export interface Stopped { key: string; means: string; since: string }
export interface Ties { comings: Coming[]; leaving: Leaving[]; asks: number; broken: Stopped[] }

export type HoldKind = 'project' | 'step' | 'date' | 'big_task' | 'task' | 'role' | 'circle'
/** `act`: can be passed on from the hand-over page. Roles and circles are changed on their own pages */
export interface Held { kind: HoldKind; id: string | null; title: string; href: string; act: boolean; due: string | null }
export interface Moved { log: string; kind: HoldKind; title: string; to: string | null }
export interface Handover { id: string; name: string; me: boolean; leaves_on: string; gone: boolean; items: Held[]; moved: Moved[] }

export const HOLD_LABEL: Record<HoldKind, string> = {
  project: 'Project', step: 'Step in the order of events', date: 'Date in the year', big_task: 'Bigger task', task: 'Task', role: 'Core role', circle: 'Circle lead',
}

export const NO_TIES: Ties = { comings: [], leaving: [], asks: 0, broken: [] }

/** Never throws: Today and the bell show without it when the database doesn't have it yet */
export async function loadTies(db: unknown): Promise<Ties> {
  const { data } = await (db as SupabaseClient).rpc('ties_now')
  return { ...NO_TIES, ...((data ?? {}) as Partial<Ties>) }
}

/** "Arrives today", "Arrive Fri 1 Jan" for several people (their names come joined with "and") */
export function comingWord(c: Pick<Coming, 'way' | 'day' | 'names'>, today: string): string {
  if (c.way === 'in' && c.day < today) return 'Arrived'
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

export interface TieNeed { key: string; icon: 'handshake' | 'flag' | 'alert'; title: string; line: string; href: string }

/** What the bell says needs this person */
export function tieNeeds(t: Ties): TieNeed[] {
  const needs: TieNeed[] = []
  const me = t.leaving.find(l => l.me)
  if (me) needs.push({ key: 'handover-me', icon: 'handshake', title: `Pass on ${things(me.n)}`, line: me.gone ? 'You’ve left' : 'Before you leave', href: '/handover' })
  const held = heldLine(t.leaving)
  if (held) needs.push({ key: 'handover', icon: 'handshake', title: held.title, line: held.line, href: '/handover' })
  if (t.asks) needs.push({ key: 'brain-asks', icon: 'flag', title: t.asks === 1 ? '1 suggestion waits for an answer' : `${t.asks} suggestions wait for an answer`, line: 'From the living brain', href: '/brain' })
  for (const b of t.broken) needs.push({ key: `stopped-${b.key}`, icon: 'alert', title: b.means, line: 'Admins', href: '/dashboard' })
  return needs
}
