import { redirect } from 'next/navigation'
import { EmptyState, PageHeader } from '@/core/components/v4'
import { pickable, teamUser } from '@/modules/year/gate'
import { CHECK_COLUMNS, NOTE_COLUMNS, path, SIGNAL_COLUMNS, STEP_COLUMNS, type Check, type Measure, type Note, type Signal, type Step } from '@/modules/brain/lib'
import {
  CHOICE_COLUMNS, opportunities, SESSION_COLUMNS, stepTasks, VIEW_COLUMNS,
  type BoardProject, type BoardTask, type Chosen, type Session, type View,
} from '@/modules/brain/session'
import SessionClient from '@/modules/brain/SessionClient'

export const metadata = { title: 'Session' }
export const dynamic = 'force-dynamic'

type Row = { id: string; title: string; status: string; initiative_id: string | null; updated_at: string | null }
type CardRow = Row & { deadline: string | null; lead_user_id: string | null; is_chores: boolean }
type TaskRow = Row & { due_date: string | null; assignee_id: string | null; assignee_name: string | null; priority: string }

/** The team shapes the order of events together, on one screen (team only) */
export default async function BrainSessionPage() {
  const who = await teamUser()
  if (who === 'signed-out') redirect('/auth/login?next=/order/session')
  if (who === 'not-team') redirect('/dashboard')
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: process.env.COMMUNITY_TIME_ZONE || 'America/Costa_Rica' }).format(new Date())
  const [sessions, steps, checks, now, signals, notes, projects, people, cards, tasks, views, chosen] = await Promise.all([
    who.db.from('brain_sessions').select(SESSION_COLUMNS).order('started_at', { ascending: false }).limit(1),
    who.db.from('brain_steps').select(STEP_COLUMNS),
    who.db.from('brain_checks').select(CHECK_COLUMNS),
    who.db.rpc('brain_now'),
    who.db.from('brain_signals').select(SIGNAL_COLUMNS).eq('status', 'open').order('created_at', { ascending: false }).limit(100),
    who.db.from('brain_notes').select(NOTE_COLUMNS).eq('status', 'kept').in('kind', ['idea', 'risk', 'question']).order('created_at', { ascending: false }).limit(300),
    who.db.from('initiatives').select('id, title, description, status, lead_user_id').order('title'),
    pickable(who.db),
    who.db.from('projects').select('id, title, status, initiative_id, updated_at, deadline, lead_user_id, is_chores').neq('status', 'done'),
    // Subtasks follow their task, and drafts wait for whoever they're for
    who.db.from('deliverables').select('id, title, status, initiative_id, updated_at, due_date, assignee_id, assignee_name, priority').is('project_id', null).eq('needs_review', false).neq('status', 'done').order('created_at').limit(1000),
    who.db.from('brain_views').select(VIEW_COLUMNS).order('created_at').limit(1000),
    who.db.from('brain_choices').select(CHOICE_COLUMNS).is('undone_at', null).order('decided_at', { ascending: false }).limit(1000),
  ])
  if (sessions.error || steps.error) {
    return (
      <div className="v4-page">
        <PageHeader title="Session" back={{ href: '/order', label: 'Order of events' }} />
        <EmptyState icon="sprout" title="Sessions aren’t set up yet" text="Their database file still has to be run: 20270303900000_protopia_brain_sessions.sql." />
      </div>
    )
  }
  const name = (id: string | null) => people.find(p => p.id === id)?.name ?? null
  const values = new Map(((now.data ?? []) as Measure[]).map(m => [m.key, { ...m, value: m.value == null ? null : Number(m.value) }]))
  const order = path((steps.data ?? []) as Step[], ((checks.data ?? []) as Check[]).map(c => ({ ...c, target: c.target == null ? null : Number(c.target) })), values)
  const board: BoardTask[] = [
    ...((cards.data ?? []) as CardRow[]).filter(t => !t.is_chores).map(t => ({
      kind: 'card' as const, id: t.id, title: t.title, status: t.status, project: t.initiative_id, due: t.deadline, owner: name(t.lead_user_id), ownerId: t.lead_user_id, high: false, changed: t.updated_at,
    })),
    ...((tasks.data ?? []) as TaskRow[]).map(t => ({
      kind: 'task' as const, id: t.id, title: t.title, status: t.status, project: t.initiative_id, due: t.due_date, owner: name(t.assignee_id) ?? t.assignee_name, ownerId: t.assignee_id, high: t.priority === 'high', changed: t.updated_at,
    })),
  ]
  const last = ((sessions.data ?? []) as Session[])[0] ?? null
  const all = (chosen.data ?? []) as Chosen[]
  const front = order.filter(s => s.state === 'now' || s.state === 'next')
  return (
    <SessionClient me={who.id} people={people} last={last}
      front={front.map(step => ({ step, tasks: stepTasks(step.initiative_id, board, today) }))}
      list={opportunities({ signals: (signals.data ?? []) as Signal[], notes: (notes.data ?? []) as Note[], projects: (projects.data ?? []) as BoardProject[], tasks: board, steps: order, chosen: all })}
      views={(views.data ?? []) as View[]} chosen={last ? all.filter(c => c.session_id === last.id) : []} />
  )
}
