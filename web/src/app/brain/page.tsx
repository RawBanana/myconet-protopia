import { redirect } from 'next/navigation'
import { EmptyState, PageHeader } from '@/core/components/v4'
import { pickable, teamUser } from '@/modules/year/gate'
import {
  CHECK_COLUMNS, NOTE_COLUMNS, path, RULE_COLUMNS, SIGNAL_COLUMNS, STEP_COLUMNS,
  type Check, type Measure, type Note, type Rule, type Signal, type Step, type StepWork,
} from '@/modules/brain/lib'
import BrainClient, { type Dated } from '@/modules/brain/BrainClient'
import { CHOICE_COLUMNS, SESSION_COLUMNS, type Chosen, type Session } from '@/modules/brain/session'
import { initiativeProgress } from '@/modules/m07-ops/lib/initiatives'

export const metadata = { title: 'Living brain' }
export const dynamic = 'force-dynamic'

type Card = Parameters<typeof initiativeProgress>[1][number] & { title: string }
type Row = Parameters<typeof initiativeProgress>[2][number] & { title: string; assignee_name: string | null }

/** The order of events towards the vision, what the brain noticed, and what it knows (team only) */
export default async function BrainPage() {
  const who = await teamUser()
  if (who === 'signed-out') redirect('/auth/login?next=/brain')
  if (who === 'not-team') redirect('/dashboard')

  const today = new Intl.DateTimeFormat('en-CA', { timeZone: process.env.COMMUNITY_TIME_ZONE || 'America/Costa_Rica' }).format(new Date())
  const [steps, checks, now, open, answered, notes, rules, projects, people, tasks, subtasks, dates, sessions] = await Promise.all([
    who.db.from('brain_steps').select(STEP_COLUMNS),
    who.db.from('brain_checks').select(CHECK_COLUMNS),
    who.db.rpc('brain_now'),
    who.db.from('brain_signals').select(SIGNAL_COLUMNS).eq('status', 'open').order('created_at', { ascending: false }).limit(60),
    who.db.from('brain_signals').select(SIGNAL_COLUMNS).in('status', ['yes', 'no']).order('decided_at', { ascending: false }).limit(15),
    who.db.from('brain_notes').select(NOTE_COLUMNS).eq('status', 'kept').or('kind.neq.told,sorted_at.is.null').order('created_at', { ascending: false }).limit(400),
    who.db.from('brain_rules').select(RULE_COLUMNS).order('key'),
    who.db.from('initiatives').select('id, title, lead_user_id, target_date').order('title'),
    pickable(who.db),
    who.db.from('projects').select('id, title, status, circle, deadline, lead_user_id, people, initiative_id').not('initiative_id', 'is', null),
    who.db.from('deliverables').select('id, title, project_id, status, circle, due_date, due_time, assignee_id, assignee_name, people, needs_review, initiative_id').order('created_at'),
    who.db.from('year_items').select('id, title, status, starts_on, ends_on').in('status', ['held', 'confirmed']).gte('ends_on', today).order('starts_on').limit(5),
    // No rows until its database file is run (20270303900000): the page works without
    who.db.from('brain_sessions').select(`${SESSION_COLUMNS}, brain_choices(${CHOICE_COLUMNS}, undone_at)`).order('started_at', { ascending: false }).limit(8),
  ])
  if (steps.error) {
    return (
      <div className="v4-page">
        <PageHeader title="Living brain" />
        <EmptyState icon="sprout" title="The living brain isn’t set up yet" text="Its database file still has to be run: 20270217900000_protopia_living_brain.sql, then 20270226900000_protopia_brain_order.sql." />
      </div>
    )
  }
  const measures = ((now.data ?? []) as Measure[]).map(m => ({ ...m, value: m.value == null ? null : Number(m.value), before: m.before == null ? null : Number(m.before) }))
  // The work behind each step is its project in Operations: the same count as on the project's own page
  const name = (id: string | null | undefined) => people.find(p => p.id === id)?.name ?? null
  const cards = (tasks.data ?? []) as Card[], rows = (subtasks.data ?? []) as Row[]
  const work: Record<string, StepWork> = {}
  for (const id of new Set(((steps.data ?? []) as Step[]).flatMap(s => s.initiative_id ?? []))) {
    const p = projects.data?.find(x => x.id === id)
    if (!p) continue
    const count = initiativeProgress(id, cards, rows)
    const open = [
      ...cards.filter(t => t.initiative_id === id && t.status !== 'done' && t.status !== 'later').map(t => ({ id: t.id, title: t.title, who: name(t.lead_user_id), going: t.status === 'in_progress' })),
      ...rows.filter(t => !t.project_id && t.initiative_id === id && t.status !== 'done' && t.status !== 'later').map(t => ({ id: t.id, title: t.title, who: name(t.assignee_id) ?? t.assignee_name, going: t.status === 'in_progress' })),
    ].sort((a, b) => Number(b.going) - Number(a.going))
    work[id] = { title: p.title, lead: name(p.lead_user_id), until: p.target_date, done: count.stepsDone, total: count.steps, next: open.slice(0, 4).map(({ id, title, who }) => ({ id, title, who })) }
  }
  const held = (sessions.data ?? []) as unknown as (Session & { brain_choices: (Chosen & { undone_at: string | null })[] })[]
  return (
    <BrainClient
      sessions={held} chosen={held.flatMap(s => s.brain_choices).filter(c => !c.undone_at).sort((a, b) => b.decided_at.localeCompare(a.decided_at))}
      work={work} dates={(dates.data ?? []) as Dated[]} admin={who.admin} people={people} projects={(projects.data ?? []) as { id: string; title: string }[]}
      steps={path((steps.data ?? []) as Step[], ((checks.data ?? []) as Check[]).map(c => ({ ...c, target: c.target == null ? null : Number(c.target) })), new Map(measures.map(m => [m.key, m])))}
      measures={measures} signals={(open.data ?? []) as Signal[]} answered={(answered.data ?? []) as Signal[]}
      notes={(notes.data ?? []) as Note[]} rules={((rules.data ?? []) as Rule[]).map(r => ({ ...r, threshold: Number(r.threshold) }))}
    />
  )
}
