/**
 * The living brain (/brain; Roux, 22 Dec 2026). Pure functions, no database.
 * Tables: brain_* (instance/migrations/20270217900000_protopia_living_brain.sql).
 */
export type NoteKind = 'told' | 'fact' | 'decision' | 'lesson' | 'risk' | 'idea' | 'question'
export type SortedKind = Exclude<NoteKind, 'told'>
export type Op = '>=' | '<='
/** path: one step after another; base: what always has to hold underneath; goal: where the path leads */
export type Layer = 'path' | 'base' | 'goal'
/** do: what gets the step going; result: what it should change, followed from then on */
export type CheckKind = 'do' | 'result'

export interface Check { id: string; step_id: string; label: string; measure: string | null; op: Op; target: number | null; done_at: string | null; sort: number; kind: CheckKind }
export interface Step {
  id: string; sort: number; layer: Layer; effort: string | null; title: string; why: string | null; unlocks: string | null
  lead_id: string | null; initiative_id: string | null; parked: boolean
}
export interface Measure { key: string; label: string; unit: string; hint: string | null; better: 'up' | 'down'; link: string | null; value: number | null; before: number | null; before_day: string | null }
export type Action =
  | { kind: 'task'; title: string; notes?: string; circle?: string; project?: string }
  | { kind: 'duty'; title: string; circle?: string; times?: string; days?: number[]; per_day?: number; skills?: string[] }
  | { kind: 'step'; title: string; why?: string }
  | { kind: 'note'; body: string; note_kind?: SortedKind }
  | { kind: 'link'; href: string; label?: string }
export interface Signal {
  id: string; source: 'rule' | 'ai' | 'talk'; title: string; why: string | null; action: Action; status: 'open' | 'yes' | 'no' | 'cleared'
  created_at: string; decided_at: string | null; decided_by: string | null; made_table: string | null; made_id: string | null
}
export interface Note { id: string; body: string; kind: NoteKind; source: 'person' | 'talk' | 'meeting' | 'brain'; sorted_at: string | null; created_at: string; created_by: string | null }
export interface Rule {
  key: string; measure: string; op: Op; threshold: number; title: string; is_on: boolean
  said_yes: number; said_no: number; quiet_until: string | null
}

export const STEP_COLUMNS = 'id, sort, layer, effort, title, why, unlocks, lead_id, initiative_id, parked'
export const CHECK_COLUMNS = 'id, step_id, label, measure, op, target, done_at, sort, kind'
export const SIGNAL_COLUMNS = 'id, source, title, why, action, status, created_at, decided_at, decided_by, made_table, made_id'
export const NOTE_COLUMNS = 'id, body, kind, source, sorted_at, created_at, created_by'
export const RULE_COLUMNS = 'key, measure, op, threshold, title, is_on, said_yes, said_no, quiet_until'

export const SORTED_KINDS: SortedKind[] = ['fact', 'decision', 'lesson', 'risk', 'idea', 'question']
export const KIND_LABEL: Record<NoteKind, string> = { told: 'Not sorted', fact: 'Fact', decision: 'Decision', lesson: 'Lesson', risk: 'Risk', idea: 'Idea', question: 'Question' }
export const KINDS_LABEL: Record<SortedKind, string> = { fact: 'Facts', decision: 'Decisions', lesson: 'Lessons', risk: 'Risks', idea: 'Ideas', question: 'Questions' }

/** "62%", "45 min", "1,200 USD", "7" */
export const withUnit = (n: number, unit: string) => `${new Intl.NumberFormat('en-GB', { maximumFractionDigits: 1 }).format(n)}${unit === '%' ? '%' : unit ? ` ${unit}` : ''}`

/** Is this true now? A number that can't be read is never counted as true */
export function met(c: Pick<Check, 'measure' | 'op' | 'target' | 'done_at'>, values: Map<string, Measure>): boolean {
  if (!c.measure) return !!c.done_at
  const v = values.get(c.measure)?.value
  if (v == null || c.target == null) return false
  return c.op === '>=' ? v >= c.target : v <= c.target
}

export type StepState = 'done' | 'running' | 'now' | 'next' | 'later' | 'parked' | 'holds' | 'slipping'
export type PathCheck = Check & { met: boolean }
export interface PathStep extends Step { state: StepState; checks: PathCheck[]; left: number }
export const STATE_LABEL: Record<StepState, string> = {
  done: 'Done', running: 'Going, being measured', now: 'Now', next: 'Next', later: 'Later', parked: 'Parked', holds: 'Holding', slipping: 'Needs attention',
}

/**
 * The order of events, then the layer underneath and the goal. A step is under way once everything to do is true: that
 * unlocks the one after it, while its results are still being followed ("running"). "now" is the first step that isn't
 * under way, "next" the one after it. Everything is read again each time, so a step that slips comes back by itself.
 * A step with nothing to check can't be under way.
 */
export function path(steps: Step[], checks: Check[], values: Map<string, Measure>): PathStep[] {
  let ahead = 0
  const order: Record<Layer, number> = { path: 0, goal: 1, base: 2 }
  return [...steps].sort((a, b) => order[a.layer] - order[b.layer] || a.sort - b.sort || a.title.localeCompare(b.title)).map(s => {
    const mine = checks.filter(c => c.step_id === s.id).sort((a, b) => a.sort - b.sort).map(c => ({ ...c, met: met(c, values) }))
    const left = mine.filter(c => !c.met).length
    const all = mine.length > 0 && left === 0
    const toDo = mine.some(c => c.kind === 'do') ? mine.filter(c => c.kind === 'do') : mine
    let state: StepState
    if (s.parked) state = 'parked'
    else if (s.layer === 'base') state = all ? 'holds' : 'slipping'
    else if (all) state = 'done'
    else if (s.layer === 'goal') state = 'later'
    else if (toDo.length && toDo.every(c => c.met)) state = 'running'
    else state = (['now', 'next'] as const)[ahead++] ?? 'later'
    return { ...s, checks: mine, left, state }
  })
}

/** How close a number is to what's wanted, 0 to 100; null when a bar would say nothing (lower is better, no number) */
export function reach(c: Pick<Check, 'measure' | 'op' | 'target'>, values: Map<string, Measure>): number | null {
  const v = c.measure ? values.get(c.measure)?.value : null
  if (v == null || c.op !== '>=' || !c.target || c.target < 2) return null
  return Math.max(0, Math.min(100, Math.round((100 * v) / c.target)))
}

/** The work behind a step: its project in Operations */
export interface StepWork { title: string; lead: string | null; until: string | null; done: number; total: number; next: { id: string; title: string; who: string | null; href: string }[] }

/** Which way a number went since a week ago, in words; null when there is nothing to compare or it's the same */
export function change(m: Measure): { text: string; good: boolean } | null {
  if (m.value == null || m.before == null || m.value === m.before) return null
  const up = m.value > m.before
  return { text: `${up ? 'Up' : 'Down'} from ${withUnit(m.before, m.unit)}`, good: up === (m.better === 'up') }
}

const clean = (v: unknown, max: number) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '')

export interface Sorted { notes: { kind: SortedKind; body: string }[]; proposals: { title: string; why: string; action: Action }[] }

/** What the AI answered, kept to what the database takes: unknown kinds, circles and actions are left out */
export function readSorted(raw: unknown, circles: string[], limit = { notes: 12, proposals: 4 }): Sorted {
  const r = (raw && typeof raw === 'object' ? raw : {}) as { notes?: unknown; proposals?: unknown }
  const notes = (Array.isArray(r.notes) ? r.notes : []).flatMap((n: Record<string, unknown> | null) => {
    const kind = n?.kind as SortedKind, body = clean(n?.body, 600)
    return SORTED_KINDS.includes(kind) && body ? [{ kind, body }] : []
  }).slice(0, limit.notes)
  const proposals = (Array.isArray(r.proposals) ? r.proposals : []).flatMap((p: Record<string, unknown> | null): Sorted['proposals'] => {
    const title = clean(p?.title, 200), why = clean(p?.why, 600)
    if (!title) return []
    const circle = circles.includes(String(p?.circle)) ? { circle: String(p?.circle) } : {}
    if (p?.kind === 'task') return [{ title, why, action: { kind: 'task' as const, title, ...(clean(p.notes, 1000) ? { notes: clean(p.notes, 1000) } : {}), ...circle } }]
    if (p?.kind === 'step') return [{ title, why, action: { kind: 'step' as const, title: title.slice(0, 120), why } }]
    return []
  }).slice(0, limit.proposals)
  return { notes, proposals }
}

/** The page as a note for the community's second brain, leads only. No names, and no numbers that only admins see */
export function brainNote(steps: PathStep[], measures: Measure[], notes: Note[], day: string, url: string, decided: string[] = []): string {
  const values = new Map(measures.map(m => [m.key, m]))
  const lines = steps.flatMap((s, i) => [
    `### ${s.layer === 'path' ? `${i + 1}. ` : s.layer === 'goal' ? 'Where it leads: ' : 'Always: '}${s.title} (${STATE_LABEL[s.state]})`, ...(s.why ? [s.why] : []),
    ...s.checks.map(c => `- [${c.met ? 'x' : ' '}] ${c.label}${c.measure && values.get(c.measure)?.value != null ? `: ${withUnit(values.get(c.measure)!.value!, values.get(c.measure)!.unit)} now` : ''}`), '',
  ])
  const known = SORTED_KINDS.flatMap(k => {
    const mine = notes.filter(n => n.kind === k)
    return mine.length ? [`## ${KINDS_LABEL[k]}`, ...mine.map(n => `- ${n.body.replace(/\s+/g, ' ')}`), ''] : []
  })
  return ['---', 'title: "The living brain"', `date: ${day}`, 'visibility: leads', 'source: portal', `link: ${url}`, '---', '',
    'Written by the portal every day. Change it there, not here.', '', '## The order of events', '', ...lines,
    ...(decided.length ? ['## Decided together lately', ...decided.map(d => `- ${d.replace(/\s+/g, ' ')}`), ''] : []),
    '## The numbers', ...measures.filter(m => m.value != null).map(m => `- ${m.label}: ${withUnit(m.value!, m.unit)}`), '', ...known].join('\n')
}
