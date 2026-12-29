/**
 * Scenarios (/order/scenarios; Roux, 29 Dec 2026):
 * the order of events with other people, another order or things supposed done, next to the real one. Pure functions, no
 * database: trying something out never changes the plan. Table: brain_scenarios. Tests: scenario.test.ts.
 */
import { shared, subjectsOfStep, subjectsOfWork, type Knows } from './arrivals.ts'
import { path, type Check, type Measure, type PathStep } from './lib.ts'
import { loads, type LeadOf, type Load, type Person, type Work, type World } from './who.ts'

/** Someone who isn't there yet: "a farm lead". Only to try with, it never reaches the plan */
export interface Extra { id: string; name: string; circle: string | null }
export interface Changes {
  /** `card-<id>` or `task-<id>`: who has it instead; null: nobody */
  owners: Record<string, string | null>
  /** Step: who leads it instead; null: nobody */
  leads: Record<string, string | null>
  /** The path in another order; null: as it is */
  order: string[] | null
  parked: Record<string, boolean>
  /** Checks supposed to be true, people supposed to be here or gone, and new people: only for trying out */
  done: string[]; here: string[]; away: string[]; extra: Extra[]
}
export interface Scenario { id: string; name: string; day: string | null; changes: Changes; created_by: string | null; updated_at: string; applied_at: string | null; applied_by: string | null; undone_at: string | null }
export const SCENARIO_COLUMNS = 'id, name, day, changes, created_by, updated_at, applied_at, applied_by, undone_at'
export const noChanges = (): Changes => ({ owners: {}, leads: {}, order: null, parked: {}, done: [], here: [], away: [], extra: [] })

const strings = (v: unknown): string[] => (Array.isArray(v) ? [...new Set(v.filter((x): x is string => typeof x === 'string'))] : [])
const map = <T,>(v: unknown, ok: (x: unknown) => x is T): Record<string, T> => (v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).filter((e): e is [string, T] => ok(e[1]))) : {})
const id = (x: unknown): x is string | null => x === null || typeof x === 'string'
/** What the database holds, kept to what we know */
export function readChanges(raw: unknown): Changes {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
  return {
    owners: map(r.owners, id), leads: map(r.leads, id), order: Array.isArray(r.order) ? strings(r.order) : null,
    parked: map(r.parked, (x): x is boolean => typeof x === 'boolean'), done: strings(r.done), here: strings(r.here), away: strings(r.away),
    extra: (Array.isArray(r.extra) ? r.extra : []).flatMap((e: Partial<Extra> | null) => (typeof e?.id === 'string' && typeof e.name === 'string' ? [{ id: e.id, name: e.name, circle: typeof e.circle === 'string' ? e.circle : null }] : [])),
  }
}

/** The order as one thing: what the page shows, and what a scenario starts from */
export interface Plan { steps: PathStep[]; work: Record<string, Work[]>; world: World; lead: Record<string, string | null> }
export const keyOf = (x: Work) => `${x.kind}-${x.id}`
export const leadIn = (p: Plan): LeadOf => s => p.lead[s.id] ?? null

/** The plan with the changes made */
export function play(plan: Plan, c: Changes, measures: Measure[]): Plan {
  const supposed = new Set(c.done)
  const at = new Map((c.order ?? []).map((x, i) => [x, i]))
  // A step added after the scenario was made comes after the ones it knows
  const n = c.order?.length ?? 0
  const steps = plan.steps.map((s, i) => ({ ...s, parked: c.parked[s.id] ?? s.parked, sort: c.order && s.layer === 'path' ? at.get(s.id) ?? n + i : s.sort }))
  const checks: Check[] = plan.steps.flatMap(s => s.checks.map(k => (supposed.has(k.id) ? { ...k, measure: null, target: null, done_at: k.done_at ?? 'supposed' } : k)))
  const gone = new Set(c.away)
  const people: Person[] = [...plan.world.people, ...c.extra.map(({ id, name }) => ({ id, name }))]
  const world: World = {
    ...plan.world, people,
    here: [...new Set([...plan.world.here, ...c.here, ...c.extra.map(e => e.id)])].filter(x => !gone.has(x)),
    remote: plan.world.remote.filter(x => !gone.has(x)),
    circles: plan.world.circles.map(t => ({ ...t, people: [...t.people, ...c.extra.filter(e => e.circle === t.key).map(e => e.id)] })),
  }
  const known = new Set(people.map(p => p.id))
  // Someone taken out of the scenario again leaves nobody behind
  const who = (x: string | null) => (x && known.has(x) ? x : null)
  const work = Object.fromEntries(Object.entries(plan.work).map(([p, list]) => [p, list.map(x => {
    const k = keyOf(x)
    if (!(k in c.owners)) return x
    const owner = who(c.owners[k])
    return { ...x, ownerId: owner, ownerName: null, others: x.others.filter(o => o !== owner) }
  })]))
  const lead = Object.fromEntries(plan.steps.map(s => [s.id, s.id in c.leads ? who(c.leads[s.id]) : plan.lead[s.id] ?? null]))
  return { steps: path(steps, checks, new Map(measures.map(m => [m.key, m]))), work, world, lead }
}

/** lead: nobody leads it. nobody: nobody has it. gone: whoever has it isn't here that day, and their role needs them here */
export type StuckKind = 'lead' | 'nobody' | 'gone'
export interface Stuck { key: string; kind: StuckKind; step: PathStep; work: Work | null; who: string | null; front: boolean }
const ACTIVE = ['now', 'next', 'slipping', 'running', 'later']

/** What can't move as things stand, in the order it would hold us up */
export function stuck(p: Plan): Stuck[] {
  const around = new Set([...p.world.here, ...p.world.remote])
  const taken = new Set<string>()
  return p.steps.filter(s => ACTIVE.includes(s.state) && s.layer !== 'goal').sort((a, b) => ACTIVE.indexOf(a.state) - ACTIVE.indexOf(b.state)).flatMap(step => {
    const front = step.state === 'now' || step.state === 'next'
    const lead = p.lead[step.id] ?? null
    const out: Stuck[] = []
    if (!lead) out.push({ key: `lead-${step.id}`, kind: 'lead', step, work: null, who: null, front })
    else if (!around.has(lead)) out.push({ key: `lead-${step.id}`, kind: 'gone', step, work: null, who: lead, front })
    for (const x of step.initiative_id ? p.work[step.initiative_id] ?? [] : []) {
      if (taken.has(keyOf(x))) continue
      taken.add(keyOf(x))
      const on = [x.ownerId, ...x.others].filter((o): o is string => !!o)
      if (!on.length && !x.ownerName) out.push({ key: keyOf(x), kind: 'nobody', step, work: x, who: null, front })
      else if (on.length && !on.some(o => around.has(o))) out.push({ key: keyOf(x), kind: 'gone', step, work: x, who: on[0], front })
    }
    return out
  })
}

export interface Numbers { now: string | null; next: string | null; stuckFront: number; stuckAll: number; noLead: number; most: { name: string; n: number } | null; idle: number }
export function numbers(p: Plan): Numbers {
  const s = stuck(p), all = everyone(p), top = [...all].sort((a, b) => b.now + b.later - a.now - a.later)[0]
  const here = new Set(p.world.here)
  const title = (state: string) => p.steps.find(x => x.state === state)?.title ?? null
  return {
    now: title('now'), next: title('next'), stuckFront: s.filter(x => x.front).length, stuckAll: s.length, noLead: s.filter(x => x.kind === 'lead').length,
    most: top && top.now + top.later ? { name: top.name, n: top.now + top.later } : null,
    idle: all.filter(l => here.has(l.id) && !l.now && !l.later && !l.leads).length,
  }
}
const everyone = (p: Plan): Load[] => loads(p.world.people.map(x => x.id), p.world.people, p.steps, p.work, leadIn(p))

export interface Idea { key: string; stuck: Stuck; to: Person; why: string }
/**
 * Who could take what is stuck: someone here with a reason to (in that circle, already on that step, or it's what their
 * application or profile says), the one with the least to do now. Nobody fits: no idea, never a random name. Each idea
 * counts for the next, so it spreads. `coming`: who the scenario asks about, so what fits them goes to them first
 */
export function ideas(p: Plan, limit = 12, known?: Map<string, Knows>, coming: Set<string> = new Set()): Idea[] {
  const busy = new Map(everyone(p).map(l => [l.id, l.now * 2 + l.later]))
  const here = p.world.here.flatMap(x => p.world.people.find(q => q.id === x) ?? [])
  const pick = (from: { q: Person; why: string }[]) => from.sort((a, b) => (busy.get(a.q.id) ?? 0) - (busy.get(b.q.id) ?? 0) || a.q.name.localeCompare(b.q.name))[0]
  const can = (about: string[]) => (known ? here.flatMap(q => { const hit = shared(known.get(q.id), about); return hit ? [{ q, why: `Their application or profile says “${hit.word}”` }] : [] }) : [])
  const out: Idea[] = []
  for (const s of stuck(p)) {
    if (out.length >= limit) break
    const list = s.step.initiative_id ? p.work[s.step.initiative_id] ?? [] : []
    const on = (q: Person) => list.filter(x => x.ownerId === q.id || x.others.includes(q.id)).length
    let best: { q: Person; why: string } | undefined
    if (s.work) {
      const circle = p.world.circles.find(t => t.key === s.work!.circle)
      const inIt = here.filter(q => circle?.people.includes(q.id)).map(q => ({ q, why: `Is in the circle ${circle!.name}` }))
      best = pick([...inIt, ...can(subjectsOfWork(s.work))].filter(x => coming.has(x.q.id)))
        ?? pick(inIt)
        ?? pick(here.filter(q => on(q) > 0 || p.lead[s.step.id] === q.id).map(q => ({ q, why: 'Is already on this step' })))
        ?? pick(can(subjectsOfWork(s.work)))
    } else {
      // Who does most of the step knows it best
      const most = Math.max(0, ...here.map(on))
      if (most) best = pick(here.filter(q => on(q) === most).map(q => ({ q, why: `Has ${most} of its tasks` })))
      // "A farm lead", made up for the scenario, may lead: a real person isn't put forward for that by a word they wrote
      best ??= pick(can(subjectsOfStep(s.step)).filter(x => x.q.id.startsWith('x-')))
    }
    if (!best) continue
    out.push({ key: s.key, stuck: s, to: best.q, why: best.why })
    busy.set(best.q.id, (busy.get(best.q.id) ?? 0) + (s.front ? 2 : 1))
  }
  return out
}
export const take = (c: Changes, i: Idea): Changes => (i.stuck.work ? { ...c, owners: { ...c.owners, [i.key]: i.to.id } } : { ...c, leads: { ...c.leads, [i.stuck.step.id]: i.to.id } })

/** What a scenario does to the plan, for the sentences on top: what comes first, what gets stuck by it, what comes loose */
export interface Effect { now: { was: string | null; is: string | null } | null; next: { was: string | null; is: string | null } | null; held: Stuck[]; loose: Stuck[]; before: Stuck[] }
export function effect(plan: Plan, played: Plan): Effect {
  const a = stuck(plan), b = stuck(played), was = new Map(a.map(s => [s.key, s])), is = new Set(b.map(s => s.key))
  const title = (p: Plan, state: string) => p.steps.find(x => x.state === state)?.title ?? null
  const change = (state: string) => (title(plan, state) === title(played, state) ? null : { was: title(plan, state), is: title(played, state) })
  // What was stuck in a step that's finished or parked now didn't come loose: it's simply gone
  // Something nobody had that now sits with someone who isn't there is a new problem too
  const fresh = (s: Stuck) => { const w = was.get(s.key); return !w || w.kind !== s.kind || w.who !== s.who }
  return { now: change('now'), next: change('next'), held: b.filter(fresh), before: b.filter(s => !fresh(s)), loose: a.filter(s => !is.has(s.key) && ACTIVE.includes(played.steps.find(x => x.id === s.step.id)?.state ?? 'done')) }
}

/** What would be done, all at once, if a step were finished */
export const finishing = (s: PathStep) => s.checks.filter(k => !k.met).map(k => k.id)
/** A step before all the others */
export const first = (steps: Pick<PathStep, 'id' | 'layer'>[], step: string) => [step, ...steps.filter(s => s.layer === 'path' && s.id !== step).map(s => s.id)]

export interface Line { key: string; text: string; /** Goes into the plan when it's made the plan */ real: boolean; undo: (c: Changes) => Changes }
const without = <T,>(o: Record<string, T>, k: string) => Object.fromEntries(Object.entries(o).filter(([x]) => x !== k))
/** What the scenario changes, in words. What the plan already says isn't a change any more */
export function lines(plan: Plan, c: Changes): Line[] {
  const extra = new Set(c.extra.map(e => e.id))
  const name = (x: string | null) => (x ? c.extra.find(e => e.id === x)?.name ?? plan.world.people.find(p => p.id === x)?.name ?? 'someone who left' : null)
  const out: Line[] = []
  const all = new Map(Object.values(plan.work).flat().map(x => [keyOf(x), x]))
  for (const s of plan.steps) if (s.id in c.leads && c.leads[s.id] !== (plan.lead[s.id] ?? null)) {
    const to = c.leads[s.id]
    out.push({ key: `lead-${s.id}`, text: to ? `“${s.title}” will be led by ${name(to)}` : `Nobody leads “${s.title}”`, real: !to || !extra.has(to), undo: x => ({ ...x, leads: without(x.leads, s.id) }) })
  }
  for (const [k, to] of Object.entries(c.owners)) {
    const x = all.get(k)
    if (!x || (x.ownerId === to && (to || !x.ownerName))) continue
    const from = name(x.ownerId) ?? x.ownerName
    out.push({ key: k, text: to ? (from ? `“${x.title}” goes from ${from} to ${name(to)}` : `“${x.title}” will be done by ${name(to)}`) : `Nobody has “${x.title}” any more`, real: !to || !extra.has(to), undo: y => ({ ...y, owners: without(y.owners, k) }) })
  }
  const now = plan.steps.filter(s => s.layer === 'path').map(s => s.id)
  if (c.order && c.order.filter(x => now.includes(x)).join() !== now.filter(x => c.order!.includes(x)).join()) out.push({ key: 'order', text: 'The steps in another order', real: true, undo: x => ({ ...x, order: null }) })
  for (const s of plan.steps) if (s.id in c.parked && c.parked[s.id] !== s.parked) out.push({ key: `park-${s.id}`, text: c.parked[s.id] ? `“${s.title}” is parked for now` : `“${s.title}” isn’t parked any more`, real: true, undo: x => ({ ...x, parked: without(x.parked, s.id) }) })
  for (const k of plan.steps.flatMap(s => s.checks)) if (c.done.includes(k.id) && !k.met) out.push({ key: `done-${k.id}`, text: `Suppose “${k.label}” is true`, real: false, undo: x => ({ ...x, done: x.done.filter(y => y !== k.id) }) })
  for (const p of c.here) if (!plan.world.here.includes(p)) out.push({ key: `here-${p}`, text: `${name(p)} is here as well`, real: false, undo: x => ({ ...x, here: x.here.filter(y => y !== p) }) })
  for (const p of c.away) out.push({ key: `away-${p}`, text: `${name(p)} isn’t here that day`, real: false, undo: x => ({ ...x, away: x.away.filter(y => y !== p) }) })
  for (const e of c.extra) out.push({ key: e.id, text: `Someone new: ${e.name}`, real: false, undo: x => dropExtra(x, e.id) })
  return out
}
/** Someone new goes again, and what they had is as it was in the plan */
export function dropExtra(c: Changes, gone: string): Changes {
  const keep = (o: Record<string, string | null>) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== gone))
  return { ...c, extra: c.extra.filter(e => e.id !== gone), owners: keep(c.owners), leads: keep(c.leads) }
}
/** One step earlier or later on the path */
export function moved(steps: Pick<PathStep, 'id' | 'layer'>[], step: string, by: number): string[] {
  const ids = steps.filter(s => s.layer === 'path').map(s => s.id), i = ids.indexOf(step), j = i + by
  if (i < 0 || j < 0 || j >= ids.length) return ids
  ;[ids[i], ids[j]] = [ids[j], ids[i]]
  return ids
}
