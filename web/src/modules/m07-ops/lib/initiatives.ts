/**
 * Projects: the layer above tasks (Roux, 21 Dec 2026). On screen "project"; in the code and the database `initiative`,
 * because the `projects` table already holds the board's tasks (LEXICON.md).
 *
 * A project holds bigger tasks (projects.initiative_id) and tasks of their own (deliverables.initiative_id), from any
 * circle. A subtask has no project of its own: it follows its task.
 */
import type { Deliverable, Project } from '../types'

export type InitiativeStatus = 'planned' | 'active' | 'paused' | 'done'

export interface Initiative {
  id: string
  title: string
  description: string | null
  status: InitiativeStatus
  lead_user_id: string | null
  start_date: string | null
  target_date: string | null
  created_by: string | null
}

export type InitiativeOption = Pick<Initiative, 'id' | 'title' | 'status'>

/** Active first: the order of the Projects tab */
export const INITIATIVE_STATUSES: { key: InitiativeStatus; label: string }[] = [
  { key: 'active', label: 'Active' },
  { key: 'planned', label: 'Planned' },
  { key: 'paused', label: 'Paused' },
  { key: 'done', label: 'Done' },
]
export const initiativeHref = (id: string) => `/operations/projects/${id}`

type TaskRow = Pick<Project, 'id' | 'status' | 'circle' | 'deadline' | 'lead_user_id' | 'people' | 'initiative_id'>
type StepRow = Pick<Deliverable, 'id' | 'project_id' | 'status' | 'circle' | 'due_date' | 'due_time' | 'assignee_id' | 'people' | 'needs_review' | 'initiative_id'>

export interface InitiativeProgress {
  /** Cards on the board: bigger tasks and tasks of their own */
  tasks: number
  tasksDone: number
  /** What the bar counts: a bigger task's subtasks, or the task itself when it has none */
  steps: number
  stepsDone: number
  pct: number
  late: number
  /** Circles it runs across, in the order they're met */
  circles: string[]
  /** Everyone with something on it (ids), leads first */
  people: string[]
}

/** Late: past its day (or its time, when it has one) and still to do. The rule of core/lib/tasks isTaskOverdue. */
function isLate(date: string | null | undefined, time: string | null | undefined, status: string, now: Date) {
  if (!date || ['done', 'review', 'pending', 'later'].includes(status)) return false
  const [y, m, d] = date.split('-').map(Number)
  const [hh, mm] = (time ?? '24:00').split(':').map(Number)
  return new Date(y, m - 1, d, hh || 0, mm || 0) < now
}

/**
 * How far a project is. A bigger task counts by its subtasks, so a project of one task with 28 subtasks moves as they're
 * done; a bigger task that is Done counts as wholly done, whatever is left open under it. Drafts nobody confirmed yet
 * don't count.
 */
export function initiativeProgress(id: string, tasks: TaskRow[], steps: StepRow[], now = new Date()): InitiativeProgress {
  const mine = tasks.filter(t => t.initiative_id === id)
  const own = steps.filter(s => !s.project_id && s.initiative_id === id && !s.needs_review)
  const byTask = new Map<string, StepRow[]>(mine.map(t => [t.id, []]))
  for (const s of steps) if (s.project_id && !s.needs_review) byTask.get(s.project_id)?.push(s)

  let total = own.length
  let done = own.filter(s => s.status === 'done').length
  let late = own.filter(s => isLate(s.due_date, s.due_time, s.status, now)).length
  const circles = new Set<string>()
  const leads = new Set<string>()
  const others = new Set<string>()
  for (const t of mine) {
    const subs = byTask.get(t.id) ?? []
    total += subs.length || 1
    done += t.status === 'done' ? subs.length || 1 : subs.filter(s => s.status === 'done').length
    if (isLate(t.deadline, null, t.status, now)) late += 1
    if (t.status !== 'done') late += subs.filter(s => isLate(s.due_date, s.due_time, s.status, now)).length
    if (t.circle) circles.add(t.circle)
    if (t.lead_user_id) leads.add(t.lead_user_id)
    for (const p of t.people ?? []) others.add(p)
    for (const s of subs) { if (s.assignee_id) others.add(s.assignee_id); for (const p of s.people ?? []) others.add(p) }
  }
  for (const s of own) {
    if (s.circle) circles.add(s.circle)
    if (s.assignee_id) leads.add(s.assignee_id)
    for (const p of s.people ?? []) others.add(p)
  }
  return {
    tasks: mine.length + own.length,
    tasksDone: mine.filter(t => t.status === 'done').length + own.filter(s => s.status === 'done').length,
    steps: total, stepsDone: done,
    // 100% only when everything is done
    pct: total ? (done === total ? 100 : Math.min(99, Math.round((done / total) * 100))) : 0,
    late, circles: [...circles], people: [...new Set([...leads, ...others])],
  }
}

/** Past its target date and not done */
export function isPastTarget(i: Pick<Initiative, 'status' | 'target_date'>, now = new Date()) {
  return i.status !== 'done' && isLate(i.target_date, null, 'in_progress', now)
}

/** The database's rule (policies on public.initiatives), for what the page offers */
export const canStartInitiative = (role: string) => ['admin', 'circle_lead', 'project_lead'].includes(role)
export const canEditInitiative = (i: Pick<Initiative, 'created_by' | 'lead_user_id'>, userId: string | null, role: string) =>
  !!userId && (role === 'admin' || i.created_by === userId || i.lead_user_id === userId)
