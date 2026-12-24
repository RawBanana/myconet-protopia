/**
 * A session (/order/session): the team goes through what isn't in the order of events yet and gives each thing a place.
 * Pure functions, no database. Tables: brain_sessions, brain_views, brain_choices
 * (instance/migrations/20270303900000_protopia_brain_sessions.sql).
 */
import { KIND_LABEL, type Note, type PathStep, type Signal } from './lib.ts'

export type OppKind = 'signal' | 'note' | 'project' | 'card' | 'task'
export type Choice = 'now' | 'next' | 'later' | 'drop'
export type FinalSay = 'lead' | 'person' | 'together'
export interface Session { id: string; started_at: string; ended_at: string | null; present: string[]; final_say: FinalSay; final_person: string | null }
export interface View { id: string; kind: OppKind; ref_id: string; person_id: string | null; body: string; created_at: string; created_by: string | null }
export interface Chosen {
  id: string; session_id: string; kind: OppKind | 'step'; ref_id: string; title: string; choice: Choice | 'lead'; step_title: string | null
  owner_id: string | null; called_by: string | null; made_table: string | null; decided_at: string; decided_by: string | null
}
export const SESSION_COLUMNS = 'id, started_at, ended_at, present, final_say, final_person'
export const VIEW_COLUMNS = 'id, kind, ref_id, person_id, body, created_at, created_by'
export const CHOICE_COLUMNS = 'id, session_id, kind, ref_id, title, choice, step_title, owner_id, called_by, made_table, decided_at, decided_by'

/** A task on the board: a card (projects) or a task of its own (deliverables) */
export interface BoardTask {
  kind: 'card' | 'task'; id: string; title: string; status: string; project: string | null; due: string | null; owner: string | null; ownerId: string | null
  high: boolean; changed: string | null
}
export interface BoardProject { id: string; title: string; description: string | null; status: string; lead_user_id: string | null }

export type Group = 'proposals' | 'ideas' | 'projects' | 'tasks'
export const GROUP_LABEL: Record<Group, string> = { proposals: 'What the brain proposes', ideas: 'Ideas, risks and questions', projects: 'Projects outside the order', tasks: 'Tasks outside the order' }
export interface Opportunity {
  kind: OppKind; id: string; group: Group; title: string; detail: string | null; tag: string; ownerId: string | null
  /** step: becomes a step of its own. task: goes into a step. either: people choose. yesno: a crew, a link, something to remember */
  size: 'step' | 'task' | 'either' | 'yesno'
}

const DAY = 86400e3
/** "Later" brings an idea or a proposal back after four weeks. A task or project set to later has its place already */
export const BACK_AFTER_DAYS = 28

/** What nobody has given a place yet, in the order a session goes through it */
export function opportunities(x: { signals: Signal[]; notes: Note[]; projects: BoardProject[]; tasks: BoardTask[]; steps: PathStep[]; chosen: Chosen[] }, now = new Date()): Opportunity[] {
  const placed = new Set(x.chosen.filter(c => c.choice !== 'later' || now.getTime() - Date.parse(c.decided_at) < BACK_AFTER_DAYS * DAY).map(c => c.ref_id))
  const inOrder = new Set(x.steps.flatMap(s => s.initiative_id ?? []))
  const open = (t: BoardTask) => t.status !== 'done' && t.status !== 'later' && t.status !== 'paused'
  const all: Opportunity[] = [
    ...x.signals.filter(g => g.status === 'open').map((g): Opportunity => ({
      kind: 'signal', id: g.id, group: 'proposals', title: g.title, detail: g.why, ownerId: null,
      size: g.action.kind === 'step' ? 'step' : g.action.kind === 'task' ? 'task' : 'yesno',
      tag: { task: 'New task', step: 'New step', duty: 'New crew', note: 'To remember', link: 'To look at' }[g.action.kind],
    })),
    ...x.notes.filter(n => n.kind === 'idea' || n.kind === 'risk' || n.kind === 'question').map((n): Opportunity => ({
      kind: 'note', id: n.id, group: 'ideas', title: n.body, detail: null, ownerId: null, size: 'either', tag: KIND_LABEL[n.kind],
    })),
    ...x.projects.filter(p => !inOrder.has(p.id) && (p.status === 'active' || p.status === 'planned')).map((p): Opportunity => {
      const mine = x.tasks.filter(t => t.project === p.id && open(t)).length
      return { kind: 'project', id: p.id, group: 'projects', title: p.title, detail: p.description, ownerId: p.lead_user_id, size: 'step', tag: mine ? `Project, ${mine} open ${mine === 1 ? 'task' : 'tasks'}` : 'Project' }
    }),
    ...x.tasks.filter(t => !t.project && open(t))
      .sort((a, b) => Number(b.high) - Number(a.high) || (a.due ?? '9').localeCompare(b.due ?? '9') || a.title.localeCompare(b.title))
      .map((t): Opportunity => ({ kind: t.kind, id: t.id, group: 'tasks', title: t.title, detail: null, ownerId: t.ownerId, size: 'task', tag: t.status === 'in_progress' ? 'Task, in progress' : 'Task' })),
  ]
  return all.filter(o => !placed.has(o.id))
}

export type Trouble = 'late' | 'still' | 'nobody'
export const TROUBLE_LABEL: Record<Trouble, string> = { late: 'Late', still: 'No change for two weeks', nobody: 'Nobody yet' }

/** What holds a step up: open tasks that are late, haven't moved, or have nobody. The rest of its open tasks come after */
export function stepTasks(project: string | null, tasks: BoardTask[], today: string, now = new Date()): (BoardTask & { trouble: Trouble | null })[] {
  if (!project) return []
  const rank = { late: 0, still: 1, nobody: 2 }
  return tasks.filter(t => t.project === project && t.status !== 'done' && t.status !== 'later').map(t => ({
    ...t,
    trouble: t.due && t.due < today && t.status !== 'review' ? 'late' as const
      : t.status === 'in_progress' && t.changed && now.getTime() - Date.parse(t.changed) > 14 * DAY ? 'still' as const
        : !t.owner ? 'nobody' as const : null,
  })).sort((a, b) => (a.trouble ? rank[a.trouble] : 9) - (b.trouble ? rank[b.trouble] : 9) || (a.due ?? '9').localeCompare(b.due ?? '9'))
}

/** What a choice did, in words. No names, so the second brain can keep it too */
export function choiceWords(c: Pick<Chosen, 'kind' | 'choice' | 'step_title' | 'made_table' | 'owner_id'>): string {
  if (c.choice === 'lead') return c.owner_id ? 'Has a lead' : 'No lead for now'
  if (c.choice === 'drop') return c.kind === 'project' ? 'Dropped: the project is paused' : c.kind === 'card' || c.kind === 'task' ? 'Dropped: moved to Later on the board' : 'Dropped'
  if (c.made_table === 'brain_steps') return { now: 'A new step, what we do now', next: 'A new step, right after the current one', later: 'A new step, at the end' }[c.choice]
  if (c.choice === 'later') return c.kind === 'card' || c.kind === 'task' || c.made_table === 'deliverables' ? 'Later: moved to Later on the board' : 'Later: comes back in four weeks'
  if (c.made_table === 'schedule_duties') return 'Yes: added to the schedule'
  return c.step_title ? `${c.choice === 'now' ? 'Now' : 'Next'}, in “${c.step_title}”` : 'Yes'
}
