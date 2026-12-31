'use client'

import BackLayer from '@/core/components/BackLayer'
import { useEffect, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { Icon } from '@/core/components/v4'
import { CircleSeal } from '@/core/components/v4/CircleSeal'
import { CirclePicker } from '@/core/components/v4/CirclePicker'
import { useCircles } from '@/core/components/CirclesProvider'
import { createClient } from '@/core/lib/supabase/client'
import { setAgentContext } from '@/core/lib/agent-context'
import { fmtTaskWhen, isTaskOverdue } from '@/core/lib/tasks'
import { circleChangeBlock, projectEditBlock, type PermissionNotice } from '@/core/lib/ops-permissions'
import { CalendarPicker } from './CalendarPicker'
import { PersonAvatar, PersonPicker, PeoplePicker, PeopleRead } from './PersonPicker'
import { TagPicker, TagPills, STARTER_TAGS } from './TagPicker'
import { InitiativePicker } from './InitiativePicker'
import { initiativeHref, type InitiativeOption } from './lib/initiatives'
import { addedByText, emitTaskChange, type TaskPerson, type TaskTeamOption } from './TaskModal'
import type { Deliverable, Project } from './types'
import './task-window.css'
import { fmtDate } from '@/core/lib/format'

const STATUSES: [string, string][] = [
  ['later', 'Later'], ['pending', 'Idea'], ['backlog', 'To do'], ['in_progress', 'In progress'],
  ['review', 'Review'], ['done', 'Done'], ['paused', 'Paused'],
]
const STATUS_LABEL = Object.fromEntries(STATUSES)

/**
 * A bigger task (one with subtasks) in a window over the board, like a task of its own (Protopia's board review, 28 Nov:
 * "sometimes tasks open as a whole page and sometimes as a popup - make it uniform … if they have subtasks they should be
 * visible on the bottom (like asana)", and "add a popup initially and then option to open full page"). Its fields, its
 * subtasks at the bottom (open one, tick it done, add one), and Open full page for the rest (offers, updates, events).
 * Who may change it is the task page's rule (projectEditBlock; the database checks again).
 */
export function ProjectModal({ project, subtasks, userId, userRole, leadCircles, people, teams, covered = false, tagSuggestions = STARTER_TAGS, initiatives, onClose, onSaved, onOpenSubtask, onNotice }: {
  project: Project
  /** Its subtasks, as the board has them */
  subtasks: Deliverable[]
  userId: string | null
  userRole: string
  leadCircles: string[]
  people: TaskPerson[]
  teams: TaskTeamOption[]
  /** A subtask's window is open on top: Escape is for that one */
  covered?: boolean
  tagSuggestions?: string[]
  /** The projects it can go in; left out where the task's own (initiative_id) isn't loaded */
  initiatives?: InitiativeOption[]
  onClose: () => void
  onSaved: (project: Project) => void
  onOpenSubtask: (task: Deliverable) => void
  onNotice: (notice: PermissionNotice) => void
}) {
  const circles = useCircles()
  const router = useRouter()
  const supabase = createClient()
  const block = projectEditBlock(project, userId, userRole, leadCircles, circles)
  const canManage = !block
  const [title, setTitle] = useState(project.title)
  const [description, setDescription] = useState(project.description ?? '')
  const [status, setStatus] = useState(project.status)
  const [deadline, setDeadline] = useState<string | null>(project.deadline ?? null)
  const [circle, setCircle] = useState(project.circle && circles.has(project.circle) ? project.circle : '')
  const [teamId, setTeamId] = useState(project.team_id ?? '')
  const [initiativeId, setInitiativeId] = useState(project.initiative_id ?? '')
  const [tags, setTags] = useState<string[]>(project.tags ?? [])
  // Who leads it can change (Protopia's board review, 15 Dec: a lead who left stayed on their tasks, "I can't edit").
  // '' leaves it to whoever added it, as before
  const [leadId, setLeadId] = useState(project.lead_user_id ?? '')
  const [others, setOthers] = useState<string[]>(project.people ?? [])
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [subTitle, setSubTitle] = useState('')
  const [adding, setAdding] = useState(false)
  const [busy, setBusy] = useState<string | null>(null)

  // The agent knows which task is open
  useEffect(() => {
    setAgentContext('project', { project_id: project.id })
    return () => setAgentContext('project', null)
  }, [project.id])
  useEffect(() => {
    if (covered) return
    const h = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', h)
    return () => window.removeEventListener('keydown', h)
  }, [onClose, covered])

  const circleTeams = teams.filter(t => t.circle === circle)
  // Visitors don't see who has a task (decision #73): no lead, no avatars, no "Added by"
  const seesPeople = !!userId
  const lead = seesPeople ? people.find(p => p.id === (project.lead_user_id ?? project.created_by)) : undefined
  const by = seesPeople ? addedByText({ created_by: project.created_by }, people) : null
  const done = subtasks.filter(d => d.status === 'done').length
  const href = `/operations/${project.id}`
  // Open first, then To do order: what's still to do on top, done at the end
  const order = ['in_progress', 'review', 'backlog', 'pending', 'later', 'done']
  const list = [...subtasks].sort((a, b) => order.indexOf(a.status) - order.indexOf(b.status))

  async function save() {
    if (block) { onNotice(block); return }
    if (circle !== (project.circle ?? '')) {
      const cb = circleChangeBlock(circle, userRole, leadCircles, circles)
      if (cb) { onNotice(cb); return }
    }
    if (!title.trim()) { setError('Give it a name before saving.'); return }
    setSaving(true); setError('')
    const changes = {
      title: title.trim().slice(0, 300), description: description.trim() || null, status,
      deadline: deadline || null, circle: circle || null, team_id: teamId || null,
      lead_user_id: leadId || null,
      people: others.filter(x => x !== (leadId || project.created_by)),
      ...(project.tags != null || tags.length ? { tags } : {}),
      ...(initiatives ? { initiative_id: initiativeId || null } : {}),
    }
    // RLS rejects silently (0 rows, no error), so ask for the row back to tell
    const { data, error: e } = await supabase.from('projects').update(changes).eq('id', project.id).select('id')
    setSaving(false)
    if (e || !data?.length) { setError(e?.message ?? 'The database didn’t allow this change for your account.'); return }
    onSaved({ ...project, ...changes })
    router.refresh()
  }

  // Tick a subtask done (or back to To do) from here
  async function toggleDone(d: Deliverable) {
    if (block) { onNotice(block); return }
    const next = d.status === 'done' ? 'backlog' : 'done'
    setBusy(d.id)
    const { data, error: e } = await supabase.from('deliverables').update({ status: next }).eq('id', d.id).select('id')
    setBusy(null)
    if (e || !data?.length) { setError(e?.message ?? 'That subtask didn’t change.'); return }
    emitTaskChange({ kind: 'saved', task: { ...d, status: next, needs_review: false } })
    router.refresh()
  }

  async function addSubtask() {
    const name = subTitle.trim()
    if (!name) return
    if (block) { onNotice(block); return }
    setAdding(true); setError('')
    const { data: sub, error: e } = await supabase.from('deliverables').insert({
      project_id: project.id, title: name.slice(0, 300), circle: project.circle ?? null, team_id: project.team_id ?? null, status: 'backlog', progress: 0,
    }).select('id, title, project_id, circle, team_id, status, progress, due_date, due_time, assignee_id, assignee_name, people, priority, notes, needs_review, source, created_by, created_at, tags').single()
    setAdding(false)
    if (e || !sub) { setError(e?.message ?? 'The subtask didn’t save.'); return }
    emitTaskChange({ kind: 'saved', task: sub as Deliverable })
    setSubTitle('')
    router.refresh()
  }

  const label = (text: string, htmlFor?: string) => <label className="pm-label" htmlFor={htmlFor}>{text}</label>
  return (
    <div className="pm-back" onClick={onClose}><BackLayer onBack={onClose} />
      <div role="dialog" aria-modal="true" aria-label={project.title} className="pm-dialog" onClick={e => e.stopPropagation()}>
        <div className="pm-head">
          <div className="pj5-label">Task · {subtasks.length ? `${done}/${subtasks.length} subtasks done` : 'no subtasks yet'}</div>
          <span className="pm-head-actions">
            <Link href={href} className="v4-btn v4-btn--secondary v4-btn--sm pm-full"><Icon name="external" size={14} />Open full page</Link>
            <button onClick={onClose} aria-label="Close" className="tm5-close"><Icon name="x" size={20} /></button>
          </span>
        </div>

        <div className="pm-body">
          {canManage
            ? <input aria-label="Name" value={title} onChange={e => setTitle(e.target.value)} maxLength={300} className="v4-input pj5-field pm-title" />
            : <h2 className="pm-title-read">{project.title}</h2>}

          <div className="pm-grid">
            <div>
              {label('Status', 'pm-status')}
              {canManage ? (
                <select id="pm-status" value={status} onChange={e => setStatus(e.target.value)} className="v4-input pj5-field">
                  {STATUSES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                </select>
              ) : <div className="pm-read">{STATUS_LABEL[project.status] ?? project.status}</div>}
            </div>
            {seesPeople && <div>
              {label('Lead', canManage ? 'pm-lead' : undefined)}
              {canManage
                ? <PersonPicker id="pm-lead" value={leadId || (project.created_by ?? '')} onChange={setLeadId} people={people} userId={userId} allowNameTag={false} />
                : <div className="pm-read pp-read">{lead ? <><PersonAvatar name={lead.name} src={lead.avatar_url} size={24} />{lead.name}</> : <span style={{ color: 'var(--ink-4)' }}>Nobody yet</span>}</div>}
            </div>}
            <div>
              {label('Deadline')}
              {canManage ? <CalendarPicker value={deadline} onChange={setDeadline} placeholder="No deadline" />
                : <div className="pm-read">{project.deadline ? fmtTaskWhen(project.deadline, null) : 'No deadline'}</div>}
            </div>
            <div>
              {label('Circle', 'pm-circle')}
              {canManage ? (
                <CirclePicker id="pm-circle" value={circle} onChange={v => { setCircle(v); if (teams.find(t => t.id === teamId)?.circle !== v) setTeamId('') }} />
              ) : <div className="pm-read">{project.circle && circles.has(project.circle) ? <span className="tm5-circ"><CircleSeal slug={project.circle} size={16} />{circles.meta(project.circle).label}</span> : 'No circle'}</div>}
            </div>
            {(circleTeams.length > 0 || teamId) && (
              <div>
                {label('Subcircle', 'pm-team')}
                {canManage ? (
                  <select id="pm-team" value={teamId} onChange={e => setTeamId(e.target.value)} className="v4-input pj5-field">
                    <option value="">The whole circle</option>
                    {circleTeams.map(t => <option key={t.id} value={t.id}>{t.name}</option>)}
                  </select>
                ) : <div className="pm-read">{teams.find(t => t.id === project.team_id)?.name ?? 'The whole circle'}</div>}
              </div>
            )}
          </div>

          {initiatives && (
            <div className="pm-field">
              {label('Project', canManage ? 'pm-initiative' : undefined)}
              {canManage
                ? <InitiativePicker id="pm-initiative" value={initiativeId} onChange={setInitiativeId} initiatives={initiatives} />
                : project.initiative_id
                  ? <Link href={initiativeHref(project.initiative_id)} className="pm-read">{initiatives.find(i => i.id === project.initiative_id)?.title ?? 'Its project'} →</Link>
                  : <div className="pm-read" style={{ color: 'var(--ink-4)' }}>No project</div>}
            </div>
          )}

          {seesPeople && (
            <div className="pm-field">
              {label('Also on it', canManage ? 'pm-people' : undefined)}
              {canManage
                ? <PeoplePicker id="pm-people" value={others} onChange={setOthers} people={people} userId={userId} exclude={leadId || project.created_by} />
                : <PeopleRead ids={project.people ?? []} people={people} />}
            </div>
          )}

          <div className="pm-field">
            {label('Tags', 'pm-tags')}
            {canManage ? <TagPicker id="pm-tags" value={tags} onChange={setTags} suggestions={tagSuggestions} />
              : project.tags?.length ? <TagPills tags={project.tags} max={10} /> : <div className="pm-read" style={{ color: 'var(--ink-4)' }}>No tags</div>}
          </div>

          <div className="pm-field">
            {label('Description', 'pm-desc')}
            {canManage ? (
              <textarea id="pm-desc" value={description} onChange={e => setDescription(e.target.value)} rows={3} maxLength={5000}
                placeholder="What this task is for, and what done looks like" className="v4-input pj5-field" />
            ) : <div className="pm-read" style={{ whiteSpace: 'pre-wrap', color: project.description ? undefined : 'var(--ink-4)' }}>{project.description || 'No description yet.'}</div>}
          </div>

          {by && (
            <div className="tm-added pm-field">
              {lead && project.created_by === lead.id ? <PersonAvatar name={lead.name} src={lead.avatar_url} size={20} /> : <span className="pp-av pp-av--empty" style={{ width: 20, height: 20 }}><Icon name="user" size={12} /></span>}
              <span>Added by <b>{by}</b>{project.created_at && <span suppressHydrationWarning> · {fmtDate(project.created_at, 'year')}</span>}</span>
            </div>
          )}

          {/* Its subtasks, at the bottom (like Asana) */}
          <div className="pm-subs">
            <div className="pm-subs-head">
              <b>Subtasks</b>
              {subtasks.length > 0 && <span className="ops4-prog pm-prog" role="img" aria-label={`${done} of ${subtasks.length} done`}><i style={{ width: `${Math.round((done / subtasks.length) * 100)}%` }} /></span>}
            </div>
            {list.length === 0 && <div className="pm-read" style={{ color: 'var(--ink-4)', marginBottom: 8 }}>No subtasks yet.</div>}
            <ul className="pm-sublist">
              {list.map(d => {
                const who = seesPeople ? people.find(p => p.id === d.assignee_id) : undefined
                const late = isTaskOverdue(d.due_date, d.due_time, d.status)
                return (
                  <li key={d.id} className={`pm-sub${d.status === 'done' ? ' is-done' : ''}`}>
                    <button type="button" className={`pm-check${d.status === 'done' ? ' on' : ''}`} disabled={!canManage || busy === d.id}
                      aria-label={d.status === 'done' ? `Mark “${d.title}” not done` : `Mark “${d.title}” done`} aria-pressed={d.status === 'done'} onClick={() => toggleDone(d)}>
                      {d.status === 'done' && <Icon name="check" size={13} />}
                    </button>
                    <button type="button" className="pm-sub-open" onClick={() => onOpenSubtask(d)}>
                      <span className="pm-sub-title">{d.title}</span>
                      <span className="pm-sub-meta">
                        {d.status !== 'done' && d.status !== 'backlog' && <span className="pm-sub-status">{STATUS_LABEL[d.status] ?? d.status}</span>}
                        {d.due_date && <span className={late ? 'ops4-late' : undefined}>{late ? 'late · ' : ''}{fmtTaskWhen(d.due_date, d.due_time)}</span>}
                        <TagPills tags={d.tags} max={2} />
                      </span>
                    </button>
                    {who ? <PersonAvatar name={who.name} src={who.avatar_url} size={24} />
                      : seesPeople && d.assignee_name ? <PersonAvatar name={d.assignee_name} size={24} /> : null}
                  </li>
                )
              })}
            </ul>
            {canManage && (
              <form className="pm-add" onSubmit={e => { e.preventDefault(); addSubtask() }}>
                <input value={subTitle} onChange={e => setSubTitle(e.target.value)} maxLength={300} disabled={adding} placeholder="Add a subtask…" aria-label="Add a subtask" className="v4-input pj5-field" />
                <button type="submit" disabled={adding || !subTitle.trim()} className="v4-btn v4-btn--secondary v4-btn--sm">{adding ? '…' : 'Add'}</button>
              </form>
            )}
          </div>
        </div>

        {error && <div className="pj5-error tm5-error">{error}</div>}
        <div className="pm-foot">
          {block ? (
            <span className="pm-read" style={{ fontSize: 12.5 }}><Icon name="lock" size={14} /> You can see this task but not change it. <button type="button" className="pj5-why" onClick={() => onNotice(block)}>Why?</button></span>
          ) : <span />}
          <div style={{ display: 'flex', gap: 8 }}>
            <button onClick={onClose} className="v4-btn v4-btn--secondary v4-btn--sm">{canManage ? 'Cancel' : 'Close'}</button>
            {canManage && <button onClick={save} disabled={saving || !title.trim()} className="v4-btn v4-btn--primary v4-btn--sm">{saving ? 'Saving…' : 'Save'}</button>}
          </div>
        </div>
      </div>
    </div>
  )
}
