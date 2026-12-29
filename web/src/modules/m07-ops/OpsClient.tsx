'use client'
import { Fragment, useEffect, useRef, useState, type ReactNode } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import { createClient } from '@/core/lib/supabase/client'
import { useCircles } from '@/core/components/CirclesProvider'
import { PROJECT_KANBAN_COLUMNS } from '@/core/lib/project-status'
import { canMoveProject, projectEditBlock, type CircleDirectory, type PermissionNotice } from '@/core/lib/ops-permissions'
import { DeliverablesTab } from './DeliverablesTab'
import { UpdatesTab } from './UpdatesTab'
import { CirclesTab } from './CirclesTab'
import { PermissionNoticeModal } from './PermissionNoticeModal'
import { isTaskOverdue, taskDate } from '@/core/lib/tasks'
import type { Project, Deliverable, ProjectUpdate, SubscriberProfile, AgentSuggestion, PmAction } from './types'
import { ToDecidePanel, usePmLink } from './DecisionList'
import type { DecisionRow } from './lib/decisions'
import { TaskModal, onTaskChange, type TaskPerson, type TaskProjectOption, type TaskTeamOption } from './TaskModal'
import { tagSuggestions } from './TagPicker'
import { ProjectModal } from './ProjectModal'
import { InitiativesTab } from './InitiativesTab'
import { canStartInitiative, type Initiative } from './lib/initiatives'
import { setTaskInitiative } from './lib/initiatives-data'
import { Button, InlineIcon, Icon, type IconName } from '@/core/components/v4'
import { CircleSeal } from '@/core/components/v4/CircleSeal'
import { fmtDate, plural } from '@/core/lib/format'
import { CircleFilter, parseCircleParam, setCircleParam } from '@/core/components/v4/CircleFilter'
import { rememberSectionUrl } from '@/core/lib/section-return'
import './ops-v4.css'
import { FilterChips, OpsField, OpsMenu, OpsMenuItem } from './OpsMenu'
import { CardControls, type CardChange } from './CardControls'
import { OrderQuestions, PlaceDialog, PlaceTag, type Target } from './OrderPlace'
import { headParts, itemOfCard, itemOfTask, placer, questions, sorted, type BoardOrder, type OrderItem } from './lib/order'
import { type Person, V4ProjectCard, V4TaskCard } from './BoardCards'

// The main board's columns: the Kanban ones, then Paused (v4.33.6), so paused and merged projects can be seen and
// dragged back. Projects only: a task can't be paused, so tasks can't be dropped there.
// Focus mode (Protopia's board review, 28 Nov: "only shows to do, in progress, to review and done instead of all status
// columns"): the columns where work happens. A switch on the board, off by default; the full board stays as it is.
const FOCUS_COLUMNS = ['backlog', 'in_progress', 'review', 'done']

// Done stays the last column, on the far right (v4.127.0: Oscar, "we should be able to see the done column on the far
// right of the ops board"), so Paused sits just before it.
const BOARD_COLUMNS: { key: string; label: string; color: string }[] = [
  ...PROJECT_KANBAN_COLUMNS.filter(c => c.key !== 'done'),
  { key: 'paused', label: 'Paused', color: '#a1a1aa' },
  ...PROJECT_KANBAN_COLUMNS.filter(c => c.key === 'done'),
]

// ─── Types ───────────────────────────────────────────────────────────────────

interface OpsClientProps {
  projects: Project[]
  deliverables: Deliverable[]
  updates: ProjectUpdate[]
  activeCount: number
  deliverableCount: number
  doneCount: number
  atRiskCount: number
  isAdmin: boolean
  userId: string | null
  userRole: string
  leadCircles: string[]
  projectSubscribers: Record<string, SubscriberProfile[]>
  userProfiles: Record<string, { first_name: string | null; username: string | null }>
  canPropose: boolean
  circleDirectory: CircleDirectory
  initialTab: OpsTab
  /** Meetings per circle this person can read; null when Meetings is off */
  meetingCounts: Record<string, number> | null
  /** ?circle= : the board opens filtered to it (the circles' Project manager buttons) */
  initialCircle: string | null
  /** A row above the board: how each part is doing (modules/lights), for the team */
  lights?: React.ReactNode
  pmSuggestions: AgentSuggestion[]
  /** Everything to decide (v4.114.0): drafts and tasks with the project manager's suggestions */
  decisions?: DecisionRow[]
  pmActions: PmAction[]
  /** Open this task's pop-up on arrival (/operations?task=<id>) */
  initialTaskId?: string | null
  /** For the task pop-up */
  people?: TaskPerson[]
  projectOptions?: TaskProjectOption[]
  teams?: TaskTeamOption[]
  /** Ops › Circles: each circle's org-chart unit and its members (v4.35.0) */
  circleUnits?: { id: string; circle: string }[]
  circleMembers?: import('@/modules/m17-org/types').OrgMember[]
  /** Projects (with loose tasks) or every task (v4.38.0) */
  initialView?: 'projects' | 'tasks'
  /** The projects, the layer above tasks; null when they can't be read (a visitor), and the board shows none */
  initiatives?: Initiative[] | null
  /** The order of events and what people said against it (lib/order.ts); null when it can't be read: the board stands by date */
  boardOrder?: BoardOrder | null
}

type OpsTab = 'board' | 'projects' | 'tasks' | 'updates' | 'circles'

// The toolbar shows the three views of the work; what's looked at less often is under More
const VIEWS: { key: OpsTab; label: string; icon: IconName }[] = [
  { key: 'board', label: 'Board', icon: 'board' },
  { key: 'projects', label: 'Projects', icon: 'grid' },
  { key: 'tasks', label: 'List', icon: 'list' },
]
const MORE_VIEWS: { key: OpsTab; label: string; icon: IconName; hint: string }[] = [
  { key: 'updates', label: 'Updates', icon: 'chat', hint: 'The latest notes on tasks' },
  { key: 'circles', label: 'Circles', icon: 'circles', hint: 'Each circle’s tasks and people' },
]
const ROLE_LABEL = { all: 'Everything', lead: 'I lead', member: 'I’m in', subscriber: 'I watch' } as const
const DUE_DAYS = [0, 3, 7, 14, 30, 90]
const dueLabel = (n: number) => (n === 0 ? 'Due today' : `Due within ${n} days`)

// ─── Main Component ──────────────────────────────────────────────────────────

export default function OpsClient({
  projects, deliverables: initialDeliverables, updates,
  activeCount, deliverableCount, doneCount, atRiskCount,
  isAdmin, userId, userRole, leadCircles,
  projectSubscribers, userProfiles, canPropose, circleDirectory, initialTab, meetingCounts,
  initialCircle, lights, pmSuggestions, pmActions, decisions = [], initialTaskId = null, people = [], projectOptions = [], teams = [],
  circleUnits = [], circleMembers = [], initialView = 'projects', initiatives = null, boardOrder = null,
}: OpsClientProps) {
  const circles = useCircles()
  const router = useRouter()
  // The tab and filters start from the browser's address, not the server's first render: after Back, Next can reuse the
  // page it rendered before the filters were picked, but the address (kept current below) says what was on.
  const sp = useSearchParams()
  const at = {
    tab: sp.get('tab'), circle: sp.get('circle'), view: sp.get('view'), team: sp.get('team'), due: sp.get('due'),
    who: sp.get('who'), role: sp.get('role'), late: sp.get('late') === '1', drafts: sp.get('drafts') === '1',
    focus: sp.get('focus') === '1', tag: sp.get('tag'), project: sp.get('project'), hideDone: sp.get('done') === '0', q: sp.get('q'), byDate: sp.get('sort') === 'date',
  }
  const [activeTab, setActiveTab] = useState<OpsTab>(() => {
    const tab = (['board', 'projects', 'tasks', 'updates', 'circles'] as const).find(t => t === at.tab) ?? initialTab
    return tab === 'projects' && !initiatives ? 'board' : tab
  })
  // Phones opening on the List (design review) waits on Oscar (handoff note, 2026-11-22); the board stays the default.
  const [notice, setNotice] = useState<PermissionNotice | null>(null)
  const [boardProjects, setBoardProjects] = useState<Project[]>(projects)
  const [draggingId, setDraggingId] = useState<string | null>(null)
  const [dropTarget, setDropTarget] = useState<string | null>(null)
  // The circle filter: several circles at once ([] = all), kept in the address as ?circle=a,b (v4.68.0)
  const [selectedCircles, setSelectedCircles] = useState<string[]>(() => parseCircleParam(at.circle ?? initialCircle, s => circles.has(s)))
  // The subcircle filter (v4.127.0: Oscar, "to operations page plz add a subcircle filter"): '' is every subcircle.
  // Changing circles drops a subcircle that isn't in them.
  const [selectedTeam, setSelectedTeam] = useState(() => (at.team && teams.some(x => x.id === at.team) ? at.team : ''))
  function pickCircles(next: string[]) {
    setSelectedCircles(next); setCircleParam(next); rememberSectionUrl()
    if (selectedTeam && next.length && !next.includes(teams.find(x => x.id === selectedTeam)?.circle ?? '')) setSelectedTeam('')
  }
  const teamChoices = teams.filter(x => !selectedCircles.length || selectedCircles.includes(x.circle))
  // One circle chosen: new tasks start in it, and the project manager panel shows it (as with the old single filter)
  const selectedCircle = selectedCircles.length === 1 ? selectedCircles[0] : null
  // Who decides the project manager's suggestions for a circle: admins and that circle's leads
  const canDecide = (c: string) => userRole === 'admin' || (userRole === 'circle_lead' && leadCircles.includes(c))
  const pmCounts: Record<string, number> = {}
  for (const sg of pmSuggestions) if (canDecide(sg.circle)) pmCounts[sg.circle] = (pmCounts[sg.circle] ?? 0) + 1
  const [myRole, setMyRole] = useState<'all' | 'lead' | 'member' | 'subscriber'>(() => (['lead', 'member', 'subscriber'] as const).find(r => r === at.role) ?? 'all')
  const [overdueOnly, setOverdueOnly] = useState(at.late)
  // Due within (Oscar: "a button on the operations filters that says due within (drop down) days"): null is any time;
  // 0 is today; N is today up to N days from now
  const [dueWithin, setDueWithin] = useState<number | null>(() => { const n = Number(at.due); return at.due !== null && DUE_DAYS.includes(n) ? n : null })
  // Whose tasks (Oscar: "only see tasks they are tagged with. They can also select another user to see the tasks that
  // user is responsible for"): '' is everyone, otherwise a person's id; their own id reads "Me"
  const [person, setPerson] = useState(at.who ?? '')
  // The board shows projects (with the tasks that have no project), or every task on its own (v4.38.0, ?view=tasks)
  const [view, setView] = useState<'projects' | 'tasks'>(at.view === 'tasks' ? 'tasks' : at.view === null ? initialView : 'projects')
  function pickView(v: 'projects' | 'tasks') {
    setView(v)
    const url = new URL(window.location.href)
    if (v === 'tasks') url.searchParams.set('view', 'tasks'); else url.searchParams.delete('view')
    // Keep Next's history state (a null state makes Back reload the page)
    window.history.replaceState(window.history.state, '', url.toString())
    rememberSectionUrl()
  }
  const [newTask, setNewTask] = useState(false)
  // Drafts to confirm (one place, decision #48): folded into the line under the toolbar until someone opens it. A link to
  // /operations#pm opens it. The pills slid in it count down at once
  const pmLinked = usePmLink()
  const [draftsToggled, setDraftsToggled] = useState<boolean | null>(null)
  const draftsOpen = draftsToggled ?? pmLinked
  const [pilled, setPilled] = useState<Set<string>>(() => new Set())
  const onPill = (id: string, d: unknown) => setPilled(prev => { const n = new Set(prev); if (d) n.add(id); else n.delete(id); return n })
  // Focus mode: only To do · In progress · Review · Done (?focus=1)
  const [focus, setFocus] = useState(at.focus)
  // One tag at a time ('' is every task), ?tag=
  const [tagFilter, setTagFilter] = useState(at.tag ?? '')
  // One project at a time, ?project=: '' is every task, 'none' the tasks in no project
  const [projectFilter, setProjectFilter] = useState(() => (at.project === 'none' || initiatives?.some(i => i.id === at.project) ? at.project ?? '' : ''))
  const [draftsOnly, setDraftsOnly] = useState(at.drafts)
  // Protopia's board review, 15 Dec: "we should have a hide done tab" and "you can't search on this". Hide done drops the
  // Done column (?done=0); the search box matches a card's name, description or notes, and a task's subtasks (?q=)
  const [hideDone, setHideDone] = useState(at.hideDone)
  const [search, setSearch] = useState(at.q ?? '')
  // By the order of events unless someone asks for dates (?sort=date)
  const [byDate, setByDate] = useState(at.byDate)
  const [asking, setAsking] = useState(false)
  const [placing, setPlacing] = useState<{ target: Target; why: string } | null>(null)
  // Select several cards and move them at once (board review, 15 Dec: "there's no way of bulk moving"). It's also the way to
  // move a card on a touch screen, where dragging doesn't work. Keys: a task's id, or task:<id> for a subtask / own task
  const [selecting, setSelecting] = useState(false)
  const [picked, setPicked] = useState<Set<string>>(new Set())
  const [bulkBusy, setBulkBusy] = useState(false)
  const togglePick = (key: string) => setPicked(prev => { const n = new Set(prev); if (n.has(key)) n.delete(key); else n.add(key); return n })
  function stopSelecting() { setSelecting(false); setPicked(new Set()) }
  // The tab and filters live in the address too (Oscar: "when a user filters something on operations, and then clicks into
  // a task where a new page opens, if the user presses back, … load the page the same way it was"), as ?circle= and ?view=
  // already did. replaceState: no new history entry per change, so Back still leaves the board.
  useEffect(() => {
    const url = new URL(window.location.href)
    const put = (k: string, v: string | null) => { if (v) url.searchParams.set(k, v); else url.searchParams.delete(k) }
    put('tab', activeTab === 'board' ? null : activeTab)
    put('team', selectedTeam || null)
    put('due', dueWithin === null ? null : String(dueWithin))
    put('who', person || null)
    put('role', myRole === 'all' ? null : myRole)
    put('late', overdueOnly ? '1' : null)
    put('drafts', draftsOnly ? '1' : null)
    put('focus', focus ? '1' : null)
    put('tag', tagFilter || null)
    put('project', projectFilter || null)
    put('done', hideDone ? '0' : null)
    put('q', search.trim() || null)
    put('sort', byDate ? 'date' : null)
    if (url.toString() !== window.location.href) window.history.replaceState(window.history.state, '', url.toString())
    // … and the way back to the board from a task's page keeps them (the top bar's arrow, "← Operations")
    rememberSectionUrl()
  }, [activeTab, selectedTeam, dueWithin, person, myRole, overdueOnly, draftsOnly, selectedCircles, view, focus, tagFilter, projectFilter, hideDone, search, byDate])
  const [boardTasks, setBoardTasks] = useState<Deliverable[]>(initialDeliverables)
  // Fresh rows from the server (router.refresh() after a save anywhere on the page) replace the board's copy, so a card
  // moves even when the change was made outside the board: the Drafts panel's task window, the List, another tab
  // (Protopia board review, 28 Nov: "when we change status in task popup window it doesnt move it immediately")
  const [seenRows, setSeenRows] = useState({ deliverables: initialDeliverables, projects })
  if (seenRows.deliverables !== initialDeliverables || seenRows.projects !== projects) {
    setSeenRows({ deliverables: initialDeliverables, projects })
    setBoardTasks(initialDeliverables)
    setBoardProjects(projects)
  }
  // A task saved or deleted in any task window on this page (TaskModal tells the page), at once
  useEffect(() => onTaskChange(change => {
    if (change.kind === 'deleted') setBoardTasks(prev => prev.filter(x => x.id !== change.id))
    else setBoardTasks(prev => prev.some(x => x.id === change.task.id) ? prev.map(x => (x.id === change.task.id ? { ...x, ...change.task } : x)) : [...prev, change.task])
  }), [])
  const projectsById = new Map(boardProjects.map(p => [p.id, p]))
  // Who may change a task: its project's leads, or for a task with no project the same rule by its circle
  // (core/lib/ops-permissions.ts; the database checks it again)
  const taskRef = (t: Deliverable) => (t.project_id && projectsById.get(t.project_id)) || { circle: t.circle ?? null, created_by: t.created_by ?? null, lead_user_id: null }
  const canEditTask = (t: Deliverable) => canMoveProject(taskRef(t), userId, userRole, leadCircles, circles)

  // The task pop-up, on the board (a task with no project; /ops?task=<id> opens it too)
  const [openTask, setOpenTask] = useState<Deliverable | null>(() => (initialTaskId ? initialDeliverables.find(d => d.id === initialTaskId) ?? null : null))
  // A bigger task's window (Protopia's board review: a pop-up first, then Open full page)
  const [openProject, setOpenProject] = useState<Project | null>(null)
  const openProjectLive = openProject ? boardProjects.find(p => p.id === openProject.id) ?? openProject : null
  function closeTask() {
    setOpenTask(null)
    // Leave the board's address as it was, without ?task=
    const url = new URL(window.location.href)
    if (url.searchParams.has('task')) { url.searchParams.delete('task'); window.history.replaceState(window.history.state, '', url.toString()) }
  }

  async function moveTask(taskId: string, newStatus: string) {
    const t = boardTasks.find(x => x.id === taskId)
    // Tasks have no Ideas column
    // A task can be an Idea (v4.122.0) or Later (v4.123.0); it still can't be paused
    if (!t || t.status === newStatus || newStatus === 'paused') return
    const p = taskRef(t)
    const block = projectEditBlock(p, userId, userRole, leadCircles, circles)
    if (block) { setNotice(block); return }
    // Moving a draft confirms it (the database does it too: edit_confirms_draft)
    setBoardTasks(prev => prev.map(x => x.id === taskId ? { ...x, status: newStatus, needs_review: false } : x))
    const supabase = createClient()
    const { data, error } = await supabase.from('deliverables').update({ status: newStatus }).eq('id', taskId).select('id')
    if (error || !data?.length) {
      setBoardTasks(prev => prev.map(x => x.id === taskId ? { ...x, status: t.status, needs_review: t.needs_review } : x))
      setNotice({
        title: "That move didn't save",
        message: error?.message ?? 'The database didn’t allow this change for your account. Ask a lead of this circle or an admin to move it.',
        circle: circles.has(t.circle ?? p.circle) ? (t.circle ?? p.circle ?? null) : null,
      })
    } else {
      router.refresh()
    }
  }

  async function moveProject(projectId: string, newStatus: string) {
    const p = boardProjects.find(x => x.id === projectId)
    if (!p || p.status === newStatus) return
    const block = projectEditBlock(p, userId, userRole, leadCircles, circles)
    if (block) { setNotice(block); return }
    setBoardProjects(prev => prev.map(x => x.id === projectId ? { ...x, status: newStatus } : x))
    const supabase = createClient()
    // RLS rejects silently (0 rows, no error), so ask for the row back to tell
    const { data, error } = await supabase.from('projects').update({ status: newStatus }).eq('id', projectId).select('id')
    if (error || !data?.length) {
      setBoardProjects(prev => prev.map(x => x.id === projectId ? { ...x, status: p.status } : x))
      setNotice({
        title: "That move didn't save",
        message: error?.message ?? 'The database didn’t allow this change for your account. Ask a lead of this circle or an admin to move it.',
        circle: circles.has(p.circle) ? p.circle : null,
      })
    } else {
      router.refresh()
    }
  }

  // A card's own pickers on a touch screen (CardControls): its person, date or priority; its status goes through the moves above
  const notSaved = (message: string | undefined) => setNotice({ title: 'That didn’t save', message: message ?? 'The database didn’t allow this change for your account. Ask a lead of this circle or an admin.', circle: null })
  async function editTaskCard(t: Deliverable, c: CardChange) {
    if (c.status) return moveTask(t.id, c.status)
    const who = c.person ? people.find(x => x.id === c.person) : undefined
    const changes = c.priority ? { priority: c.priority } : 'person' in c
      ? { assignee_id: c.person ?? null, assignee_name: null, ...(t.people?.includes(c.person ?? '') ? { people: t.people.filter(x => x !== c.person) } : {}) }
      : { due_date: c.due ?? null, ...(c.due ? {} : { due_time: null }) }
    const shown = 'person' in c ? { ...changes, assignee_username: null, user_profiles: who ? { first_name: who.name.split(' ')[0], username: who.username } : null } : changes
    // Changing a draft confirms it (the database does it too: edit_confirms_draft)
    setBoardTasks(prev => prev.map(x => (x.id === t.id ? { ...x, ...shown, needs_review: false } : x)))
    const { data, error } = await createClient().from('deliverables').update({ ...changes, needs_review: false }).eq('id', t.id).select('id')
    if (error || !data?.length) { setBoardTasks(prev => prev.map(x => (x.id === t.id ? t : x))); notSaved(error?.message) }
    else router.refresh()
  }
  async function editProjectCard(p: Project, c: CardChange) {
    if (c.status) return moveProject(p.id, c.status)
    const changes = 'person' in c
      ? { lead_user_id: c.person ?? null, ...(p.people?.includes(c.person ?? '') ? { people: p.people.filter(x => x !== c.person) } : {}) }
      : { deadline: c.due ?? null }
    setBoardProjects(prev => prev.map(x => (x.id === p.id ? { ...x, ...changes } : x)))
    const { data, error } = await createClient().from('projects').update(changes).eq('id', p.id).select('id')
    if (error || !data?.length) { setBoardProjects(prev => prev.map(x => (x.id === p.id ? p : x))); notSaved(error?.message) }
    else router.refresh()
  }

  // On a phone the board shows one column at a time: it opens on the first one with work in it, not on Later
  const board = useRef<HTMLDivElement>(null)
  const showColumn = (key: string, smooth = true) => {
    const col = board.current?.querySelector<HTMLElement>(`[data-col="${key}"]`)
    if (col && board.current) board.current.scrollTo({ left: col.offsetLeft - board.current.offsetLeft - 16, behavior: smooth ? 'smooth' : 'instant' })
  }
  const [column, setColumn] = useState('')
  const firstBusy = ['backlog', 'in_progress', 'review'].find(k => boardProjects.some(p => p.status === k) || boardTasks.some(t => t.status === k && !t.project_id)) ?? 'backlog'
  const opensOn = useRef(firstBusy)
  useEffect(() => {
    if (activeTab === 'board' && window.matchMedia('(max-width: 760px)').matches) showColumn(opensOn.current, false)
  }, [activeTab])

  async function moveMany(newStatus: string) {
    if (!newStatus || !picked.size) return
    setBulkBusy(true)
    for (const key of picked) {
      if (key.startsWith('task:')) await moveTask(key.slice(5), newStatus)
      else await moveProject(key, newStatus)
    }
    setBulkBusy(false)
    stopSelecting()
  }

  // Put the selected cards in a project together (or in none). A subtask follows its task, so it's left as it is
  async function placeMany(to: string) {
    if (!to || !picked.size) return
    setBulkBusy(true)
    const initiativeId = to === 'none' ? null : to
    let failed = '', refused = 0, subtasks = 0
    for (const key of picked) {
      const own = key.startsWith('task:')
      const id = own ? key.slice(5) : key
      if (own && boardTasks.find(t => t.id === id)?.project_id) { subtasks += 1; continue }
      const problem = await setTaskInitiative(createClient(), own ? 'own' : 'task', id, initiativeId)
      if (problem) { failed = problem; refused += 1 }
      else if (own) setBoardTasks(prev => prev.map(t => (t.id === id ? { ...t, initiative_id: initiativeId } : t)))
      else setBoardProjects(prev => prev.map(p => (p.id === id ? { ...p, initiative_id: initiativeId } : p)))
    }
    setBulkBusy(false)
    stopSelecting()
    if (refused || subtasks) setNotice({
      title: 'Some cards stayed where they were',
      message: [refused ? `${refused} didn’t save: ${failed}` : '', subtasks ? `${subtasks === 1 ? 'One is a subtask' : `${subtasks} are subtasks`}: a subtask is in its task’s project, so move the task instead.` : ''].filter(Boolean).join(' '),
      circle: null,
    })
    router.refresh()
  }

  const subtasksByProject = new Map<string, { total: number; done: number }>()
  for (const d of boardTasks) {
    if (!d.project_id) continue
    const e = subtasksByProject.get(d.project_id) ?? { total: 0, done: 0 }
    e.total += 1
    if (d.status === 'done') e.done += 1
    subtasksByProject.set(d.project_id, e)
  }

  const overdueToday = new Date(); overdueToday.setHours(0, 0, 0, 0)
  const overdueProjectIds = new Set(
    boardTasks
      .filter(d => d.project_id && d.due_date && !['done', 'review'].includes(d.status) && taskDate(d.due_date) < overdueToday)
      .map(d => d.project_id as string)
  )

  const myAssignedProjectIds = new Set(
    userId ? [
      ...boardTasks.filter(d => (d.assignee_id === userId || d.people?.includes(userId)) && d.project_id).map(d => d.project_id as string),
      ...boardProjects.filter(p => p.people?.includes(userId)).map(p => p.id),
    ] : []
  )
  const mySubscribedProjectIds = new Set(
    userId ? Object.entries(projectSubscribers).filter(([, subs]) => subs.some(s => s.user_id === userId)).map(([id]) => id) : []
  )
  const myInvolvedProjectIds = new Set([
    ...myAssignedProjectIds, ...mySubscribedProjectIds,
    ...(userId ? boardProjects.filter(p => p.lead_user_id === userId || p.created_by === userId).map(p => p.id) : []),
  ])

  // Due within: from today to the end of the last day in the range
  const dueEnd = dueWithin === null ? null : (() => { const d = new Date(overdueToday); d.setDate(d.getDate() + dueWithin); d.setHours(23, 59, 59, 999); return d })()
  const dueInRange = (due: string | null | undefined, time?: string | null) => {
    if (!dueEnd || !due) return false
    const d = taskDate(due, time)
    return d >= overdueToday && d <= dueEnd
  }
  // A task card (project) counts when its own deadline or one of its open subtasks is due in the range
  const dueProjectIds = new Set(dueEnd ? boardTasks.filter(d => d.project_id && d.status !== 'done' && dueInRange(d.due_date, d.due_time)).map(d => d.project_id as string) : [])

  // A task card (project) counts for a person when they lead it or one of its subtasks is theirs
  const personProjectIds = new Set(person ? boardTasks.filter(d => d.project_id && (d.assignee_id === person || d.people?.includes(person))).map(d => d.project_id as string) : [])

  // Tags in use on the board, to filter by and to pick from in the task window
  const tagOptions = tagSuggestions([...boardProjects, ...boardTasks])
  const usedTags = tagOptions.filter(t => [...boardProjects, ...boardTasks].some(r => r.tags?.some(x => x.toLowerCase() === t.toLowerCase())))
  const hasTag = (tags: string[] | null | undefined) => !tagFilter || !!tags?.some(x => x.toLowerCase() === tagFilter.toLowerCase())
  const inProject = (id: string | null | undefined) => !projectFilter || (projectFilter === 'none' ? !id : id === projectFilter)
  const initiativeTitle = (id: string | null | undefined) => (id ? initiatives?.find(i => i.id === id)?.title ?? null : null)
  // Every word typed must appear somewhere in the card (any order, any case)
  const words = search.trim().toLowerCase().split(/\s+/).filter(Boolean)
  const matches = (...texts: (string | null | undefined)[]) => {
    if (!words.length) return true
    const hay = texts.filter(Boolean).join(' ').toLowerCase()
    return words.every(w => hay.includes(w))
  }
  const subtaskText = new Map<string, string>()
  if (words.length) for (const d of boardTasks) if (d.project_id) subtaskText.set(d.project_id, `${subtaskText.get(d.project_id) ?? ''} ${d.title} ${d.notes ?? ''}`)

  const filteredProjects = boardProjects.filter(p => {
    if (view === 'tasks' || p.is_chores) return false
    if (!hasTag(p.tags) || !inProject(p.initiative_id)) return false
    if (!matches(p.title, p.description, initiativeTitle(p.initiative_id), subtaskText.get(p.id))) return false
    if (person && p.lead_user_id !== person && !p.people?.includes(person) && !personProjectIds.has(p.id)) return false
    if (overdueOnly && !overdueProjectIds.has(p.id)) return false
    if (dueEnd && !dueProjectIds.has(p.id) && !dueInRange(p.deadline)) return false
    if (selectedCircles.length && !(p.circle && selectedCircles.includes(p.circle))) return false
    if (selectedTeam && p.team_id !== selectedTeam) return false
    // I lead means the same in both views (Oscar asked what it showed: in Tasks it skipped the circles you lead): everything
    // in a circle you lead, and any task you lead or created. Being an admin doesn't count as leading every circle here
    // (a bug report, 15 Dec: "I LEAD" showed an admin everyone's tasks); admins still edit everything
    if (myRole === 'lead') return (!!p.circle && leadCircles.includes(p.circle)) || p.lead_user_id === userId || p.created_by === userId
    if (myRole === 'member') return myAssignedProjectIds.has(p.id)
    if (myRole === 'subscriber') return mySubscribedProjectIds.has(p.id)
    return true
  })

  // The circle filter's list: how many cards each circle has in this view, and the viewer's own circles first
  const circleCount = (c: string) => view === 'tasks'
    ? boardTasks.filter(t => (t.circle ?? (t.project_id ? projectsById.get(t.project_id)?.circle : null)) === c).length
    : boardProjects.filter(p => !p.is_chores && p.circle === c).length + boardTasks.filter(t => !t.project_id && t.circle === c).length
  const myUnitIds = new Set(circleMembers.filter(m => m.user_id === userId).map(m => m.unit_id))
  const myCircles = [...new Set([...leadCircles, ...circleUnits.filter(u => myUnitIds.has(u.id) && u.circle).map(u => u.circle as string)])]

  // Projects view: tasks with no project are cards of their own, a project's tasks are inside its card.
  // Tasks view: every task is a card, tagged with its project
  const filteredTasks = boardTasks.filter(t => {
    if (t.project_id && view === 'projects') return false
    if (!hasTag(t.tags)) return false
    const p = t.project_id ? projectsById.get(t.project_id) : null
    const initiativeId = p ? p.initiative_id : t.initiative_id
    if (!inProject(initiativeId)) return false
    if (!matches(t.title, t.notes, p?.title, initiativeTitle(initiativeId))) return false
    const circle = t.circle ?? p?.circle ?? null
    if (overdueOnly && !isTaskOverdue(t.due_date, t.due_time, t.status)) return false
    if (dueEnd && !dueInRange(t.due_date, t.due_time)) return false
    if (person && t.assignee_id !== person && !t.people?.includes(person)) return false
    if (selectedCircles.length && !(circle && selectedCircles.includes(circle))) return false
    // A subtask counts for the subcircle it's given to, or its task's
    if (selectedTeam && (t.team_id ?? p?.team_id ?? null) !== selectedTeam) return false
    if (myRole === 'lead') return (!!circle && leadCircles.includes(circle)) || (!!p && (p.lead_user_id === userId || p.created_by === userId)) || (!p && t.created_by === userId)
    if (myRole === 'member') return t.assignee_id === userId || (!!userId && !!t.people?.includes(userId))
    if (myRole === 'subscriber') return !!p && mySubscribedProjectIds.has(p.id)
    return true
  })
  // Tasks have no Ideas or Paused column
  const columns = (view === 'tasks' ? BOARD_COLUMNS.filter(c => c.key !== 'paused') : BOARD_COLUMNS)
    .filter(c => !focus || FOCUS_COLUMNS.includes(c.key))
    .filter(c => !hideDone || c.key !== 'done')

  const grouped = Object.fromEntries(
    BOARD_COLUMNS.map(col => [col.key, filteredProjects.filter(p => p.status === col.key)])
  )
  const groupedTasks = Object.fromEntries(
    BOARD_COLUMNS.map(col => [col.key, filteredTasks.filter(t => t.status === col.key)])
  )

  // Where each card stands in the order of events. A column's bigger tasks and tasks of their own are one list in it. Done
  // keeps its own order: what's finished has no turn any more
  const inOrder = boardOrder && !byDate ? boardOrder : null
  const spotOf = boardOrder ? placer(boardOrder, id => projectsById.get(id)?.initiative_id ?? null) : null
  type Row = { item: OrderItem; card: Project } | { item: OrderItem; task: Deliverable }
  const rowsIn = (key: string): (Row & { heading: string | null })[] => {
    const rows: Row[] = [...(grouped[key] ?? []).map(card => ({ item: itemOfCard(card), card })), ...(groupedTasks[key] ?? []).map(task => ({ item: itemOfTask(task), task }))]
    return inOrder && spotOf && key !== 'done' ? sorted(rows, spotOf) : rows.map(row => ({ ...row, heading: null }))
  }
  // The questions are about the whole board, whatever is filtered
  const today = `${overdueToday.getFullYear()}-${String(overdueToday.getMonth() + 1).padStart(2, '0')}-${String(overdueToday.getDate()).padStart(2, '0')}`
  const orderQuestions = boardOrder?.team && spotOf ? questions(boardOrder,
    [...boardProjects.filter(p => !p.is_chores).map(itemOfCard), ...boardTasks.filter(t => !t.needs_review).map(itemOfTask)], initiatives ?? [], spotOf, today, d => fmtDate(`${d}T00:00:00`, 'weekday')) : []
  /** A card with its place: the tag when someone moved it, and for the team the way to move it */
  const placed = (item: OrderItem, key: string, card: ReactNode) => {
    if (!inOrder || !spotOf || selecting || item.status === 'done') return card
    const project = initiatives?.find(i => i.id === (item.parent ? projectsById.get(item.parent)?.initiative_id : item.project))
    return (
      <div key={key} className="opo-item">
        {card}
        <PlaceTag spot={spotOf(item)} title={item.title} onOpen={inOrder.team ? () => setPlacing({ target: { kind: item.kind, id: item.id, title: item.title, project: project ?? null }, why: '' }) : undefined} />
      </div>
    )
  }

  // What's on in Filter, each as a chip under the toolbar that takes it off. Late has its own switch beside the numbers
  const teamName = teams.find(x => x.id === selectedTeam)?.name
  const personName = person === userId ? 'Me' : people.find(x => x.id === person)?.name ?? 'Someone'
  const projectName = projectFilter === 'none' ? 'In no project' : initiativeTitle(projectFilter)
  const chip = (key: string, name: string, off: () => void, seal?: ReactNode) => ({ key, name, off, label: <>{seal}<span>{name}</span></> })
  const chips = [
    ...(myRole !== 'all' ? [chip('role', ROLE_LABEL[myRole], () => setMyRole('all'))] : []),
    ...(person ? [chip('who', personName, () => setPerson(''))] : []),
    ...(dueWithin !== null ? [chip('due', dueLabel(dueWithin), () => setDueWithin(null))] : []),
    ...(projectFilter ? [chip('project', projectName ?? 'Project', () => setProjectFilter(''))] : []),
    ...selectedCircles.map(c => chip(`circle:${c}`, circles.meta(c).label, () => pickCircles(selectedCircles.filter(x => x !== c)), <CircleSeal slug={c} size={16} />)),
    ...(selectedTeam ? [chip('team', teamName ?? 'Subcircle', () => setSelectedTeam(''))] : []),
    ...(tagFilter ? [chip('tag', tagFilter, () => setTagFilter(''))] : []),
  ]
  function clearFilters() {
    setMyRole('all'); setPerson(''); setDueWithin(null); setProjectFilter(''); setSelectedTeam(''); setTagFilter('')
    if (selectedCircles.length) pickCircles([])
  }

  // The drafts' line: what waits for this person, in the circles shown; admins and leads can always open it to review again
  const inCircles = (c: string | null | undefined) => !selectedCircles.length || (!!c && selectedCircles.includes(c))
  const toDecide = decisions.some(r => r.can_decide || r.can_edit) || pmActions.some(a => canDecide(a.circle))
  const draftRows = decisions.filter(r => inCircles(r.circle))
  const draftCount = draftRows.filter(r => r.needs_review && !pilled.has(r.deliverable_id)).length
  const suggestionCount = draftRows.filter(r => r.suggestions.length).length
  const draftsLabel = !toDecide ? null
    : draftCount ? `${plural(draftCount, 'draft')} to confirm`
    : suggestionCount ? plural(suggestionCount, 'suggestion')
    : 'No drafts to confirm'

  function openTab(tab: OpsTab) { if (tab === 'tasks') setDraftsOnly(false); if (tab !== 'board') stopSelecting(); setActiveTab(tab) }

  // In select mode a click on a card picks it instead of opening it
  const pickable = (key: string, card: ReactNode) => !selecting ? card : (
    <div key={key} className={`ops5-pick${picked.has(key) ? ' on' : ''}`} role="checkbox" aria-checked={picked.has(key)} tabIndex={0}
      onClickCapture={e => { e.preventDefault(); e.stopPropagation(); togglePick(key) }}
      onKeyDown={e => { if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); togglePick(key) } }}>
      {card}
    </div>
  )

  const taskCard = (t: Deliverable, item: OrderItem) => {
    const p = taskRef(t)
    const Card = V4TaskCard
    return placed(item, `task:${t.id}`, pickable(`task:${t.id}`, (
      <Card
        key={t.id}
        task={t}
        canMove={canMoveProject(p, userId, userRole, leadCircles, circles)}
        onOpen={() => setOpenTask(t)}
        projectTitle={t.project_id ? projectsById.get(t.project_id)?.title ?? null : null}
        initiativeTitle={initiativeTitle(t.initiative_id)}
        onDragStart={(id) => setDraggingId(id)}
        onBlockedDrag={userId ? () => setNotice(projectEditBlock(p, userId, userRole, leadCircles, circles)) : undefined}
        onDragEnd={() => { setDraggingId(null); setDropTarget(null) }}
        isDragging={draggingId === `task:${t.id}`}
        controls={canEditTask(t) && !selecting && (
          <CardControls title={t.title} status={t.status} statuses={BOARD_COLUMNS.filter(c => c.key !== 'paused')} person={t.assignee_id} personName={t.user_profiles?.first_name ?? t.assignee_username ?? t.assignee_name} people={people} due={t.due_date} priority={t.priority ?? 'none'}
            late={isTaskOverdue(t.due_date, t.due_time, t.status)} onChange={c => editTaskCard(t, c)} />
        )}
        onApproved={() => { setBoardTasks(prev => prev.map(x => (x.id === t.id ? { ...x, needs_review: false } : x))); router.refresh() }}
        onDeclined={() => { setBoardTasks(prev => prev.filter(x => x.id !== t.id)); router.refresh() }}
      />
    )))
  }

  return (
    <div className="v4-page v4-page--wide v4-ops">
      {lights}

      {/* The page's name is in the top bar (decision #41); one row of controls, everything else in menus (#159) */}
      <h1 className="sr-only">Operations</h1>
      <div className="ops6-bar">
        <span className="v4-seg" role="group" aria-label="View">
          {VIEWS.filter(v => v.key !== 'projects' || initiatives).map(v => (
            <button key={v.key} type="button" aria-pressed={activeTab === v.key} className={activeTab === v.key ? 'on' : ''} title={v.label} onClick={() => openTab(v.key)}>
              <Icon name={v.icon} size={16} /><span>{v.label}</span>
            </button>
          ))}
        </span>
        <OpsMenu label={MORE_VIEWS.find(v => v.key === activeTab)?.label ?? 'More'} title="More views" align="left" kind="list" on={MORE_VIEWS.some(v => v.key === activeTab)}>
          {MORE_VIEWS.map(v => <OpsMenuItem key={v.key} closes icon={v.icon} label={v.label} hint={v.hint} on={activeTab === v.key} onClick={() => openTab(v.key)} />)}
        </OpsMenu>
        <span className="ops6-spacer" />
        {activeTab === 'board' && (
          <div className="ops6-tools">
            <label className="ops6-search">
              <Icon name="search" size={16} />
              <input type="search" className="v4-input no-min-height" value={search} onChange={e => setSearch(e.target.value)} placeholder="Search tasks" aria-label="Search tasks" />
            </label>
            <OpsMenu icon="filter" label="Filter" title="Filter the board" count={chips.length}
              foot={<button type="button" className="opm-clear no-min-height" disabled={!chips.length} onClick={clearFilters}>Clear all</button>}>
              {/* Everything · I lead · I'm in · I watch: from joining member (decision #73) */}
              {userId && canPropose && (
                <span className="v4-seg" role="group" aria-label="My role">
                  {(['all', 'lead', 'member', 'subscriber'] as const).map(r => (
                    <button key={r} type="button" aria-pressed={myRole === r} className={myRole === r ? 'on' : ''} onClick={() => setMyRole(r)}>{ROLE_LABEL[r]}</button>
                  ))}
                </span>
              )}
              {/* Signed in only: visitors don't see who a task is assigned to (decision #73) */}
              {userId && (
                <OpsField label="Person">
                  <select className="v4-select" value={person} onChange={e => setPerson(e.target.value)} aria-label="Whose tasks">
                    <option value="">Everyone</option>
                    <option value={userId}>Me</option>
                    {people.length > 0 && (
                      <optgroup label="Someone else">
                        {people.filter(x => x.id !== userId).sort((a, b) => a.name.localeCompare(b.name)).map(x => <option key={x.id} value={x.id}>{x.name}</option>)}
                      </optgroup>
                    )}
                  </select>
                </OpsField>
              )}
              <OpsField label="Due">
                <select className="v4-select" value={dueWithin ?? ''} onChange={e => setDueWithin(e.target.value === '' ? null : Number(e.target.value))} aria-label="Due within">
                  <option value="">Any time</option>
                  {DUE_DAYS.map(n => <option key={n} value={n}>{dueLabel(n)}</option>)}
                </select>
              </OpsField>
              {initiatives && initiatives.length > 0 && (
                <OpsField label="Project">
                  <select className="v4-select" value={projectFilter} onChange={e => setProjectFilter(e.target.value)} aria-label="Project">
                    <option value="">All projects</option>
                    {initiatives.filter(i => i.status !== 'done' || i.id === projectFilter).map(i => <option key={i.id} value={i.id}>{i.title}</option>)}
                    <option value="none">In no project</option>
                  </select>
                </OpsField>
              )}
              <OpsField label="Circle">
                <CircleFilter compact
                  options={circles.slugs.map(c => ({ slug: c, label: circles.meta(c).label, color: circles.meta(c).color, count: circleCount(c) }))}
                  value={selectedCircles} onChange={pickCircles} mine={myCircles}
                />
              </OpsField>
              {teamChoices.length > 0 && (
                <OpsField label="Subcircle">
                  <select className="v4-select" value={selectedTeam} onChange={e => setSelectedTeam(e.target.value)} aria-label="Subcircle">
                    <option value="">All subcircles</option>
                    {selectedCircles.length === 1
                      ? teamChoices.map(x => <option key={x.id} value={x.id}>{x.name}</option>)
                      : circles.slugs.filter(c => teamChoices.some(x => x.circle === c)).map(c => (
                        <optgroup key={c} label={circles.meta(c).label}>
                          {teamChoices.filter(x => x.circle === c).map(x => <option key={x.id} value={x.id}>{x.name}</option>)}
                        </optgroup>
                      ))}
                  </select>
                </OpsField>
              )}
              {(usedTags.length > 0 || tagFilter) && (
                <OpsField label="Tag">
                  <select className="v4-select" value={tagFilter} onChange={e => setTagFilter(e.target.value)} aria-label="Tag">
                    <option value="">All tags</option>
                    {[...new Set([...usedTags, ...(tagFilter ? [tagFilter] : [])])].map(t => <option key={t} value={t}>{t}</option>)}
                  </select>
                </OpsField>
              )}
            </OpsMenu>
            <OpsMenu icon="settings" iconOnly label="Display" title="Display" kind="list" dot={view === 'tasks' || hideDone || focus || (!!boardOrder && byDate)}>
              <div className="opm-label">Cards</div>
              <OpsMenuItem icon="board" label="Tasks" hint="Each with its subtasks inside" on={view === 'projects'} onClick={() => pickView('projects')} />
              <OpsMenuItem icon="list" label="All subtasks" hint="Every subtask as its own card" on={view === 'tasks'} onClick={() => pickView('tasks')} />
              <div className="opm-label">Columns</div>
              <OpsMenuItem icon="target" label="Focus" hint="Only To do, In progress, Review and Done" on={focus} onClick={() => setFocus(f => !f)} />
              <OpsMenuItem icon="check-circle" label="Hide Done" on={hideDone} onClick={() => setHideDone(v => !v)} />
              {boardOrder && <>
                <div className="opm-label">Sorted by</div>
                <OpsMenuItem icon="target" label="Order of events" hint="What we do now first, and what we agreed" on={!byDate} onClick={() => setByDate(false)} />
                <OpsMenuItem icon="calendar" label="Due date" on={byDate} onClick={() => setByDate(true)} />
              </>}
              {userId && <>
                <div className="opm-label">Several at once</div>
                <OpsMenuItem closes icon="tasks" label="Select cards" hint="Pick several, then move them at once" onClick={() => setSelecting(true)} />
              </>}
            </OpsMenu>
          </div>
        )}
        {/* One button (Oscar: "it should just be one button of new task"): the task window, empty, over the board */}
        {isAdmin && <Button variant="primary" icon="plus" className="ops6-new" onClick={() => setNewTask(true)}>New task</Button>}
        {canPropose && !isAdmin && <Button variant="primary" href="/operations/new" className="ops6-new" icon="plus">Suggest a task</Button>}
      </div>
      {/* Read-only before joining, and saying how that changes (decisions #73, #79) */}
      {!canPropose && !isAdmin && <Button variant="quiet" href={userId ? '/join' : '/auth/signup'}>{userId ? 'Suggest tasks once you’ve joined · Start joining' : 'Create account to help'}</Button>}

      {/* ── Board ─────────────────────────────────────────────────────── */}
      {activeTab === 'board' && (
        <>
        {/* The numbers, and the two that need someone, as quiet links instead of a chip and a banner */}
        <p className="ops6-sum">
          <span><b>{activeCount}</b> on the go</span>
          <span className="ops6-extra"><b>{deliverableCount - doneCount}</b> open subtask{deliverableCount - doneCount !== 1 ? 's' : ''}</span>
          <span className="ops6-extra"><b>{doneCount}</b> done</span>
          {(atRiskCount > 0 || overdueOnly) && (
            <button type="button" className={`ops6-note no-min-height ops6-note--late${overdueOnly ? ' on' : ''}`} aria-pressed={overdueOnly} title={overdueOnly ? 'Show every task' : 'Show only what’s late'} onClick={() => setOverdueOnly(v => !v)}>
              <Icon name="alert" size={16} />{atRiskCount} late{overdueOnly && <InlineIcon name="x" label="Clear" />}
            </button>
          )}
          {draftsLabel && (
            <button type="button" className={`ops6-note no-min-height${draftsOpen ? ' on' : ''}`} aria-expanded={draftsOpen} onClick={() => setDraftsToggled(!draftsOpen)}>
              <Icon name="compass" size={16} />{draftsLabel}<Icon name={draftsOpen ? 'up' : 'down'} size={16} />
            </button>
          )}
          {boardOrder?.team && (orderQuestions.length > 0 || asking) && (
            <button type="button" className={`ops6-note no-min-height${asking ? ' on' : ''}`} aria-expanded={asking} onClick={() => setAsking(a => !a)}>
              <Icon name="help" size={16} />{plural(orderQuestions.length, 'question')} about the order<Icon name={asking ? 'up' : 'down'} size={16} />
            </button>
          )}
        </p>
        <FilterChips chips={chips} onClear={clearFilters} />

        {draftsLabel && (
          <ToDecidePanel rows={decisions} actions={pmActions} options={{ people, projectOptions, teams }} canDecide={canDecide} circle={selectedCircles}
            open={draftsOpen} onOpen={setDraftsToggled} pilled={pilled} onPill={onPill} />
        )}
        {asking && boardOrder?.team && (
          <OrderQuestions list={orderQuestions} order={boardOrder} onPlace={(target, why) => setPlacing({ target, why })}
            onOpenTask={q => { if (q.kind === 'card') setOpenProject(boardProjects.find(p => p.id === q.id) ?? null); else setOpenTask(boardTasks.find(t => t.id === q.id) ?? null) }} />
        )}
        {selecting && (
          <div className="ops5-bulk" role="region" aria-label="Move the selected cards">
            <b>{picked.size ? `${picked.size} selected` : 'Tap cards to select them'}</b>
            <select className="v4-select" value="" disabled={!picked.size || bulkBusy} onChange={e => moveMany(e.target.value)} aria-label="Move the selected cards to">
              <option value="">{bulkBusy ? 'Moving…' : 'Move to…'}</option>
              {BOARD_COLUMNS.filter(c => c.key !== 'paused' || ![...picked].some(k => k.startsWith('task:'))).map(c => <option key={c.key} value={c.key}>{c.label}</option>)}
            </select>
            {initiatives && initiatives.length > 0 && (
              <select className="v4-select" value="" disabled={!picked.size || bulkBusy} onChange={e => placeMany(e.target.value)} aria-label="Put the selected cards in a project">
                <option value="">{bulkBusy ? 'Saving…' : 'Put in project…'}</option>
                {initiatives.filter(i => i.status !== 'done').map(i => <option key={i.id} value={i.id}>{i.title}</option>)}
                <option value="none">No project</option>
              </select>
            )}
            <button type="button" className="v4-btn v4-btn--quiet v4-btn--sm" onClick={stopSelecting}>Cancel</button>
          </div>
        )}
        {/* A phone's way between the columns: every column by name, the one on screen filled */}
        <div className="ops7-cols" role="group" aria-label="Columns">
          {columns.map(c => (
            <button key={c.key} type="button" className={(column || firstBusy) === c.key ? 'on' : undefined} aria-pressed={(column || firstBusy) === c.key} onClick={() => showColumn(c.key)}>
              {c.label}<span>{(grouped[c.key]?.length ?? 0) + (groupedTasks[c.key]?.length ?? 0)}</span>
            </button>
          ))}
        </div>
        <div ref={board} className={`ops4-board${focus ? ' ops4-board--focus' : ''}`}
          onScroll={e => {
            const b = e.currentTarget
            const at = [...b.querySelectorAll<HTMLElement>('[data-col]')].reduce((best, el) => (Math.abs(el.offsetLeft - b.offsetLeft - 16 - b.scrollLeft) < Math.abs(best.offsetLeft - b.offsetLeft - 16 - b.scrollLeft) ? el : best))
            if (at.dataset.col && at.dataset.col !== column) setColumn(at.dataset.col)
          }}>
          {columns.map(col => {
            const rows = rowsIn(col.key)
            const isTarget = dropTarget === col.key
            return (
              <div
                key={col.key}
                data-col={col.key}
                onDragOver={(e) => {
                  if (!draggingId) return
                  if (col.key === 'paused' && draggingId.startsWith('task:')) return
                  e.preventDefault()
                  e.dataTransfer.dropEffect = 'move'
                  if (dropTarget !== col.key) setDropTarget(col.key)
                }}
                className="ops-col"
                onDragLeave={(e) => { if (e.currentTarget === e.target) setDropTarget(null) }}
                onDrop={(e) => {
                  e.preventDefault()
                  const id = e.dataTransfer.getData('text/plain')
                  if (id.startsWith('task:')) { if (col.key !== 'paused') moveTask(id.slice(5), col.key) }
                  else if (id) moveProject(id, col.key)
                  setDropTarget(null); setDraggingId(null)
                }}
                style={{
                  background: isTarget ? `${col.color}10` : 'var(--bg-2)',
                  borderRadius: 10, padding: 10,
                  border: isTarget ? `1px dashed ${col.color}` : '1px solid transparent',
                  transition: 'background 120ms, border-color 120ms',
                }}
              >
                <div className="ops4-colhead" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
                  <span style={{ fontSize: 12, fontWeight: 700, color: 'var(--ink)' }}>{col.label}{col.key === 'paused' && <span className="ops5-hint" title="For tasks with subtasks. A task of its own can't be paused." aria-label="For tasks with subtasks. A task of its own can't be paused."><Icon name="info" size={14} /></span>}</span>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                    <span style={{ fontFamily: 'var(--mono)', fontSize: 10, color: 'var(--ink-3)' }}>{rows.length}</span>
                    <div style={{ width: 6, height: 6, borderRadius: '50%', background: col.color }} />
                  </div>
                </div>

                {rows.length === 0 ? (
                  <div className="ops4-empty">{(col.key === 'pending' ? 'No task ideas' : col.key === 'paused' ? 'Nothing paused' : 'Nothing here')}</div>
                ) : (
                  rows.map(row => {
                    const head = row.heading && <div className={`opo-head${row.heading.startsWith('Now') ? ' is-now' : row.heading === 'First' ? ' is-first' : ''}`}>{headParts(row.heading)[0]}{headParts(row.heading)[1]}</div>
                    if ('task' in row) return <Fragment key={row.item.id}>{head}{taskCard(row.task, row.item)}</Fragment>
                    const p = row.card
                    const stats = subtasksByProject.get(p.id) ?? { total: 0, done: 0 }
                    const subs = projectSubscribers[p.id] ?? []
                    const leadId = p.lead_user_id ?? p.created_by ?? ''
                    const leadProf = userProfiles[leadId]
                    const leadName = leadProf?.first_name ?? leadProf?.username ?? null
                    // The lead first, then whoever has a subtask on it
                    const seen = new Set<string>()
                    const onIt: Person[] = []
                    const add = (id: string | null | undefined, name: string | null | undefined) => {
                      const k = id ?? name ?? ''
                      if (!name || seen.has(k)) return
                      seen.add(k); onIt.push({ id, name })
                    }
                    if (leadName) add(leadId, leadName)
                    const nameOf = (id: string) => userProfiles[id]?.first_name ?? userProfiles[id]?.username ?? null
                    for (const id of p.people ?? []) add(id, nameOf(id))
                    for (const d of boardTasks) if (d.project_id === p.id) {
                      add(d.assignee_id, d.user_profiles?.first_name ?? d.assignee_username ?? (!d.assignee_id ? d.assignee_name : null))
                      for (const id of d.people ?? []) add(id, nameOf(id))
                    }
                    return <Fragment key={p.id}>{head}{placed(row.item, p.id, pickable(p.id, (
                      <V4ProjectCard
                        key={p.id} project={p} subtaskCount={stats.total} doneCount={stats.done}
                        canMove={canMoveProject(p, userId, userRole, leadCircles, circles)}
                        people={onIt} watchers={subs}
                        teamName={teams.find(t => t.id === p.team_id)?.name ?? null}
                        initiativeTitle={initiativeTitle(p.initiative_id)}
                        onOpen={() => setOpenProject(p)}
                        onDragStart={(id) => setDraggingId(id)}
                        onBlockedDrag={userId ? () => setNotice(projectEditBlock(p, userId, userRole, leadCircles, circles)) : undefined}
                        onDragEnd={() => { setDraggingId(null); setDropTarget(null) }}
                        isDragging={draggingId === p.id}
                        controls={canMoveProject(p, userId, userRole, leadCircles, circles) && !selecting && (
                          <CardControls title={p.title} status={p.status} statuses={BOARD_COLUMNS} person={p.lead_user_id ?? null} personName={p.lead_user_id ? leadName : null} people={people} due={p.deadline ?? null}
                            late={isTaskOverdue(p.deadline ?? null, null, p.status)} onChange={c => editProjectCard(p, c)} />
                        )}
                      />
                    )))}</Fragment>
                  })
                )}
              </div>
            )
          })}
        </div>
        <p className="ops4-hint">
            {userId ? 'Drag a card to move it (on a touch screen, change its status on the card), or choose Select cards in Display to move several. Only a task’s lead or its circle’s lead can move it. A task of its own can’t be paused.' : 'Open a card to see more.'}
          </p>
        </>
      )}

      {activeTab === 'projects' && initiatives && (
        <InitiativesTab initiatives={initiatives} projects={boardProjects} tasks={boardTasks} people={people} userId={userId} canStart={canStartInitiative(userRole)} />
      )}

      {activeTab === 'tasks' && (
        <DeliverablesTab
          deliverables={boardTasks} projects={boardProjects} draftsOnly={draftsOnly} onDraftsOnly={setDraftsOnly}
          canDecide={canEditTask}
          onOpen={setOpenTask}
          projectOptions={projectOptions} teams={teams} people={people}
        />
      )}
      {activeTab === 'updates' && (
        <UpdatesTab updates={updates} projects={projects} />
      )}

      {activeTab === 'circles' && (
        <CirclesTab
          directory={circleDirectory}
          projects={boardProjects}
          userId={userId}
          userRole={userRole}
          leadCircles={leadCircles}
          involvedProjectIds={myInvolvedProjectIds}
          meetingCounts={meetingCounts}
          pmCounts={pmCounts}
          circleUnits={circleUnits}
          circleMembers={circleMembers}
          people={people}
          teams={teams}
        />
      )}

      {placing && boardOrder && <PlaceDialog target={placing.target} order={boardOrder} why={placing.why} onClose={() => setPlacing(null)} />}
      <PermissionNoticeModal notice={notice} directory={circleDirectory} onClose={() => setNotice(null)} />
      {newTask && (
        <TaskModal
          task={{
            id: '', title: '', status: 'backlog', project_id: null, assignee_id: null, due_date: null, progress: 0,
            circle: (selectedCircle && circles.has(selectedCircle) ? selectedCircle : leadCircles[0]) ?? null,
            team_id: selectedTeam || null, priority: 'none', notes: null,
            // On a board filtered to a project, a new task starts in it
            initiative_id: projectFilter && projectFilter !== 'none' ? projectFilter : null,
          }}
          canManage
          userId={userId}
          people={people}
          projects={projectOptions}
          teams={teams}
          tagSuggestions={tagOptions}
          initiatives={initiatives ?? undefined}
          onClose={() => setNewTask(false)}
          onSaved={t => { setBoardTasks(prev => [...prev, t]); setNewTask(false); router.refresh() }}
          onDeleted={() => setNewTask(false)}
        />
      )}
      {openProjectLive && (
        <ProjectModal
          key={openProjectLive.id}
          project={openProjectLive}
          subtasks={boardTasks.filter(t => t.project_id === openProjectLive.id)}
          userId={userId} userRole={userRole} leadCircles={leadCircles}
          people={people} teams={teams} tagSuggestions={tagOptions}
          initiatives={initiatives ?? undefined}
          covered={!!openTask}
          onClose={() => setOpenProject(null)}
          onSaved={p => { setBoardProjects(prev => prev.map(x => (x.id === p.id ? p : x))); setOpenProject(null) }}
          onOpenSubtask={setOpenTask}
          onNotice={setNotice}
        />
      )}
      {openTask && (
        <TaskModal
          task={openTask}
          canManage={canEditTask(openTask)}
          userId={userId}
          people={people}
          projects={projectOptions}
          teams={teams}
          tagSuggestions={tagOptions}
          initiatives={initiatives ?? undefined}
          onClose={closeTask}
          onSaved={t => { setBoardTasks(prev => prev.map(x => (x.id === t.id ? t : x))); closeTask(); router.refresh() }}
          onDeleted={id => { setBoardTasks(prev => prev.filter(x => x.id !== id)); closeTask(); router.refresh() }}
        />
      )}
    </div>
  )
}
