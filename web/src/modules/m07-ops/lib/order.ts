/**
 * The board in the order of events (Roux, 29 Dec 2026). Pure functions, no database.
 *
 * A task stands where its project stands, and a project where its step does (brain_steps.initiative_id). What people said
 * about a task or a project goes before that, and stays until someone changes it (board_places,
 * instance/migrations/20270419900000_protopia_board_order.sql). What can't be placed, or doesn't add up, becomes a question.
 */
import type { Deliverable, Project } from '../types'
import type { Initiative } from './initiatives'

export type StepState = 'now' | 'next' | 'slipping' | 'running' | 'later' | 'holds' | 'done' | 'parked'
/** `title` is null for a step only the team may read */
export interface OrderStep { id: string; title: string | null; state: StepState; project: string | null }
export type PlaceKind = 'card' | 'task' | 'project'
export type Where = 'first' | 'step' | 'order' | 'last'
export interface Place { id: string; kind: PlaceKind; ref: string; place: Where; step: string | null; reason: string; agreed: boolean; at: string; by: string | null }
export interface BoardOrder { team: boolean; steps: OrderStep[]; places: Place[] }

/** What the board can sort: a bigger task (card) or a deliverable (task), with what decides its place */
export interface OrderItem {
  kind: 'card' | 'task'; id: string; title: string; status: string; project: string | null
  /** The bigger task a subtask is in: it stands where that one does */
  parent: string | null
  due: string | null; high: boolean
}

export interface Spot {
  /** Lower stands higher on the board */
  rank: number
  /** Cards with the same key stand under one heading */
  key: string
  heading: string
  /** What people said that put it here: its own, or its project's */
  by: Place | null
}

/** What we do now, then next, then what has to hold underneath and doesn't, then the rest in its own order */
const STATE_RANK: Record<StepState, number> = { now: 1, next: 2, slipping: 3, running: 4, later: 5, holds: 6, done: 7, parked: 8 }
const STATE_WORD: Record<StepState, string> = { now: 'Now', next: 'Next', slipping: 'Needs attention', running: 'Under way', later: 'Later', holds: 'Holding', done: 'Done', parked: 'Parked' }
const FIRST = 0, OUTSIDE = 9, LAST = 10
const WIDTH = 1000

export const itemOfCard = (p: Project): OrderItem => ({ kind: 'card', id: p.id, title: p.title, status: p.status, project: p.initiative_id ?? null, parent: null, due: p.deadline ?? null, high: false })
export const itemOfTask = (t: Deliverable): OrderItem => ({ kind: 'task', id: t.id, title: t.title, status: t.status, project: t.initiative_id ?? null, parent: t.project_id, due: t.due_date, high: t.priority === 'high' })

export const stepName = (s: OrderStep) => (s.title ? `${STATE_WORD[s.state]}: ${s.title}` : STATE_WORD[s.state])
/** "Now: " and the step's own title, drawn as two pieces so the first can be in the reader's language */
export const headParts = (heading: string): [string, string] => { const at = heading.indexOf(': '); return at < 0 ? [heading, ''] : [heading.slice(0, at + 2), heading.slice(at + 2)] }
const upper = (s: string) => s[0].toUpperCase() + s.slice(1)

/** Finds each card's spot. `projectOf`: which project a bigger task is in, for its subtasks */
export function placer(order: BoardOrder, projectOf: (card: string) => string | null) {
  const steps = new Map(order.steps.map((s, i) => [s.id, { ...s, i }]))
  const stepOf = new Map<string, string>()
  for (const s of order.steps) if (s.project && !stepOf.has(s.project)) stepOf.set(s.project, s.id)
  const places = new Map(order.places.map(p => [`${p.kind}:${p.ref}`, p]))

  const atStep = (id: string | null | undefined, by: Place | null): Spot | null => {
    const s = id ? steps.get(id) : undefined
    if (!s) return null
    return { rank: STATE_RANK[s.state] * WIDTH + s.i, key: s.title ? s.id : s.state, heading: stepName(s), by }
  }
  const said = (p: Place | undefined): Spot | null => {
    if (p?.place === 'first') return { rank: FIRST, key: 'first', heading: 'First', by: p }
    if (p?.place === 'last') return { rank: LAST * WIDTH, key: 'last', heading: 'After everything else', by: p }
    return p?.place === 'step' ? atStep(p.step, p) : null
  }
  return (item: Pick<OrderItem, 'kind' | 'id' | 'project' | 'parent'>): Spot => {
    const own = places.get(`${item.kind}:${item.id}`)
    const parent = item.parent ? places.get(`card:${item.parent}`) : undefined
    const project = item.parent ? projectOf(item.parent) : item.project
    const whole = project ? places.get(`project:${project}`) : undefined
    const outside: Spot = { rank: OUTSIDE * WIDTH, key: 'outside', heading: 'Not in the order', by: null }
    const byProject = () => {
      const step = project ? stepOf.get(project) : undefined
      // A project that became a step's own work follows that step, whatever step it was put with before
      return (whole && !(step && whole.place === 'step') ? said(whole) : null) ?? atStep(step, null) ?? { ...outside, by: whole?.place === 'order' ? whole : null }
    }
    // "Leave it where the order puts it" goes before what was said about its bigger task or its project
    if (own?.place === 'order') return { ...(atStep(project ? stepOf.get(project) : null, null) ?? outside), by: own }
    return said(own) ?? said(parent) ?? byProject()
  }
}

/** In one place: what's late or due soonest, then high priority, then as they came */
export function inSpot(a: OrderItem, b: OrderItem) {
  return (a.due ?? '9').localeCompare(b.due ?? '9') || Number(b.high) - Number(a.high)
}

/** One column: every card in its place, with the heading over the first card of each place */
export function sorted<T extends { item: OrderItem }>(rows: T[], spot: (i: OrderItem) => Spot): (T & { spot: Spot; heading: string | null })[] {
  const placed = rows.map((r, i) => ({ ...r, spot: spot(r.item), i }))
  placed.sort((a, b) => a.spot.rank - b.spot.rank || inSpot(a.item, b.item) || a.i - b.i)
  return placed.map(({ i: _i, ...r }, n) => ({ ...r, heading: n && placed[n - 1].spot.key === r.spot.key ? null : r.spot.heading }) as unknown as T & { spot: Spot; heading: string | null })
}

// ── Questions ───────────────────────────────────────────────────────────────

/** gone: its step was done or deleted. soon: due or high priority, but its turn is later. project, task: no place yet */
export type Why = 'gone' | 'soon' | 'project' | 'task'
export interface Question { why: Why; kind: PlaceKind; id: string; title: string; ask: string; because: string }

const OPEN = ['backlog', 'in_progress', 'review']
const DAY = 86400e3
const SOON = 7

/** What the order can't settle by itself, most pressing first. `day` words a date */
export function questions(order: BoardOrder, items: OrderItem[], projects: Pick<Initiative, 'id' | 'title' | 'status'>[], spot: (i: OrderItem) => Spot, today: string, day: (d: string) => string): Question[] {
  if (!order.steps.some(s => s.state === 'now' || s.state === 'next')) return []
  const steps = new Map(order.steps.map(s => [s.id, s]))
  const inOrder = new Set(order.steps.flatMap(s => s.project ?? []))
  const open = items.filter(i => OPEN.includes(i.status))
  const said = new Map(order.places.map(p => [`${p.kind}:${p.ref}`, p]))
  const asked = new Set<string>()
  const out: Question[] = []
  const add = (q: Question) => { const k = `${q.kind}:${q.id}`; if (!asked.has(k)) { asked.add(k); out.push(q) } }

  for (const p of order.places) {
    if (p.place !== 'step') continue
    const step = p.step ? steps.get(p.step) : undefined
    if (step && step.state !== 'done' && step.state !== 'parked') continue
    if (p.kind === 'project' && inOrder.has(p.ref)) continue
    const title = p.kind === 'project' ? projects.find(x => x.id === p.ref && x.status === 'active')?.title : open.find(i => i.kind === p.kind && i.id === p.ref)?.title
    if (!title) continue
    const what = !step ? 'the step it was put with is gone' : `the step “${step.title ?? step.state}” is already ${step.state}`
    add({ why: 'gone', kind: p.kind, id: p.ref, title, ask: `Where does “${title}” go now? ${upper(what)}.`, because: what })
  }

  const limit = new Date(Date.parse(`${today}T12:00:00Z`) + SOON * DAY).toISOString().slice(0, 10)
  for (const i of [...open].sort(inSpot)) {
    if (i.parent || i.status === 'review' || said.has(`${i.kind}:${i.id}`)) continue
    const at = spot(i)
    // Someone already looked at its whole project, or its turn is now, next, or overdue underneath
    if (at.rank < (STATE_RANK.slipping + 1) * WIDTH || at.by) continue
    const late = !!i.due && i.due < today
    const because = i.due && i.due <= limit ? (late ? `it was due ${day(i.due)}` : `it’s due ${day(i.due)}`) : i.high ? 'it’s high priority' : null
    if (!because) continue
    add({ why: 'soon', kind: i.kind, id: i.id, title: i.title, because,
      ask: `Does “${i.title}” go first? ${upper(because)}, but ${at.key === 'outside' ? 'it isn’t in the order' : 'its step comes later'}.` })
  }

  for (const p of projects) {
    if (p.status !== 'active' || inOrder.has(p.id) || said.has(`project:${p.id}`)) continue
    const n = open.filter(i => !i.parent && i.project === p.id).length
    if (n) add({ why: 'project', kind: 'project', id: p.id, title: p.title, because: 'no step yet', ask: `Where does the project “${p.title}” stand in the order of events? It has ${n} open ${n === 1 ? 'task' : 'tasks'}.` })
  }
  for (const i of [...open].sort(inSpot)) {
    if (i.parent || i.project || said.has(`${i.kind}:${i.id}`)) continue
    add({ why: 'task', kind: i.kind, id: i.id, title: i.title, because: 'in no project', ask: `Which step does “${i.title}” help? It isn’t in a project.` })
  }
  return out
}

/** "Guests on Friday. Agreed together, noted by Ana on 29 Dec" */
export function placeWords(p: Place, day: string): string {
  const reason = p.reason.replace(/[.\s]+$/, '')
  if (p.agreed) return p.by ? `${reason}. Agreed together, noted by ${p.by} on ${day}` : `${reason}. Agreed together on ${day}`
  return p.by ? `${reason}. Decided by ${p.by} on ${day}` : `${reason}. This was decided on ${day}`
}
