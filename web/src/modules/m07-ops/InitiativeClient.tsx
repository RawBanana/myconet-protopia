'use client'

import BackLayer from '@/core/components/BackLayer'
import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { Button, Icon, PageHeader, StatusPill, statusFromDb } from '@/core/components/v4'
import { CircleSeal } from '@/core/components/v4/CircleSeal'
import { useCircles } from '@/core/components/CirclesProvider'
import { createClient } from '@/core/lib/supabase/client'
import { fmtDate, plural } from '@/core/lib/format'
import { fmtTaskWhen, isTaskOverdue } from '@/core/lib/tasks'
import { canMoveProject, type CircleDirectory, type PermissionNotice } from '@/core/lib/ops-permissions'
import { InitiativeModal } from './InitiativeModal'
import { InitiativeBar } from './InitiativesTab'
import { PermissionNoticeModal } from './PermissionNoticeModal'
import { PersonAvatar } from './PersonPicker'
import { ProjectModal } from './ProjectModal'
import { tagSuggestions } from './TagPicker'
import { TaskModal, onTaskChange, type TaskPerson, type TaskProjectOption, type TaskTeamOption } from './TaskModal'
import type { Deliverable, Project } from './types'
import { INITIATIVE_STATUSES, canEditInitiative, initiativeProgress, isPastTarget, type Initiative } from './lib/initiatives'
import { setTaskInitiative } from './lib/initiatives-data'
import './ops-v4.css'
import './initiatives.css'

/** A card of the board in this project: a bigger task, or a task of its own */
type Item = { kind: 'task'; id: string; title: string; status: string; circle: string | null; who: string | null; due: string | null; time: null; row: Project }
  | { kind: 'own'; id: string; title: string; status: string; circle: string | null; who: string | null; due: string | null; time: string | null; row: Deliverable }

const ORDER = ['in_progress', 'review', 'backlog', 'pending', 'later', 'paused', 'done']
const asItems = (projects: Project[], tasks: Deliverable[]): Item[] => [
  ...projects.map((p): Item => ({ kind: 'task', id: p.id, title: p.title, status: p.status, circle: p.circle ?? null, who: p.lead_user_id ?? null, due: p.deadline ?? null, time: null, row: p })),
  ...tasks.filter(t => !t.project_id).map((t): Item => ({ kind: 'own', id: t.id, title: t.title, status: t.status, circle: t.circle ?? null, who: t.assignee_id, due: t.due_date, time: t.due_time ?? null, row: t })),
]

/**
 * A project's page (/operations/projects/<id>): what it's for, its lead, dates and progress, and its tasks by circle.
 * Tasks open in the board's own windows, so what they can do and who may change them is the same here as there.
 */
export default function InitiativeClient({ initiative: initial, initiatives, projects: projectsIn, tasks: tasksIn, people, teams, projectOptions, circleDirectory, userId, userRole, leadCircles }: {
  initiative: Initiative
  initiatives: Initiative[]
  projects: Project[]
  tasks: Deliverable[]
  people: TaskPerson[]
  teams: TaskTeamOption[]
  projectOptions: TaskProjectOption[]
  circleDirectory: CircleDirectory
  userId: string
  userRole: string
  leadCircles: string[]
}) {
  const circles = useCircles()
  const router = useRouter()
  const [initiative, setInitiative] = useState(initial)
  const [projects, setProjects] = useState(projectsIn)
  const [tasks, setTasks] = useState(tasksIn)
  // Fresh rows from the server (router.refresh() after a save) replace this page's copy, as on the board
  const [seen, setSeen] = useState({ initial, projectsIn, tasksIn })
  if (seen.initial !== initial || seen.projectsIn !== projectsIn || seen.tasksIn !== tasksIn) {
    setSeen({ initial, projectsIn, tasksIn })
    setInitiative(initial); setProjects(projectsIn); setTasks(tasksIn)
  }
  useEffect(() => onTaskChange(c => {
    if (c.kind === 'deleted') setTasks(prev => prev.filter(t => t.id !== c.id))
    else setTasks(prev => prev.some(t => t.id === c.task.id) ? prev.map(t => (t.id === c.task.id ? { ...t, ...c.task } : t)) : [...prev, c.task])
  }), [])

  const [editing, setEditing] = useState(false)
  const [adding, setAdding] = useState(false)
  const [newTask, setNewTask] = useState(false)
  const [openTask, setOpenTask] = useState<Deliverable | null>(null)
  const [openProjectId, setOpenProjectId] = useState<string | null>(null)
  const [notice, setNotice] = useState<PermissionNotice | null>(null)
  const [error, setError] = useState('')

  const canEdit = canEditInitiative(initiative, userId, userRole)
  const projectById = new Map(projects.map(p => [p.id, p]))
  const refOf = (t: Deliverable) => (t.project_id && projectById.get(t.project_id)) || { circle: t.circle ?? null, created_by: t.created_by ?? null, lead_user_id: null }
  const canEditTask = (t: Deliverable) => canMoveProject(refOf(t), userId, userRole, leadCircles, circles)
  const canEditItem = (i: Item) => (i.kind === 'task' ? canMoveProject(i.row, userId, userRole, leadCircles, circles) : canEditTask(i.row))
  const canAddTasks = ['admin', 'circle_lead', 'project_lead'].includes(userRole)

  const all = asItems(projects, tasks)
  const mine = all.filter(i => i.row.initiative_id === initiative.id).sort((a, b) => ORDER.indexOf(a.status) - ORDER.indexOf(b.status))
  const p = initiativeProgress(initiative.id, projects, tasks)
  const past = isPastTarget(initiative)
  const nameOf = (id: string | null) => people.find(x => x.id === id)
  const lead = nameOf(initiative.lead_user_id)
  const team = p.people.filter(id => id !== initiative.lead_user_id).map(nameOf).filter((x): x is TaskPerson => !!x)
  const statusLabel = INITIATIVE_STATUSES.find(s => s.key === initiative.status)?.label
  const groups = [...circles.slugs.filter(c => mine.some(i => i.circle === c)), null]
    .map(c => ({ circle: c, items: mine.filter(i => (c ? i.circle === c : !i.circle || !circles.has(i.circle))) }))
    .filter(g => g.items.length)
  const tagOptions = tagSuggestions([...projects, ...tasks])
  const openProject = openProjectId ? projectById.get(openProjectId) : undefined

  function place(item: Item, to: string | null) {
    if (item.kind === 'task') setProjects(prev => prev.map(x => (x.id === item.id ? { ...x, initiative_id: to } : x)))
    else setTasks(prev => prev.map(x => (x.id === item.id ? { ...x, initiative_id: to } : x)))
  }
  async function takeOut(item: Item) {
    setError('')
    const failed = await setTaskInitiative(createClient(), item.kind, item.id, null)
    if (failed) { setError(`“${item.title}” is still in the project. ${failed}`); return }
    place(item, null)
    router.refresh()
  }

  return (
    <div className="v4-page v4-page--wide v4-ops">
      <PageHeader back={{ href: '/operations?tab=projects', label: 'Projects' }} eyebrow={`Project · ${statusLabel}`} title={initiative.title}
        actions={canEdit ? <Button variant="secondary" icon="pencil" onClick={() => setEditing(true)}>Edit project</Button> : undefined} />
      {initiative.description && <p className="in-about">{initiative.description}</p>}

      <div className="in-facts">
        <div><span className="in-label">Lead</span><span className="in-lead">{lead ? <><PersonAvatar name={lead.name} src={lead.avatar_url} size={24} />{lead.name}</> : <em>No lead yet</em>}</span></div>
        <div><span className="in-label">Dates</span>
          {initiative.start_date || initiative.target_date
            ? <span className={past ? 'ops4-late' : undefined}>{initiative.start_date && initiative.target_date ? `${fmtDate(initiative.start_date, 'day', { yearIfOther: true })} → ${fmtDate(initiative.target_date, 'day', { yearIfOther: true })}`
                : initiative.target_date ? `By ${fmtDate(initiative.target_date, 'day', { yearIfOther: true })}` : `From ${fmtDate(initiative.start_date, 'day', { yearIfOther: true })}`}{past && ' · past its date'}</span>
            : <em>No dates yet</em>}
        </div>
        <div><span className="in-label">Progress</span><InitiativeBar done={p.stepsDone} total={p.steps} pct={p.pct} />{p.late > 0 && <span className="ops4-late" style={{ fontSize: 12 }}>{p.late} late</span>}</div>
        <div><span className="in-label">Also on it</span><span className="in-lead">{team.length ? <>{team.slice(0, 6).map(x => <span key={x.id} title={x.name}><PersonAvatar name={x.name} src={x.avatar_url} size={24} /></span>)}{team.length > 6 && `+${team.length - 6}`}</> : <em>Nobody yet</em>}</span></div>
      </div>

      <div className="in-bartop">
        <h2>{mine.length ? plural(mine.length, 'task') : 'Tasks'}{groups.length > 1 ? ` across ${plural(groups.length, 'circle')}` : ''}</h2>
        {canAddTasks && <div>
          <Button variant="secondary" size="sm" icon="tasks" onClick={() => setAdding(true)}>Add tasks from the board</Button>
          <Button variant="primary" size="sm" icon="plus" onClick={() => setNewTask(true)}>New task</Button>
        </div>}
      </div>
      {error && <div className="pj5-error" role="alert" style={{ marginBottom: 12 }}>{error}</div>}
      {mine.length === 0 && <div className="in-none">No tasks in this project yet.{canAddTasks ? ' Add some from the board, or make a new one.' : ''}</div>}
      {groups.map(g => (
        <section key={g.circle ?? 'none'} className="in-group">
          <h3>{g.circle ? <><CircleSeal slug={g.circle} size={20} />{circles.meta(g.circle).label}</> : 'No circle'} <small>{g.items.filter(i => i.status === 'done').length}/{g.items.length} done</small></h3>
          <ul className="in-list">
            {g.items.map(i => {
              const who = nameOf(i.who)
              const late = isTaskOverdue(i.due, i.time, i.status)
              const subs = i.kind === 'task' ? tasks.filter(t => t.project_id === i.id && !t.needs_review) : []
              return (
                <li key={i.id} className={`in-task${i.status === 'done' ? ' is-done' : ''}`}>
                  <button type="button" className="in-open" onClick={() => (i.kind === 'task' ? setOpenProjectId(i.id) : setOpenTask(i.row))}>
                    <span>
                      <b>{i.title}</b>
                      <small>
                        {i.kind === 'own' && i.row.needs_review && <span>Draft</span>}
                        {subs.length > 0 && <span>{subs.filter(s => s.status === 'done').length}/{subs.length} subtasks</span>}
                        {i.due && <span className={late ? 'ops4-late' : undefined}>{late ? 'late · ' : ''}{fmtTaskWhen(i.due, i.time)}</span>}
                      </small>
                    </span>
                    <StatusPill status={statusFromDb(i.status)} />
                  </button>
                  {who && <span title={who.name}><PersonAvatar name={who.name} src={who.avatar_url} size={26} /></span>}
                  {canEditItem(i) && <button type="button" className="in-out" onClick={() => takeOut(i)} title="Take out of this project" aria-label={`Take “${i.title}” out of this project`}><Icon name="x" size={16} /></button>}
                </li>
              )
            })}
          </ul>
        </section>
      ))}

      <PermissionNoticeModal notice={notice} directory={circleDirectory} onClose={() => setNotice(null)} />
      {editing && (
        <InitiativeModal initiative={initiative} people={people} userId={userId} onClose={() => setEditing(false)}
          onSaved={i => { setInitiative(i); setEditing(false); router.refresh() }}
          onDeleted={() => router.push('/operations?tab=projects')} />
      )}
      {adding && (
        <AddTasks items={all.filter(i => i.row.initiative_id !== initiative.id && i.status !== 'done' && canEditItem(i))}
          initiatives={initiatives} to={initiative} onPlaced={i => place(i, initiative.id)}
          onClose={() => { setAdding(false); router.refresh() }} />
      )}
      {openProject && (
        <ProjectModal key={openProject.id} project={openProject} subtasks={tasks.filter(t => t.project_id === openProject.id)}
          userId={userId} userRole={userRole} leadCircles={leadCircles} people={people} teams={teams} tagSuggestions={tagOptions} initiatives={initiatives}
          covered={!!openTask} onClose={() => setOpenProjectId(null)}
          onSaved={x => { setProjects(prev => prev.map(y => (y.id === x.id ? x : y))); setOpenProjectId(null) }}
          onOpenSubtask={setOpenTask} onNotice={setNotice} />
      )}
      {(openTask || newTask) && (
        <TaskModal
          task={openTask ?? {
            id: '', title: '', status: 'backlog', project_id: null, initiative_id: initiative.id, assignee_id: null, due_date: null, progress: 0,
            circle: leadCircles[0] ?? null, team_id: null, priority: 'none', notes: null,
          }}
          canManage={openTask ? canEditTask(openTask) : true}
          userId={userId} people={people} projects={projectOptions} teams={teams} tagSuggestions={tagOptions} initiatives={initiatives}
          onClose={() => { setOpenTask(null); setNewTask(false) }}
          onSaved={() => { setOpenTask(null); setNewTask(false); router.refresh() }}
          onDeleted={() => { setOpenTask(null); router.refresh() }}
        />
      )}
    </div>
  )
}

/** Pick tasks already on the board (the ones this person may change) and put them in the project together */
function AddTasks({ items, initiatives, to, onPlaced, onClose }: {
  items: Item[]
  initiatives: Initiative[]
  to: Initiative
  onPlaced: (item: Item) => void
  onClose: () => void
}) {
  const circles = useCircles()
  const [q, setQ] = useState('')
  const [picked, setPicked] = useState<Set<string>>(new Set())
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  useEffect(() => {
    const h = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', h)
    return () => window.removeEventListener('keydown', h)
  }, [onClose])
  const words = q.trim().toLowerCase().split(/\s+/).filter(Boolean)
  const about = (i: Item) => [circles.has(i.circle) && i.circle ? circles.meta(i.circle).label : 'No circle', initiatives.find(x => x.id === i.row.initiative_id)?.title].filter(Boolean).join(' · now in ')
  const shown = items.filter(i => { const hay = `${i.title} ${about(i)}`.toLowerCase(); return words.every(w => hay.includes(w)) })
    // Tasks in no project yet come first
    .sort((a, b) => Number(!!a.row.initiative_id) - Number(!!b.row.initiative_id) || a.title.localeCompare(b.title))

  async function add() {
    setSaving(true); setError('')
    const failed: string[] = []
    for (const i of items.filter(x => picked.has(x.id))) {
      if (await setTaskInitiative(createClient(), i.kind, i.id, to.id)) failed.push(i.title)
      else { onPlaced(i); setPicked(prev => { const n = new Set(prev); n.delete(i.id); return n }) }
    }
    setSaving(false)
    if (failed.length) setError(`Not added: ${failed.join(', ')}. The database didn’t allow it for your account.`)
    else onClose()
  }

  return (
    <div className="pm-back" onClick={onClose}><BackLayer onBack={onClose} />
      <div role="dialog" aria-modal="true" aria-label={`Add tasks to ${to.title}`} className="pm-dialog" onClick={e => e.stopPropagation()}>
        <div className="pm-head">
          <div className="pj5-label">Add tasks to {to.title}</div>
          <button type="button" onClick={onClose} aria-label="Close" className="tm5-close"><Icon name="x" size={20} /></button>
        </div>
        <div className="pm-body">
          <input type="search" autoFocus value={q} onChange={e => setQ(e.target.value)} placeholder="Search tasks or circles" aria-label="Search tasks or circles" className="v4-input pj5-field" />
          <ul className="in-pick">
            {shown.map(i => (
              <li key={i.id}><label>
                <input type="checkbox" checked={picked.has(i.id)} onChange={() => setPicked(prev => { const n = new Set(prev); if (n.has(i.id)) n.delete(i.id); else n.add(i.id); return n })} />
                <span>{i.title}<small>{about(i)}</small></span>
              </label></li>
            ))}
            {shown.length === 0 && <li className="in-none">No tasks you can add here.</li>}
          </ul>
        </div>
        {error && <div className="pj5-error tm5-error" role="alert">{error}</div>}
        <div className="pm-foot">
          <span className="in-sure">{picked.size ? `${picked.size} picked` : ''}</span>
          <div style={{ display: 'flex', gap: 8 }}>
            <button type="button" onClick={onClose} className="v4-btn v4-btn--secondary v4-btn--sm">Cancel</button>
            <button type="button" onClick={add} disabled={saving || !picked.size} className="v4-btn v4-btn--primary v4-btn--sm">{saving ? 'Adding…' : 'Add'}</button>
          </div>
        </div>
      </div>
    </div>
  )
}
