'use client'

import BackLayer from '@/core/components/BackLayer'
import { InlineIcon, Icon } from '@/core/components/v4'
import { CircleSeal } from '@/core/components/v4/CircleSeal'
import { CirclePicker } from '@/core/components/v4/CirclePicker'
import { partOfChoices } from './lib/task-edit'
import { useEffect, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { createClient } from '@/core/lib/supabase/client'
import { setAgentContext } from '@/core/lib/agent-context'
import { useCircles } from '@/core/components/CirclesProvider'
import { fmtTaskWhen, toTimeInput } from '@/core/lib/tasks'
import { CalendarPicker } from './CalendarPicker'
import { NAME_TAG, NameTag } from './NameTag'
import { PrioritySlider, PRIORITIES, type Priority } from './Priority'
import type { Deliverable, SubscriberProfile } from './types'
import { PersonPicker, PersonAvatar, PeoplePicker, PeopleRead } from './PersonPicker'
import { TagPicker, TagPills, STARTER_TAGS } from './TagPicker'
import { InitiativePicker } from './InitiativePicker'
import { initiativeHref, type InitiativeOption } from './lib/initiatives'
import { fmtDate } from '@/core/lib/format'
import { REPEATS, repeatLabel } from './lib/repeats'
import { SaidInMeeting } from '@/modules/m18-meetings/SaidInMeeting'

// ─── A task changed in a window: the page hears it at once ──────────────────
// A task window can open from the board, the List, the Drafts panel or a task's page, and each keeps its own copy of
// the tasks. Every save and delete is announced on the page, so whichever list shows the task moves it straight away
// (Protopia's board review, 28 Nov: "when we change status in task popup window it doesnt move it immediately").
export type TaskChange = { kind: 'saved'; task: Deliverable } | { kind: 'deleted'; id: string }
const TASK_EVENT = 'myconet:task-change'
export function emitTaskChange(change: TaskChange) {
  if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent<TaskChange>(TASK_EVENT, { detail: change }))
}
/** Listen for task changes; returns the cleanup (for useEffect) */
export function onTaskChange(listener: (change: TaskChange) => void) {
  const h = (e: Event) => listener((e as CustomEvent<TaskChange>).detail)
  window.addEventListener(TASK_EVENT, h)
  return () => window.removeEventListener(TASK_EVENT, h)
}

/** Who added a task: a person by name, or the assistant (from a meeting, or by itself) */
export function addedByText(t: { source?: string | null; created_by?: string | null; source_meeting_id?: string | null }, people: TaskPerson[]) {
  if (t.source === 'meeting' || (t.source_meeting_id && t.source !== 'person')) return 'the assistant, from a meeting'
  if (t.source === 'agent') return 'the assistant'
  if (!t.created_by) return null
  return people.find(p => p.id === t.created_by)?.name ?? 'a member'
}

export interface TaskPerson { id: string; name: string; username: string | null; avatar_url?: string | null }
/** A project a task can be filed into (open ones, plus the task's own) */
export interface TaskProjectOption { id: string; title: string; circle: string | null; team_id?: string | null }
/** A team within a circle (org_units, kind 'team') */
export interface TaskTeamOption { id: string; name: string; circle: string }

export function SubscriberNames({ subs, max = 5 }: { subs: SubscriberProfile[]; max?: number }) {
  if (!subs.length) return null
  const show = subs.slice(0, max)
  const extra = subs.length - max
  // Review: people are grey chips, never a colour per name (pastels mean task status, #14, #46)
  return (
    <div className="pj5-people">
      {show.map(s => <span key={s.user_id} className="pj5-person">{s.first_name ?? s.username ?? 'Member'}</span>)}
      {extra > 0 && <span className="pj5-more">+{extra} more</span>}
    </div>
  )
}

export function BellIcon({ filled }: { filled: boolean }) {
  return (
    <svg width="13" height="13" viewBox="0 0 24 24" fill={filled ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" style={{ display: 'block' }}>
      <path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9" />
      <path d="M13.73 21a2 2 0 0 1-3.46 0" />
    </svg>
  )
}
const labelStyle: React.CSSProperties = { display: 'block', fontSize: 12, fontWeight: 600, color: 'var(--ink-3)', marginBottom: 6 }
const STATUS_LABEL: Record<string, string> = { later: 'Later', pending: 'Idea', backlog: 'To do', in_progress: 'In progress', review: 'Review', done: 'Done' }

/**
 * A task's pop-up (v4.34.0), the same on the main board and on a project's page: title, status, who has it,
 * priority, due date, project ("No project" keeps it on the board), circle and team, notes, subscribers. Leads
 * edit everything; the person it's assigned to changes its status and notes (update_my_task()); everyone else
 * reads it. The parent decides who leads (canManage) and what to do after a save or a delete.
 */
export function TaskModal({ task, canManage, userId, people, projects: projectsIn, teams, onClose, onSaved, onDeleted, onSubscribersChange, tagSuggestions = STARTER_TAGS, fullPageLink = true, initiatives }: {
  task: Deliverable
  canManage: boolean
  userId: string | null
  people: TaskPerson[]
  projects: TaskProjectOption[]
  teams: TaskTeamOption[]
  onClose: () => void
  onSaved: (task: Deliverable) => void
  onDeleted: (id: string) => void
  onSubscribersChange?: (subs: SubscriberProfile[]) => void
  /** Tags already used on the board, to pick from */
  tagSuggestions?: string[]
  /** A subtask's window offers its task's full page (off on that page itself) */
  fullPageLink?: boolean
  /** The projects it can go in. Only from a page that loaded the task's own (initiative_id), or saving would clear it */
  initiatives?: InitiativeOption[]
}) {
  const circles = useCircles()
  const supabase = createClient()
  const [title, setTitle] = useState(task.title)
  const [due, setDue] = useState<string | null>(task.due_date)
  const [time, setTime] = useState(toTimeInput(task.due_time))
  const [circle, setCircle] = useState(task.circle ?? '')
  const [projectId, setProjectId] = useState(task.project_id ?? '')
  // Subtasks from here (Oscar: "add a subtask to the task pop up page that opens when I am editing a task"). A task of its
  // own becomes a bigger task (a project with its own page) when its first subtask is added, and is filed under it as its
  // first subtask, as accepting the project manager's "new task" suggestion does. A subtask adds beside it, in its task.
  const router = useRouter()
  const [made, setMade] = useState<TaskProjectOption | null>(null)
  const projects = made && !projectsIn.some(p => p.id === made.id) ? [...projectsIn, made] : projectsIn
  const [subTitle, setSubTitle] = useState('')
  const [added, setAdded] = useState<{ id: string; title: string }[]>([])
  const [adding, setAdding] = useState(false)
  const [subError, setSubError] = useState('')
  const [teamId, setTeamId] = useState(task.team_id ?? '')
  const [initiativeId, setInitiativeId] = useState(task.initiative_id ?? '')
  const [status, setStatus] = useState(task.status ?? 'backlog')
  const [assignee, setAssignee] = useState(task.assignee_id ?? (task.assignee_name ? NAME_TAG : ''))
  const [assigneeName, setAssigneeName] = useState(task.assignee_name ?? '')
  // Everyone else on it (board review, 15 Dec)
  const [others, setOthers] = useState<string[]>(task.people ?? [])
  const [priority, setPriority] = useState<Priority>((task.priority as Priority) ?? 'none')
  const [notes, setNotes] = useState(task.notes ?? '')
  const [repeats, setRepeats] = useState(task.repeats ?? '')
  const [saidOpen, setSaidOpen] = useState(false)
  const [tags, setTags] = useState<string[]>(task.tags ?? [])
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const [subs, setSubs] = useState<SubscriberProfile[]>([])
  const mine = !!userId && (task.assignee_id === userId || !!task.people?.includes(userId))
  const subscribed = subs.some(s => s.user_id === userId)

  // The agent knows which task is open ("give this to Sonia")
  useEffect(() => {
    if (!task.id) return
    setAgentContext('task', { task_id: task.id })
    return () => setAgentContext('task', null)
  }, [task.id])

  useEffect(() => {
    const handler = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', handler)
    return () => window.removeEventListener('keydown', handler)
  }, [onClose])

  // Who follows this task
  useEffect(() => {
    if (!task.id) return
    let live = true
    createClient().from('deliverable_subscriptions').select('user_id, user_profiles(first_name, username)').eq('deliverable_id', task.id)
      .then(({ data }) => {
        if (!live) return
        setSubs((data ?? []).map((r: { user_id: string; user_profiles: unknown }) => {
          const p = (Array.isArray(r.user_profiles) ? r.user_profiles[0] : r.user_profiles) as { first_name: string | null; username: string | null } | null
          return { user_id: r.user_id, first_name: p?.first_name ?? null, username: p?.username ?? null }
        }))
      })
    return () => { live = false }
  }, [task.id])

  async function toggleSubscribe() {
    if (!userId) return
    const next = subscribed ? subs.filter(s => s.user_id !== userId) : [...subs, { user_id: userId, first_name: null, username: null }]
    setSubs(next); onSubscribersChange?.(next)
    if (subscribed) await supabase.from('deliverable_subscriptions').delete().eq('deliverable_id', task.id).eq('user_id', userId)
    else await supabase.from('deliverable_subscriptions').insert({ deliverable_id: task.id, user_id: userId })
  }

  // A team belongs to one circle: choosing a team sets the circle; another circle drops the team
  const circleTeams = teams.filter(t => t.circle === circle)
  function pickCircle(c: string) {
    setCircle(c)
    if (teamId && teams.find(t => t.id === teamId)?.circle !== c) setTeamId('')
  }
  function pickTeam(id: string) {
    setTeamId(id)
    const t = teams.find(x => x.id === id)
    if (t) setCircle(t.circle)
  }
  // A project brings its circle when the task has none
  function pickProject(id: string) {
    setProjectId(id)
    const p = projects.find(x => x.id === id)
    if (p?.circle && !circle) setCircle(p.circle)
    // A task in a subcircle brings its subcircle (v4.119.0)
    if (p?.team_id) { setTeamId(p.team_id); if (p.circle) setCircle(p.circle) }
  }

  async function saveMine() {
    setSaving(true); setError('')
    const { error: e } = await supabase.rpc('update_my_task', { p_task: task.id, p_status: status, p_notes: notes.trim() })
    setSaving(false)
    if (e) { setError(e.message); return }
    const saved = { ...task, status, notes: notes.trim() || null }
    emitTaskChange({ kind: 'saved', task: saved })
    onSaved(saved)
  }

  async function save() {
    if (!title.trim()) return
    setSaving(true); setError('')
    const changes = {
      title: title.trim(),
      due_date: due,
      due_time: due && time ? time : null,
      circle: circle || null,
      project_id: projectId || null,
      team_id: teamId || null,
      status,
      assignee_id: assignee && assignee !== NAME_TAG ? assignee : null,
      assignee_name: assignee === NAME_TAG ? assigneeName.trim().slice(0, 80) || null : null,
      notes: notes.trim() || null,
      priority,
      // Only when this window knows the task's tags (a list that didn't load them must never clear them)
      ...(task.tags != null || tags.length ? { tags } : {}),
      ...(task.repeats !== undefined || repeats ? { repeats: repeats || null } : {}),
      // Same for the people on it
      ...(task.people != null || others.length ? { people: others.filter(x => x !== assignee) } : {}),
      // A subtask is in its task's project, never in one of its own
      ...(initiatives ? { initiative_id: projectId ? null : initiativeId || null } : {}),
      // Saving a draft (e.g. from a meeting) confirms it
      needs_review: false,
    }
    // A new task (one "New task" button, Oscar: "it should open a pop up over the current screen with that task and all
    // fields that can be edited for it"): the same fields, inserted
    if (!task.id) {
      const { data: made, error: e } = await supabase.from('deliverables').insert({ ...changes, progress: 0 }).select('id').single()
      setSaving(false)
      if (e || !made) { setError(e?.message ?? 'The task didn’t save.'); return }
      const who = people.find(x => x.id === changes.assignee_id)
      const saved = { ...task, ...changes, id: made.id as string, progress: 0, created_by: userId, source: 'person', created_at: new Date().toISOString(), user_profiles: who ? { first_name: who.name.split(' ')[0], username: who.username } : null } as Deliverable
      emitTaskChange({ kind: 'saved', task: saved })
      onSaved(saved)
      return
    }
    // RLS rejects silently (0 rows, no error), so ask for the row back to tell
    const { data, error: e } = await supabase.from('deliverables').update(changes).eq('id', task.id).select('id')
    setSaving(false)
    if (e || !data?.length) { setError(e?.message ?? 'The database didn’t allow this change for your account.'); return }
    const who = people.find(x => x.id === changes.assignee_id)
    const saved = { ...task, ...changes, user_profiles: who ? { first_name: who.name.split(' ')[0], username: who.username } : null } as Deliverable
    emitTaskChange({ kind: 'saved', task: saved })
    onSaved(saved)
  }

  async function addSubtask() {
    const name = subTitle.trim()
    if (!name || !task.id) return
    setAdding(true); setSubError('')
    let parent = made?.id ?? task.project_id ?? null
    let parentCircle = made?.circle ?? projects.find(p => p.id === parent)?.circle ?? (circle || null)
    let parentTeam = made?.team_id ?? projects.find(p => p.id === parent)?.team_id ?? (teamId || null)
    if (!parent) {
      const { data: proj, error: e } = await supabase.from('projects').insert({
        title: (title.trim() || task.title).slice(0, 300), description: notes.trim() || null,
        circle: circle || null, team_id: teamId || null, deadline: due, status: 'backlog',
        created_by: userId, lead_user_id: assignee && assignee !== NAME_TAG ? assignee : userId,
        ...(initiatives ? { initiative_id: initiativeId || null } : {}),
      }).select('id, title, circle, team_id').single()
      if (e || !proj) { setAdding(false); setSubError(e?.message ?? 'The bigger task wasn’t made.'); return }
      const { data: moved, error: e2 } = await supabase.from('deliverables').update({ project_id: proj.id }).eq('id', task.id).select('id')
      if (e2 || !moved?.length) { setAdding(false); setSubError(e2?.message ?? 'This task couldn’t be filed under its new bigger task.'); return }
      const m = proj as TaskProjectOption
      setMade(m); setProjectId(m.id)
      emitTaskChange({ kind: 'saved', task: { ...task, project_id: m.id, initiative_id: null } })
      parent = m.id; parentCircle = m.circle; parentTeam = m.team_id ?? null
    }
    const { data: sub, error: e3 } = await supabase.from('deliverables').insert({
      project_id: parent, title: name.slice(0, 300), circle: parentCircle, team_id: parentTeam, status: 'backlog', progress: 0,
    }).select('id, title, project_id, circle, team_id, status, progress, due_date, due_time, assignee_id, assignee_name, people, priority, notes, needs_review, source, created_by, created_at, tags').single()
    setAdding(false)
    if (e3 || !sub) { setSubError(e3?.message ?? 'The subtask didn’t save.'); return }
    emitTaskChange({ kind: 'saved', task: sub as Deliverable })
    setAdded(prev => [...prev, sub as { id: string; title: string }])
    setSubTitle('')
    router.refresh()
  }

  async function remove() {
    setSaving(true)
    const { error: e } = await supabase.from('deliverables').delete().eq('id', task.id)
    setSaving(false)
    if (e) { setError(e.message); return }
    emitTaskChange({ kind: 'deleted', id: task.id })
    onDeleted(task.id)
  }

  const projectTitle = projects.find(p => p.id === task.project_id)?.title
  const teamName = teams.find(t => t.id === task.team_id)?.name
  const circleLabel = (c: string | null | undefined) => (c && circles.has(c) ? `${circles.meta(c).emoji} ${circles.meta(c).label}` : 'No circle')
  // Review: a circle shows as its seal (#7); a plain label where only text fits (a select)
  const circleRead = (c: string | null | undefined) => (c && circles.has(c)
    ? <span className="tm5-circ"><CircleSeal slug={c} size={16} />{circles.meta(c).label}</span>
    : circleLabel(c))

  return (
    <div
      onClick={onClose}
      className="tm5-back"
    >
      <BackLayer onBack={onClose} />
      {/* Never taller than the screen (web or phone): the middle scrolls, the header and the buttons stay */}
      <div
        role="dialog" aria-modal="true" aria-label={task.title}
        onClick={e => e.stopPropagation()}
        className="tm5-dialog"
      >
        <div className="tm5-head">
          <div className="pj5-label">
            {!task.id ? 'New task' : task.project_id ? 'Subtask' : 'Task of its own'}
          </div>
          {fullPageLink && !!task.id && !!task.project_id && (
            <Link href={taskHref({ id: task.id, project_id: task.project_id })} className="v4-btn v4-btn--secondary v4-btn--sm pm-full" style={{ marginLeft: 'auto', marginRight: 8 }}>
              <Icon name="external" size={14} />Open full page
            </Link>
          )}
          <button onClick={onClose} aria-label="Close" className="tm5-close"><Icon name="x" size={20} /></button>
        </div>

        <div style={{ padding: '20px' }}>
          {/* Title */}
          <div style={{ marginBottom: 16 }}>
            <label style={labelStyle}>Title</label>
            {canManage ? (
              <input type="text" value={title} onChange={e => setTitle(e.target.value)} aria-label="Title" className="v4-input pj5-field" />
            ) : (
              <div style={{ fontSize: 15, fontWeight: 500, color: 'var(--ink)', lineHeight: 1.4 }}>{task.title}</div>
            )}
          </div>

          {/* Status and who has it */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: 12, marginBottom: 16 }}>
            <div>
              <label style={labelStyle} htmlFor="task-status">Status</label>
              {canManage || mine ? (
                <select id="task-status" value={status} onChange={e => setStatus(e.target.value)} className="v4-input pj5-field">
                  {Object.entries(STATUS_LABEL).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                </select>
              ) : (
                <div style={{ fontSize: 13, color: 'var(--ink-2)' }}>{STATUS_LABEL[task.status] ?? task.status}</div>
              )}
            </div>
            <div>
              <label style={labelStyle} htmlFor="task-assignee">Assigned to</label>
              {canManage ? (
                <>
                  <PersonPicker id="task-assignee" value={assignee} onChange={setAssignee} people={people} userId={userId} />
                  {assignee === NAME_TAG && (
                    <input autoFocus={!assigneeName} value={assigneeName} onChange={e => setAssigneeName(e.target.value)} maxLength={80}
                      placeholder="Their name" aria-label="Name of someone not on the portal yet" className="v4-input pj5-field" />
                  )}
                </>
              ) : (
                <div className="pp-read" style={{ fontSize: 13, color: task.assignee_id ? 'var(--ink-2)' : 'var(--ink-4)' }}>
                  {(() => { const p = people.find(x => x.id === task.assignee_id); return p ? <><PersonAvatar name={p.name} src={p.avatar_url} size={24} />{p.name}</> : null })()
                    ?? (task.assignee_id ? 'Someone' : task.assignee_name ? <NameTag name={task.assignee_name} /> : 'Nobody yet')}
                </div>
              )}
            </div>
          </div>
          {canManage && assignee === NAME_TAG && (
            <div style={{ fontSize: 12, color: 'var(--ink-3)', marginTop: -8, marginBottom: 16 }}>
              Just a name on the task: no account or invite is made. Once they join, pick their account instead.
            </div>
          )}

          {userId && (canManage || (task.people?.length ?? 0) > 0) && (
            <div style={{ marginBottom: 16 }}>
              <label style={labelStyle} htmlFor={canManage ? 'task-people' : undefined}>Also on it</label>
              {canManage
                ? <PeoplePicker id="task-people" value={others} onChange={setOthers} people={people} userId={userId} exclude={assignee} />
                : <PeopleRead ids={task.people ?? []} people={people} />}
            </div>
          )}

          {/* Priority */}
          <div style={{ marginBottom: 16 }}>
            <label style={labelStyle} htmlFor="task-priority">Priority</label>
            {canManage ? (
              <PrioritySlider id="task-priority" value={priority} onChange={setPriority} />
            ) : (
              <div style={{ fontSize: 13, color: 'var(--ink-2)' }}>{PRIORITIES.find(p => p.value === task.priority)?.label ?? 'None'}</div>
            )}
          </div>

          {/* Due date */}
          <div style={{ marginBottom: 16 }}>
            <label style={labelStyle}>Due date</label>
            {canManage ? (
              <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                <CalendarPicker value={due} onChange={setDue} placeholder="No due date" />
                {due && <input type="time" value={time} onChange={e => setTime(e.target.value)} aria-label="Time (optional)" className="v4-input pj5-field pj5-time" />}
              </div>
            ) : (
              <div style={{ fontSize: 13, color: task.due_date ? 'var(--ink-2)' : 'var(--ink-4)', fontFamily: undefined }}>
                {task.due_date ? fmtTaskWhen(task.due_date, task.due_time) : 'No due date'}
              </div>
            )}
            {task.due_date && <div style={{ fontSize: 11, color: 'var(--ink-4)', marginTop: 6 }}>Anything with a date also shows on the calendar.</div>}
          </div>

          {/* Repeats: marking it done makes the next one */}
          {(canManage || task.repeats) && (
            <div style={{ marginBottom: 16 }}>
              <label style={labelStyle} htmlFor="task-repeats">Repeats</label>
              {canManage ? (
                <select id="task-repeats" value={repeats} onChange={e => setRepeats(e.target.value)} className="v4-input pj5-field">
                  <option value="">Does not repeat</option>
                  {REPEATS.map(r => <option key={r.value} value={r.value}>{r.label}</option>)}
                </select>
              ) : (
                <div style={{ fontSize: 13, color: 'var(--ink-2)' }}>{repeatLabel(task.repeats)}</div>
              )}
              {repeats && <div style={{ fontSize: 11, color: 'var(--ink-4)', marginTop: 6 }}>When it’s marked done, the next one appears with its new date.</div>}
            </div>
          )}

          {/* Tags (Protopia's board review: "shopping list", "research") */}
          <div style={{ marginBottom: 16 }}>
            <label style={labelStyle} htmlFor="task-tags">Tags</label>
            {canManage ? (
              <TagPicker id="task-tags" value={tags} onChange={setTags} suggestions={tagSuggestions} />
            ) : (
              task.tags?.length ? <TagPills tags={task.tags} max={10} /> : <div style={{ fontSize: 13, color: 'var(--ink-4)' }}>No tags</div>
            )}
          </div>

          {/* Its project (the layer above tasks); a subtask follows its task */}
          {initiatives && !projectId && (
            <div style={{ marginBottom: 16 }}>
              <label style={labelStyle} htmlFor="task-initiative">Project</label>
              {canManage ? (
                <InitiativePicker id="task-initiative" value={initiativeId} onChange={setInitiativeId} initiatives={initiatives} />
              ) : task.initiative_id ? (
                <Link href={initiativeHref(task.initiative_id)} style={{ fontSize: 13, color: 'var(--m7)', fontWeight: 600, textDecoration: 'none' }}>{initiatives.find(i => i.id === task.initiative_id)?.title ?? 'Its project'} →</Link>
              ) : (
                <div style={{ fontSize: 13, color: 'var(--ink-4)' }}>No project</div>
              )}
            </div>
          )}

          {/* Where it belongs: the task it's part of, circle, team */}
          <div style={{ marginBottom: 16 }}>
            <label style={labelStyle} htmlFor="task-project">Part of task</label>
            {canManage ? (
              <select id="task-project" value={projectId} onChange={e => pickProject(e.target.value)} className="v4-input pj5-field">
                <option value="">None · a task of its own</option>
                {partOfChoices({ circle: circle || null, team_id: teamId || null, project_id: projectId || null }, projects).map(p => <option key={p.id} value={p.id}>{p.title}</option>)}
              </select>
            ) : task.project_id ? (
              <Link href={`/operations/${task.project_id}`} style={{ fontSize: 13, color: 'var(--m7)', fontWeight: 600, textDecoration: 'none' }}>{projectTitle ?? 'Its task'} →</Link>
            ) : (
              <div style={{ fontSize: 13, color: 'var(--ink-4)' }}>None · a task of its own</div>
            )}
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: 12, marginBottom: 16 }}>
            <div>
              <label style={labelStyle} htmlFor="task-circle">Circle</label>
              {canManage ? (
                <CirclePicker id="task-circle" value={circle} onChange={pickCircle} />
              ) : (
                <div style={{ fontSize: 13, color: 'var(--ink-2)' }}>{circleRead(task.circle)}</div>
              )}
            </div>
            <div>
              <label style={labelStyle} htmlFor="task-team">Subcircle</label>
              {canManage ? (
                <select id="task-team" value={teamId} onChange={e => pickTeam(e.target.value)} className="v4-input pj5-field" disabled={!circleTeams.length && !teamId}>
                  <option value="">{circleTeams.length ? 'The whole circle' : circle ? 'No subcircles in this circle' : 'Pick a circle first'}</option>
                  {circleTeams.map(t => <option key={t.id} value={t.id}>{t.name}</option>)}
                </select>
              ) : (
                <div style={{ fontSize: 13, color: teamName ? 'var(--ink-2)' : 'var(--ink-4)' }}>{teamName ?? 'The whole circle'}</div>
              )}
            </div>
          </div>

          {task.needs_review && (
            // A draft waits on a lead: yellow, the waiting colour (#34, #40)
            <div className="tm5-draft">
              {task.source === 'meeting' ? 'Drafted by the assistant from a meeting.' : 'A draft.'} Check it{canManage ? ' and save to confirm' : ''}.
            </div>
          )}
          {task.source_meeting_id && (
            <div style={{ fontSize: 12.5, color: 'var(--ink-3)', marginBottom: 16, lineHeight: 1.5 }}>
              <Link href={`/meetings/${task.source_meeting_id}`} style={{ color: 'var(--m18, var(--m7))', fontWeight: 600, textDecoration: 'none' }}><InlineIcon name="file" />From a meeting →</Link>
              {' · '}<button type="button" className="dl4-link" onClick={() => setSaidOpen(o => !o)} aria-expanded={saidOpen}>What was said</button>
              {saidOpen && <div style={{ marginTop: 8, color: 'var(--ink-2)' }}><SaidInMeeting meetingId={task.source_meeting_id} title={task.title} line={task.source_item} /></div>}
            </div>
          )}

          {/* Notes */}
          <div style={{ marginBottom: 16 }}>
            <label style={labelStyle} htmlFor="task-notes">Notes</label>
            {canManage || mine ? (
              <textarea id="task-notes" value={notes} onChange={e => setNotes(e.target.value)} rows={4} maxLength={5000}
                placeholder="What's been done, what's needed, links…" className="v4-input pj5-field" />
            ) : (
              <div style={{ fontSize: 13, color: task.notes ? 'var(--ink-2)' : 'var(--ink-4)', whiteSpace: 'pre-wrap', lineHeight: 1.5 }}>{task.notes || 'No notes yet.'}</div>
            )}
          </div>

          {/* Subtasks (once the task exists; leads) */}
          {canManage && !!task.id && (() => {
            const parentId = made?.id ?? task.project_id
            const parentTitle = made?.title ?? projects.find(p => p.id === task.project_id)?.title
            return (
              <div style={{ marginBottom: 16 }}>
                <label style={labelStyle} htmlFor="task-subtask">Subtasks</label>
                {added.length > 0 && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 4, marginBottom: 8 }}>
                    {added.map(x => <div key={x.id} style={{ fontSize: 13, color: 'var(--ink-2)' }}>✓ {x.title}</div>)}
                  </div>
                )}
                <form onSubmit={e => { e.preventDefault(); addSubtask() }} style={{ display: 'flex', gap: 6 }}>
                  <input id="task-subtask" value={subTitle} onChange={e => setSubTitle(e.target.value)} maxLength={300} disabled={adding}
                    placeholder={parentId ? `Add a subtask to “${parentTitle ?? 'its task'}”` : 'Add a subtask…'} className="v4-input pj5-field" />
                  <button type="submit" disabled={adding || !subTitle.trim()} className="v4-btn v4-btn--secondary v4-btn--sm">
                    {adding ? '…' : 'Add'}
                  </button>
                </form>
                <div style={{ fontSize: 12, color: 'var(--ink-4)', marginTop: 6, lineHeight: 1.45 }}>
                  {made ? <>This is now a bigger task, “{made.title}”, with its own page; this task is its first subtask. <Link href={`/operations/${made.id}`} style={{ color: 'var(--m7)', fontWeight: 600, textDecoration: 'none' }}>Open it →</Link></>
                    : parentId ? <>Subtasks go in “{parentTitle ?? 'its task'}”, beside this one.</>
                    : <>Adding the first one makes this a bigger task with its own page, and this task its first subtask.</>}
                </div>
                {subError && <div style={{ fontSize: 12, color: '#b91c1c', marginTop: 6 }}>{subError}</div>}
              </div>
            )
          })()}

          {/* Who added it: a member, or the assistant (Protopia's board review: "who created the task") */}
          {!!task.id && !!userId && (() => {
            // Signed in only: visitors don't see who has a task (decision #73)
            const by = addedByText(task, people)
            if (!by) return null
            const when = task.created_at ? fmtDate(task.created_at, 'year') : null
            const person = task.source !== 'meeting' && task.source !== 'agent' ? people.find(p => p.id === task.created_by) : undefined
            return (
              <div className="tm-added" style={{ marginBottom: 16 }}>
                {person ? <PersonAvatar name={person.name} src={person.avatar_url} size={20} /> : <span className="pp-av pp-av--bot" style={{ width: 20, height: 20 }}><Icon name="spark" size={12} /></span>}
                <span>Added by <b>{by}</b>{when && <span suppressHydrationWarning> · {when}</span>}</span>
              </div>
            )
          })()}

          {/* Subscribers (once the task exists) */}
          {userId && !!task.id && (
              <button type="button" onClick={toggleSubscribe} aria-pressed={subscribed} className={`pj5-watch${subscribed ? ' on' : ''}`} style={{ marginBottom: subs.length ? 12 : 0 }}>
                <Icon name="bell" size={16} />{subscribed ? 'Watching' : 'Watch'}
              </button>
            )}
          {!task.id && (
            <p style={{ fontSize: 12.5, color: 'var(--ink-3)', margin: '4px 0 0', lineHeight: 1.5 }}>
              Leave <b>Part of</b> empty for a task on its own, or pick a task to make this one of its subtasks. Planning something bigger,
              with a description and its own subtasks? <Link href="/operations/new" style={{ color: 'var(--m7)', fontWeight: 600, textDecoration: 'none' }}>Start a bigger task →</Link>
            </p>
          )}
          {subs.length > 0 && (
            <div style={{ marginTop: 4 }}>
              <div className="pj5-label">
                {`${subs.length} watching`}
              </div>
              <SubscriberNames subs={subs} />
            </div>
          )}
        </div>

        {error && <div className="pj5-error tm5-error">{error}</div>}
        {/* The assignee (not a lead): status and notes only */}
        {!canManage && mine && (
          <div className="tm5-foot tm5-foot--end">
            <button onClick={onClose} className="v4-btn v4-btn--secondary v4-btn--sm">Cancel</button>
            <button onClick={saveMine} disabled={saving} className="v4-btn v4-btn--primary v4-btn--sm">{saving ? 'Saving…' : 'Save'}</button>
          </div>
        )}
        {canManage && (
          <div className="tm5-foot">
            {task.id ? <button onClick={remove} disabled={saving} className="v4-btn v4-btn--secondary v4-btn--sm tm5-delete">
              Delete task
            </button> : <span />}
            <div style={{ display: 'flex', gap: 8 }}>
              <button onClick={onClose} className="v4-btn v4-btn--secondary v4-btn--sm">Cancel</button>
              <button
                onClick={save}
                disabled={saving || !title.trim()}
                className="v4-btn v4-btn--primary v4-btn--sm"
              >
                {saving ? 'Saving…' : task.id ? 'Save' : 'Add task'}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}

/** Where a task opens: its project's page, or the main board for a task with no project (v4.34.0) */
export const taskHref = (t: { id: string; project_id: string | null }) =>
  t.project_id ? `/operations/${t.project_id}?task=${t.id}` : `/operations?task=${t.id}`
