/**
 * Who has what in the order of events: the filter on /order (Roux, 29 Dec 2026): by role, person
 * or group, from who is here and who has been given what. Pure functions, no database. Tests: who.test.ts.
 */
import type { Arrival } from './arrivals.ts'
import type { PathStep } from './lib.ts'

/** One open thing to do behind a step: a task on the board (card), or a task of its own or a subtask (task) */
export interface Work {
  kind: 'card' | 'task'; id: string; title: string; href: string; status: string; circle: string | null; due: string | null
  /** The one person it's with: the task's lead or who it's assigned to */
  ownerId: string | null
  /** Someone with no account */
  ownerName: string | null
  /** Everyone else on it */
  others: string[]
  /** The task a subtask belongs to */
  parent: string | null
  parentId: string | null
  /** When it was last changed */
  changed: string | null
}
/** `test`: a test account. It keeps its name where it stands somewhere already, but isn't offered to pick */
export interface Person { id: string; name: string; test?: boolean }
export const offered = (people: Person[], keep?: string | null) => people.filter(p => !p.test || p.id === keep)
export interface Team { key: string; name: string; people: string[] }

export interface World {
  people: Person[]
  /** The core team's roles, and who holds them */
  roles: Team[]
  /** Key: the circle's slug */
  circles: Team[]
  /** Kinds of stay of who is here (volunteer, digital nomad…). Empty when the viewer may not read them */
  types: Team[]
  /** On site on the day looked at; `soon`: arriving in the two weeks after it */
  here: string[]; soon: string[]
  /** The same people as `soon`, and those with no account yet, with the day they come */
  arrivals: Arrival[]
  /** Whose role can be done from elsewhere: not being here doesn't stop their work */
  remote: string[]
  day: string
}

/**
 * What was picked: `p:<person>`, `r:<core role>`, `c:<circle>`, `t:<kind of stay>`, `soon` or `nobody`. Several picks add
 * up. `here` then keeps only who is on site that day.
 */
export interface Filter { picks: string[]; here: boolean }
export const NO_FILTER: Filter = { picks: [], here: false }
export const isOn = (f: Filter) => f.here || f.picks.length > 0

const PICK = /^(p|r|c|t):[\w-]{1,60}$|^soon$|^nobody$/
export const readPicks = (raw: string | undefined): string[] => [...new Set((raw ?? '').split(',').filter(x => PICK.test(x)))].slice(0, 30)

/** The people the filter names. A circle stands for its work, so it names nobody here (see `has`) */
export function chosen(f: Filter, w: World): Set<string> {
  const ids = f.picks.flatMap(k => {
    if (k === 'soon') return w.soon
    const [kind, id] = k.split(':')
    if (kind === 'p') return [id]
    return (kind === 'r' ? w.roles : kind === 't' ? w.types : []).find(t => t.key === id)?.people ?? []
  })
  if (!f.here) return new Set(ids)
  return new Set(f.picks.length ? ids.filter(id => w.here.includes(id)) : w.here)
}

const nobody = (x: Work) => !x.ownerId && !x.ownerName && !x.others.length

/** Does this piece of work belong to who or what was picked? */
export function has(f: Filter, w: World, who = chosen(f, w)): (x: Work) => boolean {
  const circles = new Set(f.picks.filter(k => k.startsWith('c:')).map(k => k.slice(2)))
  const free = f.picks.includes('nobody')
  return x => {
    const on = [x.ownerId, ...x.others].filter((id): id is string => !!id)
    if (free && nobody(x)) return true
    if (on.some(id => who.has(id))) return true
    return !!x.circle && circles.has(x.circle) && (!f.here || on.some(id => w.here.includes(id)))
  }
}

export type StepRef = Pick<PathStep, 'id' | 'initiative_id' | 'lead_id' | 'state'>
/** The step's own lead, else its project's */
export type LeadOf = (s: StepRef) => string | null

export interface Seen { lead: boolean; work: Work[] }
/** What each step holds for who was picked. A step they have nothing in isn't in the map */
export function seen(f: Filter, w: World, steps: StepRef[], work: Record<string, Work[]>, leadOf: LeadOf): Map<string, Seen> {
  const who = chosen(f, w), mine = has(f, w, who)
  const out = new Map<string, Seen>()
  for (const s of steps) {
    const lead = leadOf(s)
    // Someone still has to be found for a step that isn't finished
    const isLead = lead ? who.has(lead) : f.picks.includes('nobody') && !['done', 'parked'].includes(s.state)
    const list = (s.initiative_id ? work[s.initiative_id] ?? [] : []).filter(mine)
    if (isLead || list.length) out.set(s.id, { lead: isLead, work: list })
  }
  return out
}

export interface Load { id: string; name: string; now: number; later: number; leads: number }
/**
 * What each person has: things to do in what's now or next, the rest, and steps they lead. The most first, then by name.
 * Someone with nothing is kept, so it shows who has room
 */
export function loads(ids: Iterable<string>, people: Person[], steps: StepRef[], work: Record<string, Work[]>, leadOf: LeadOf): Load[] {
  const front = new Set(steps.filter(s => s.state === 'now' || s.state === 'next').map(s => s.initiative_id))
  // Two steps can share a project: its work counts once
  const all = [...new Set(steps.flatMap(s => s.initiative_id ?? []))].flatMap(p => (work[p] ?? []).map(x => ({ x, front: front.has(p) })))
  return [...new Set(ids)].flatMap(id => {
    const name = people.find(p => p.id === id)?.name
    if (!name) return []
    const mine = all.filter(({ x }) => x.ownerId === id || x.others.includes(id))
    const now = mine.filter(m => m.front).length
    return [{ id, name, now, later: mine.length - now, leads: steps.filter(s => s.state !== 'done' && s.state !== 'parked' && leadOf(s) === id).length }]
  }).sort((a, b) => b.now - a.now || b.later - a.later || b.leads - a.leads || a.name.localeCompare(b.name))
}

/** do: yours. ask: someone else's, in a step or task you lead, and late or standing still. find: nobody has it. lead: a step without a lead */
export type MissionKind = 'do' | 'ask' | 'find' | 'lead'
export interface Mission { key: string; kind: MissionKind; step: { id: string; title: string }; work: Work | null; who: Person | null; why: string | null; late: boolean }

const STILL_DAYS = 14
const daysBefore = (day: string, n: number) => new Date(Date.parse(`${day}T00:00:00Z`) - n * 86400e3).toISOString().slice(0, 10)

/**
 * What one person can cross off, in the order of events: what's now before what's next, late things first, their own
 * before what they have to ask others (Roux, 29 Dec 2026).
 * Steps further on only bring what is late or theirs. `picks`: may choose who leads a step, asked for what's now, next or
 * needs attention
 */
export function missions(me: string, w: World, steps: (StepRef & { title: string })[], work: Record<string, Work[]>, leadOf: LeadOf, today: string, picks: boolean): Mission[] {
  const person = (x: Work): Person | null => {
    const id = x.ownerId ?? x.others[0]
    return id ? w.people.find(p => p.id === id) ?? null : x.ownerName ? { id: '', name: x.ownerName } : null
  }
  const seenWork = new Set<string>()
  const order = ['now', 'next', 'slipping', 'running', 'later', 'holds']
  return steps.filter(s => order.includes(s.state)).map((s, i) => ({ s, i })).sort((a, b) => order.indexOf(a.s.state) - order.indexOf(b.s.state) || a.i - b.i).flatMap(({ s }): Mission[] => {
    const front = s.state === 'now' || s.state === 'next', step = { id: s.id, title: s.title }
    const lead = leadOf(s), list = s.initiative_id ? work[s.initiative_id] ?? [] : []
    // Subtasks of a task they lead are theirs to follow too
    const leads = new Set(list.filter(x => x.kind === 'card' && x.ownerId === me).map(x => x.id))
    const out: Mission[] = []
    if (!lead && (front || s.state === 'slipping') && picks) out.push({ key: `lead-${s.id}`, kind: 'lead', step, work: null, who: null, why: null, late: false })
    for (const x of list) {
      const key = `${x.kind}-${x.id}`
      if (seenWork.has(key)) continue
      const late = !!x.due && x.due < today && x.status !== 'review'
      const still = front && x.status !== 'review' && !!x.changed && x.changed.slice(0, 10) <= daysBefore(today, STILL_DAYS)
      const mine = x.ownerId === me || x.others.includes(me)
      const follow = lead === me || (x.parentId ? leads.has(x.parentId) : false)
      let kind: MissionKind | null = null
      if (mine) kind = 'do'
      else if (!follow) kind = null
      else if (nobody(x)) kind = front || late ? 'find' : null
      else if (late || still) kind = 'ask'
      if (!kind) continue
      seenWork.add(key)
      out.push({ key, kind, step, work: x, who: mine ? null : person(x), why: late ? 'late' : still && !mine ? 'still' : null, late })
    }
    const rank: Record<MissionKind, number> = { do: 0, ask: 1, find: 2, lead: 3 }
    return out.sort((a, b) => Number(b.late) - Number(a.late) || rank[a.kind] - rank[b.kind] || (a.work?.due ?? '9').localeCompare(b.work?.due ?? '9'))
  })
}
