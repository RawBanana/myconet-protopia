'use client'
import { useServerState } from '@/core/lib/use-server-state'
import { CircleSeal } from '@/core/components/v4/CircleSeal'
import { CirclePicker } from '@/core/components/v4/CirclePicker'
import { DraftSwipe } from './DraftSwipe'
import { useEffect, useState } from 'react'
import { setAgentContext } from '@/core/lib/agent-context'
import { createClient } from '@/core/lib/supabase/client'
import { fmtTaskWhen, isTaskOverdue } from '@/core/lib/tasks'
import { isJoiningOrAbove } from '@/core/lib/roles'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import { COMMUNITY_NAME } from '@/core/lib/instance'
import { Icon as V4Icon, StatusPill as V4Pill, Tag as V4Tag, Result as V4Result, type Tone, statusFromDb, InlineIcon } from '@/core/components/v4'
import './ops-v4.css'
import type { Project, Deliverable, ProjectUpdate, CollaborationAgreement, MyProposal, SubscriberProfile } from './types'
import { useCircles } from '@/core/components/CirclesProvider'
import type { CircleSlug } from '@/core/lib/circles'
import { isActiveProject, isOpenForProposals, PROJECT_STATUS_META, PROJECT_KANBAN_COLUMNS } from '@/core/lib/project-status'
import { CalendarPicker } from './CalendarPicker'
import { NameTag } from './NameTag'
import { TaskModal, SubscriberNames, type TaskProjectOption, type TaskTeamOption } from './TaskModal'
import { TeamPicker } from './TeamPicker'
import { PriorityPicker } from './Priority'
import { TagPicker, TagPills, tagSuggestions } from './TagPicker'
import { PermissionNoticeModal } from './PermissionNoticeModal'
import { LinkedEventsList } from '@/modules/m14-events/LinkedEventsList'
import type { CalendarEvent } from '@/modules/m14-events/types'
import { circleChangeBlock, projectEditBlock, type CircleDirectory, type PermissionNotice } from '@/core/lib/ops-permissions'
import { fmtDate, plural } from '@/core/lib/format'

// ─── Sub-components ────────────────────────────────────────────────────────────

// ─── Constants ────────────────────────────────────────────────────────────────

const BLOCKING_STATUSES = ['pending', 'accepted', 'active', 'completed']
const PROPOSAL_STATUS_INFO: Record<string, { label: string; color: string; note: string }> = {
  pending:   { label: 'Proposed',       color: '#f59e0b', note: 'Your offer to help is waiting for the task lead.' },
  accepted:  { label: 'Accepted',       color: '#22c55e', note: 'Your offer to help was accepted. It’s on the board as a subtask.' },
  active:    { label: 'Active',         color: '#3b82f6', note: 'Your agreement is under way.' },
  completed: { label: 'Completed',      color: '#94a3b8', note: 'This agreement has been marked complete.' },
  rejected:  { label: 'Declined',       color: '#ef4444', note: 'Your last offer to help wasn’t accepted. You can send a new one.' },
}
// The review shows an offer's state as a Result badge (square, an icon), never a status colour; words as in LEXICON.md
const PROPOSAL_RESULT: Record<string, { label: string; tone: Tone }> = {
  pending:   { label: 'Proposed',  tone: 'attention' },
  accepted:  { label: 'Accepted',             tone: 'good' },
  active:    { label: 'Under way',            tone: 'neutral' },
  completed: { label: 'Completed',            tone: 'neutral' },
  rejected:  { label: 'Declined',             tone: 'bad' },
}

// ─── Main component ───────────────────────────────────────────────────────────

export default function ProjectDetailClient({
  project, updates, pendingProposals: initialPendingProposals,
  deliverables: initialDeliverables, myProposal: initialMyProposal, userId, userRole, leadCircles, circleDirectory, isAdmin, isProjectCreator,
  projectSubscribers: initialProjectSubscribers, isProjectSubscribed: initialIsProjectSubscribed,
  deliverableSubscribers: initialDeliverableSubscribers,
  leadProfile, creatorProfile, projectEvents, initialTaskId, people = [], projectOptions = [], teams = [],
}: {
  project: Project
  /** Who a task can be given to (the task pop-up's Assigned to) */
  people?: { id: string; name: string; username: string | null }[]
  updates: ProjectUpdate[]
  pendingProposals: CollaborationAgreement[]
  deliverables: Deliverable[]
  myProposal: MyProposal | null
  userId: string | null
  userRole: string
  leadCircles: string[]
  circleDirectory: CircleDirectory
  isAdmin: boolean
  isProjectCreator: boolean
  projectSubscribers: SubscriberProfile[]
  isProjectSubscribed: boolean
  deliverableSubscribers: Record<string, SubscriberProfile[]>
  leadProfile: { first_name: string | null; username: string | null } | null
  creatorProfile: { first_name: string | null; username: string | null } | null
  projectEvents: CalendarEvent[]
  /** Opens this task's pop-up on arrival (links from the calendar: ?task=<id>) */
  initialTaskId?: string | null
  /** For the task pop-up: projects a task can be filed into, and the circles' teams */
  projectOptions?: TaskProjectOption[]
  teams?: TaskTeamOption[]
}) {
  const circles = useCircles()
  const supabase = createClient()
  const router = useRouter()
  const s = PROJECT_STATUS_META[project.status] ?? PROJECT_STATUS_META.backlog

  const canManage = isAdmin || isProjectCreator
  // Settings write to `projects`, whose RLS is stricter than canManage
  const settingsBlock = projectEditBlock(project, userId, userRole, leadCircles, circles)
  const [notice, setNotice] = useState<PermissionNotice | null>(null)
  // Offering help (an agreement) opens at joining member; the database refuses it before (decision #73)
  const openToHelp = !canManage && project.open_for_collaborators && isOpenForProposals(project.status)
  // (a visitor's button still leads to Create account outside the design review)
  const canPropose = openToHelp && (userId ? isJoiningOrAbove(userRole) : false)

  // ── Kanban state ─────────────────────────────────────────────────────────
  const [deliverables, setDeliverables] = useServerState<Deliverable[]>(initialDeliverables)
  const [pendingProposals, setPendingProposals] = useServerState<CollaborationAgreement[]>(initialPendingProposals)
  // The Ideas column holds offers to help and subtasks that are Ideas (v4.122.0): each draws as what it is (Oscar found an
  // Idea subtask drawn as an empty "Community member · Offers: · Wants:" card)
  const proposalIds = new Set(pendingProposals.map(p => p.id))
  const [newTaskTitle, setNewTaskTitle] = useState('')
  const [newTaskDue, setNewTaskDue] = useState<string | null>(null)
  const [newTaskTime, setNewTaskTime] = useState('')
  const [addingTask, setAddingTask] = useState(false)
  const [taskError, setTaskError] = useState<string | null>(null)

  // ── Drag-and-drop state ───────────────────────────────────────────────────
  const [dragging, setDragging] = useState<{ kind: 'deliverable' | 'proposal'; id: string } | null>(null)
  const [dropTarget, setDropTarget] = useState<string | null>(null)

  // ── Updates state ─────────────────────────────────────────────────────────
  const [updateText, setUpdateText] = useState('')
  const [postingUpdate, setPostingUpdate] = useState(false)

  // ── Project settings ──────────────────────────────────────────────────────
  // Name and description (Oscar: "i am not able to edit the name of tasks" — a bigger task's page had no way to rename it)
  const [editTitle, setEditTitle] = useState(project.title)
  const [editDescription, setEditDescription] = useState(project.description ?? '')
  const [editStatus, setEditStatus] = useState(project.status)
  const [editOpenCollab, setEditOpenCollab] = useState(project.open_for_collaborators)
  const [editCircle, setEditCircle] = useState<CircleSlug | ''>(circles.has(project.circle) ? project.circle : '')
  const [editTeam, setEditTeam] = useState(project.team_id ?? '')
  const [editDeadline, setEditDeadline] = useState<string | null>(project.deadline ?? null)
  const [editTags, setEditTags] = useState<string[]>(project.tags ?? [])
  const [savingSettings, setSavingSettings] = useState(false)

  // ── Proposal form ─────────────────────────────────────────────────────────
  const [myProposal, setMyProposal] = useServerState<MyProposal | null>(initialMyProposal)
  const hasBlockingProposal = !!myProposal && BLOCKING_STATUSES.includes(myProposal.status)
  const [showProposalForm, setShowProposalForm] = useState(false)
  const [workDesc, setWorkDesc] = useState(myProposal?.work_description ?? '')
  const [reward, setReward] = useState(myProposal?.expected_reward ?? '')
  const [conditions, setConditions] = useState(myProposal?.conditions ?? '')
  const [submitting, setSubmitting] = useState(false)
  const [submitError, setSubmitError] = useState<string | null>(null)

  // ── Project subscriptions ─────────────────────────────────────────────────
  const [subscribedToProject, setSubscribedToProject] = useServerState(initialIsProjectSubscribed)
  const [projectSubsList, setProjectSubsList] = useServerState<SubscriberProfile[]>(initialProjectSubscribers)
  const [togglingProjectSub, setTogglingProjectSub] = useState(false)

  // ── Deliverable subscriptions ─────────────────────────────────────────────
  const [deliverableSubsMap, setDeliverableSubsMap] = useServerState<Record<string, SubscriberProfile[]>>(initialDeliverableSubscribers)

  // ── The task pop-up (TaskModal) ──────────────────────────────────────────
  const [editModal, setEditModal] = useState<Deliverable | null>(() => (initialTaskId ? initialDeliverables.find(x => x.id === initialTaskId) ?? null : null))
  // The agent knows which project this page is ("move these tasks here")
  useEffect(() => {
    setAgentContext('project', { project_id: project.id })
    return () => setAgentContext('project', null)
  }, [project.id])

  // ── Derived ───────────────────────────────────────────────────────────────
  const myDeliverableSubIds = new Set(
    Object.entries(deliverableSubsMap)
      .filter(([, subs]) => subs.some(s => s.user_id === userId))
      .map(([id]) => id)
  )

  // ── Handlers ──────────────────────────────────────────────────────────────

  async function toggleProjectSubscription() {
    if (!userId) { router.push('/auth/signup'); return }
    setTogglingProjectSub(true)
    if (subscribedToProject) {
      setSubscribedToProject(false)
      setProjectSubsList(prev => prev.filter(s => s.user_id !== userId))
      await supabase.from('project_subscriptions').delete().eq('project_id', project.id).eq('user_id', userId)
    } else {
      setSubscribedToProject(true)
      setProjectSubsList(prev => [...prev, { user_id: userId!, first_name: null, username: null }])
      await supabase.from('project_subscriptions').insert({ project_id: project.id, user_id: userId! })
    }
    setTogglingProjectSub(false)
  }

  async function toggleDeliverableSubscription(deliverableId: string, e?: React.MouseEvent) {
    e?.stopPropagation()
    if (!userId) { router.push('/auth/signup'); return }
    const isSubbed = myDeliverableSubIds.has(deliverableId)
    if (isSubbed) {
      setDeliverableSubsMap(prev => ({
        ...prev,
        [deliverableId]: (prev[deliverableId] ?? []).filter(s => s.user_id !== userId),
      }))
      await supabase.from('deliverable_subscriptions').delete().eq('deliverable_id', deliverableId).eq('user_id', userId)
    } else {
      setDeliverableSubsMap(prev => ({
        ...prev,
        [deliverableId]: [...(prev[deliverableId] ?? []), { user_id: userId!, first_name: null, username: null }],
      }))
      await supabase.from('deliverable_subscriptions').insert({ deliverable_id: deliverableId, user_id: userId! })
    }
  }

  async function submitProposal() {
    if (!userId) { router.push('/auth/signup'); return }
    if (!workDesc.trim() || !reward.trim()) return
    setSubmitting(true)
    setSubmitError(null)
    const { data, error } = await supabase
      .from('collaboration_agreements')
      .upsert({
        project_id: project.id,
        user_id: userId,
        work_description: workDesc.trim(),
        expected_reward: reward.trim(),
        conditions: conditions.trim() || null,
        status: 'pending',
      }, { onConflict: 'project_id,user_id' })
      .select('id, work_description, expected_reward, conditions, status')
      .single()
    if (error) {
      setSubmitError(error.message)
      setSubmitting(false)
      return
    }
    setMyProposal(data)
    setShowProposalForm(false)
    setSubmitting(false)
  }

  async function addSubtask() {
    if (!newTaskTitle.trim()) return
    setAddingTask(true)
    setTaskError(null)
    const { data, error } = await supabase.from('deliverables').insert({
      project_id: project.id,
      title: newTaskTitle.trim(),
      due_date: newTaskDue || null,
      due_time: newTaskDue && newTaskTime ? newTaskTime : null,
      status: 'backlog',
      progress: 0,
    }).select('id, project_id, title, status, due_date, due_time, circle, source, needs_review, assignee_id, progress').single()
    if (error) {
      setTaskError(error.message)
      setAddingTask(false)
      return
    }
    setDeliverables(prev => [...prev, data])
    setNewTaskTitle('')
    setNewTaskDue(null)
    setNewTaskTime('')
    setAddingTask(false)
  }

  async function updateTaskStatus(taskId: string, newStatus: string) {
    // Changing a draft confirms it (the database does it too: edit_confirms_draft)
    setDeliverables(prev => prev.map(d => d.id === taskId ? { ...d, status: newStatus, needs_review: false } : d))
    await supabase.from('deliverables').update({ status: newStatus }).eq('id', taskId)
  }

  async function acceptProposal(agreementId: string, targetStatus: string = 'backlog') {
    const proposal = pendingProposals.find(p => p.id === agreementId)
    if (!proposal) return

    setPendingProposals(prev => prev.filter(p => p.id !== agreementId))
    const optimisticDeliverable: Deliverable = {
      id: `optimistic-${agreementId}`,
      project_id: project.id,
      title: (proposal.work_description ?? '').slice(0, 120) || 'Contribution',
      status: targetStatus,
      due_date: null,
      assignee_id: (proposal as CollaborationAgreement & { user_id?: string }).user_id ?? null,
      progress: 0,
      from_agreement_id: agreementId,
      user_profiles: proposal.user_profiles ?? null,
    }
    setDeliverables(prev => [...prev, optimisticDeliverable])

    const { error: agreementErr } = await supabase
      .from('collaboration_agreements')
      .update({ status: 'accepted' })
      .eq('id', agreementId)

    if (agreementErr) {
      setPendingProposals(prev => [proposal, ...prev])
      setDeliverables(prev => prev.filter(d => d.id !== optimisticDeliverable.id))
      return
    }

    const { data: newDeliverable, error: insertErr } = await supabase
      .from('deliverables')
      .insert({
        project_id: project.id,
        title: optimisticDeliverable.title,
        status: targetStatus,
        progress: 0,
        assignee_id: optimisticDeliverable.assignee_id,
        from_agreement_id: agreementId,
      })
      .select('id, project_id, title, status, due_date, due_time, circle, source, needs_review, assignee_id, progress, from_agreement_id')
      .single()

    if (insertErr || !newDeliverable) {
      setDeliverables(prev => prev.filter(d => d.id !== optimisticDeliverable.id))
      return
    }
    setDeliverables(prev => prev.map(d =>
      d.id === optimisticDeliverable.id
        ? { ...newDeliverable, user_profiles: proposal.user_profiles ?? null }
        : d
    ))
    router.refresh()
  }

  function handleDrop(columnKey: string) {
    if (!dragging) return
    if (dragging.kind === 'proposal') {
      if (columnKey === 'pending') return
      acceptProposal(dragging.id, columnKey === 'pending' ? 'backlog' : columnKey)
    } else {
      if (columnKey === 'pending') return
      updateTaskStatus(dragging.id, columnKey)
    }
    setDragging(null)
    setDropTarget(null)
  }

  async function postUpdate() {
    if (!updateText.trim() || !userId) return
    setPostingUpdate(true)
    await supabase.from('project_updates').insert({
      project_id: project.id,
      user_id: userId,
      content: updateText.trim(),
    })
    setUpdateText('')
    setPostingUpdate(false)
    router.refresh()
  }

  async function saveProjectSettings() {
    if (settingsBlock) { setNotice(settingsBlock); return }
    const circleBlock = circleChangeBlock(editCircle, userRole, leadCircles, circles)
    if (circleBlock) { setNotice(circleBlock); return }
    if (!editTitle.trim()) { setNotice({ title: 'A task needs a name', message: 'Give it a name before saving.', circle: circles.has(project.circle) ? project.circle : null }); return }
    setSavingSettings(true)
    // RLS rejects silently (0 rows, no error), so ask for the row back to tell
    const { data, error } = await supabase.from('projects').update({
      title: editTitle.trim().slice(0, 300),
      description: editDescription.trim() || null,
      status: editStatus,
      open_for_collaborators: editOpenCollab,
      circle: editCircle || null,
      team_id: editTeam || null,
      deadline: editDeadline || null,
      ...(project.tags != null || editTags.length ? { tags: editTags } : {}),
    }).eq('id', project.id).select('id')
    setSavingSettings(false)
    if (error || !data?.length) {
      setNotice({
        title: "Settings didn't save",
        message: error?.message ?? 'The database didn’t allow this change for your account.',
        circle: circles.has(project.circle) ? project.circle : null,
      })
      return
    }
    router.refresh()
  }

  // ── Render ────────────────────────────────────────────────────────────────

  return (
    <div className="ops-detail-root v4-page pj4" style={{ maxWidth: 1040 }}>

      {/* Back */}
      <div className="pj5-top">
          {circles.has(project.circle) && (
            <V4Tag seal={<CircleSeal slug={project.circle} size={16} />}>{circles.meta(project.circle).label} circle{teams.find(t => t.id === project.team_id) ? ` · ${teams.find(t => t.id === project.team_id)!.name}` : ''}</V4Tag>
          )}
          <span className="pj5-round">
            <button type="button" onClick={toggleProjectSubscription} disabled={togglingProjectSub} aria-pressed={subscribedToProject}
              title={subscribedToProject ? 'Stop watching this task' : 'Watch this task'} className={`pj5-watch${subscribedToProject ? ' on' : ''}`}>
              <V4Icon name="bell" size={16} />{subscribedToProject ? 'Watching' : 'Watch'}
            </button>
            {leadProfile?.username && <Link href={`/u/${leadProfile.username}`} aria-label="The task lead" title="The task lead" className="pj5-rbtn"><V4Icon name="user" /></Link>}
            <Link href="/calendar" aria-label="Calendar" title="Calendar" className="pj5-rbtn"><V4Icon name="calendar" /></Link>
          </span>
        </div>

      {/* ── Header ──────────────────────────────────────────────────────────── */}
      <div style={{ marginBottom: 32 }}>
        <div style={{ display: 'flex', alignItems: 'flex-start', gap: 12, flexWrap: 'wrap', marginBottom: 10 }}>
          <div style={{ flex: 1 }}>
            <>
                <h1 className="v4-ph__title pj4-title">{project.title}</h1>
                <div className="v4-tags pj4-tags">
                  <V4Pill status={statusFromDb(project.status)} label={s.label} />
                  {project.open_for_collaborators && isActiveProject(project.status) && <V4Tag icon="hand">Open for helpers</V4Tag>}
                  {leadProfile && <V4Tag>Lead · {leadProfile.first_name ?? leadProfile.username ?? 'Unknown'}</V4Tag>}
                  {creatorProfile && creatorProfile.username !== leadProfile?.username && <V4Tag>Proposed by {creatorProfile.first_name ?? creatorProfile.username ?? 'Unknown'}</V4Tag>}
                  <V4Tag>{deliverables.length} {deliverables.length === 1 ? 'subtask' : 'subtasks'}</V4Tag>
                  {project.deadline && (!['done', 'review'].includes(project.status) && isTaskOverdue(project.deadline, null, project.status)
                    ? (<V4Result tone="attention">Late · was due {fmtTaskWhen(project.deadline)}</V4Result>)
                    : <V4Tag icon="calendar">Due {fmtTaskWhen(project.deadline)}</V4Tag>)}
                </div>
              </>
            {project.description && (
              <p className="pj4-about">
                {project.description}
              </p>
            )}
          </div>

          {/* Subscribe button (with the review on, Watch sits in the top row) */}
        </div>

        {/* Project subscribers */}
        {projectSubsList.length > 0 && (
          <div style={{ marginBottom: 14 }}>
            <div className="pj5-label">
              {`${projectSubsList.length} watching`}
            </div>
            <SubscriberNames subs={projectSubsList} />
          </div>
        )}

        {openToHelp && !canPropose && (
          <p className="v4-hint">
            {userId
              ? <>Offer help once you’ve joined {COMMUNITY_NAME}. <Link href="/join">Start joining</Link></>
              : <>Offer help once you’ve joined {COMMUNITY_NAME}. <Link href="/auth/signup">Create account</Link></>}
          </p>
        )}
        {canPropose && !hasBlockingProposal && (
          <button type="button" className={`v4-btn ${showProposalForm ? 'v4-btn--secondary' : 'v4-btn--next'} pj4-offer`} onClick={() => setShowProposalForm(v => !v)}>
            <span>{showProposalForm ? 'Cancel' : 'Offer to help · start an agreement'}</span>
            {!showProposalForm && <span className="v4-btn__go"><V4Icon name="right" size={14} /></span>}
          </button>
        )}
        {canPropose && !hasBlockingProposal && false && (
          <button
            onClick={() => setShowProposalForm(v => !v)}
            style={{ display: 'block', width: '100%', maxWidth: 260, marginTop: 4, background: showProposalForm ? 'var(--bg-2)' : '#3b82f6', color: showProposalForm ? 'var(--ink-3)' : '#fff', fontSize: 13, fontWeight: 600, padding: '10px 20px', borderRadius: 'var(--radius)', border: showProposalForm ? '1px solid var(--rule)' : 'none', cursor: 'pointer', textAlign: 'center' }}
          >
            {showProposalForm ? 'Cancel' : 'Offer to help →'}
          </button>
        )}
        {canPropose && hasBlockingProposal && myProposal && (() => {
          const info = PROPOSAL_STATUS_INFO[myProposal.status]
          const result = PROPOSAL_RESULT[myProposal.status]
          if (result) return (
            <div className="pj5-offerstate">
              <V4Result tone={result.tone}>{result.label}</V4Result>
              <span>{info.note}</span>
            </div>
          )
          return (
            <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8, marginTop: 4, background: `${info.color}12`, border: `1px solid ${info.color}40`, borderRadius: 'var(--radius)', padding: '8px 14px' }}>
              <span style={{ fontSize: 10, fontWeight: 700, letterSpacing: '0.06em', textTransform: 'uppercase', color: info.color }}>{info.label}</span>
              <span style={{ fontSize: 12, color: 'var(--ink-3)' }}>{info.note}</span>
            </div>
          )
        })()}
      </div>

      {/* ── Inline proposal form ─────────────────────────────────────────────── */}
      {showProposalForm && canPropose && (
        <div className="pj5-panel pj5-offerform">
          <div className="pj5-label">
            Offer to help
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <div>
              <label style={{ display: 'block', fontSize: 12, fontWeight: 600, color: 'var(--ink-3)', marginBottom: 6 }}>
                What will you contribute? <span className="pj5-req">*</span>
              </label>
              <textarea
                value={workDesc}
                onChange={e => setWorkDesc(e.target.value)}
                placeholder="Describe what you'll do, deliver, or create for this task…"
                rows={3}
                className="v4-input pj5-field"
              />
            </div>
            <div>
              <label style={{ display: 'block', fontSize: 12, fontWeight: 600, color: 'var(--ink-3)', marginBottom: 6 }}>
                What do you expect in return? <span className="pj5-req">*</span>
              </label>
              <textarea
                value={reward}
                onChange={e => setReward(e.target.value)}
                placeholder="Mentorship, credits, revenue share, recognition…"
                rows={2}
                className="v4-input pj5-field"
              />
            </div>
            <div>
              <label style={{ display: 'block', fontSize: 12, fontWeight: 600, color: 'var(--ink-3)', marginBottom: 6 }}>
                Any conditions or notes? <span style={{ color: 'var(--ink-4)', fontWeight: 400 }}>(optional)</span>
              </label>
              <textarea
                value={conditions}
                onChange={e => setConditions(e.target.value)}
                placeholder="Timing constraints, availability, dependencies…"
                rows={2}
                className="v4-input pj5-field"
              />
            </div>
            {submitError && (
              <p className="pj5-error">{submitError}</p>
            )}
            <div style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
              <button
                onClick={submitProposal}
                disabled={submitting || !workDesc.trim() || !reward.trim()}
                className="v4-btn v4-btn--primary"
              >
                {submitting ? 'Sending…' : 'Send offer to help'}
              </button>
              <button
                onClick={() => setShowProposalForm(false)}
                className="v4-btn v4-btn--secondary"
              >
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}

      <div className="ops-detail-grid" style={{ display: 'grid', gridTemplateColumns: isAdmin ? '1fr 340px' : '1fr', gap: 32 }}>

        {/* ── Left column ────────────────────────────────────────────────────── */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 32 }}>

          {/* ── Subtask kanban ───────────────────────────────────────────────── */}
          <div>
            <div style={{ fontFamily: 'var(--mono)', fontSize: 10, letterSpacing: '0.1em', textTransform: 'uppercase', color: 'var(--ink-4)', marginBottom: 14, display: 'flex', justifyContent: 'space-between' }}>
              <span>
                Subtasks · {deliverables.length}
                {canManage && pendingProposals.length > 0 && ` · ${plural(pendingProposals.length, 'offer')} to help`}
              </span>
            </div>

            {canManage && (
              <div className="pj5-add">
                {/* Review: one row on phones too (#38: controls in one row), so the subtasks start higher */}
                <div {...({ className: 'pj5-addrow' })}>
                  <input
                    type="text"
                    value={newTaskTitle}
                    onChange={e => setNewTaskTitle(e.target.value)}
                    onKeyDown={e => e.key === 'Enter' && addSubtask()}
                    placeholder="New subtask…"
                    aria-label="New subtask"
                    className="v4-input pj5-field pj5-addtitle"
                  />
                  <div style={{ flexShrink: 0 }}>
                    <CalendarPicker
                      value={newTaskDue}
                      onChange={setNewTaskDue}
                      placeholder="Due date"
                      align="right"
                    />
                  </div>
                  {newTaskDue && (
                    <input
                      type="time"
                      value={newTaskTime}
                      onChange={e => setNewTaskTime(e.target.value)}
                      aria-label="Time (optional)"
                      title="Time (optional)"
                      className="v4-input pj5-field pj5-time"
                    />
                  )}
                  <button
                    onClick={addSubtask}
                    disabled={addingTask || !newTaskTitle.trim()}
                    className="v4-btn v4-btn--primary pj5-addbtn"
                  >
                    <><V4Icon name="plus" size={16} />{addingTask ? 'Adding…' : 'Add'}</>
                  </button>
                </div>
                {taskError && <p className="pj5-error">{taskError}</p>}
              </div>
            )}

            <div className="pj5-board">
              {PROJECT_KANBAN_COLUMNS.map(col => {
                const isTarget = dropTarget === col.key
                // Ideas also holds proposals waiting for a lead; subtasks can be Ideas or Later too (v4.122/v4.123)
                const cards = col.key === 'pending'
                  ? [...(canManage ? pendingProposals : []), ...deliverables.filter(d => d.status === 'pending')]
                  : deliverables.filter(d => d.status === col.key)
                const droppable = canManage
                return (
                  <div
                    key={col.key}
                    onDragOver={(e) => {
                      if (!droppable || !dragging) return
                      e.preventDefault()
                      e.dataTransfer.dropEffect = 'move'
                      if (dropTarget !== col.key) setDropTarget(col.key)
                    }}
                    onDragLeave={(e) => {
                      if (e.currentTarget === e.target) setDropTarget(null)
                    }}
                    onDrop={(e) => {
                      e.preventDefault()
                      handleDrop(col.key)
                    }}
                    className={`ops-col pj5-col${isTarget ? ' is-target' : ''}${cards.length === 0 && deliverables.length + (canManage ? pendingProposals.length : 0) > 0 ? ' is-empty' : ''}`}
                  >
                    <div className="pj5-colhead">
                        <V4Pill status={statusFromDb(col.key)} label={col.label} />
                        <span className="pj5-colcount">{cards.length}</span>
                      </div>

                    {cards.length === 0 ? (
                      <div className="pj5-empty">
                        {col.key === 'pending' && !canManage ? '—' : 'Empty'}
                      </div>
                    ) : (<>
                      {cards.filter(c => proposalIds.has(c.id)).map(p => {
                        const proposal = p as CollaborationAgreement
                        const name = proposal.user_profiles?.first_name ?? proposal.user_profiles?.username ?? 'Community member'
                        return (
                          <div
                            key={proposal.id}
                            draggable={canManage}
                            onDragStart={(e) => {
                              if (!canManage) return
                              e.dataTransfer.effectAllowed = 'move'
                              e.dataTransfer.setData('text/plain', proposal.id)
                              setDragging({ kind: 'proposal', id: proposal.id })
                            }}
                            onDragEnd={() => { setDragging(null); setDropTarget(null) }}
                            {...({ className: `ops-card pj5-card${canManage ? ' can-move' : ''}${dragging?.id === proposal.id ? ' is-dragging' : ''}` })}
                          >
                            <div className="pj5-cardtitle">{name}</div>
                            <div className="pj5-offerline">
                              <span style={{ color: 'var(--ink-3)' }}>Offers: </span>{proposal.work_description}
                            </div>
                            <div className="pj5-offerline">
                              <span style={{ color: 'var(--ink-3)' }}>Wants: </span>{proposal.expected_reward}
                            </div>
                            {canManage && (
                              <button
                                onClick={() => acceptProposal(proposal.id, 'backlog')}
                                className="v4-btn v4-btn--primary v4-btn--sm"
                              >
                                <><V4Icon name="check" size={14} />Accept</>
                              </button>
                            )}
                          </div>
                        )
                      })}
                      {cards.filter(c => !proposalIds.has(c.id)).map(c => {
                        const d = c as Deliverable
                        const assignee = d.user_profiles?.first_name ?? d.user_profiles?.username ?? null
                        const named = !assignee && d.assignee_name ? d.assignee_name : null
                        const isSubbed = myDeliverableSubIds.has(d.id)
                        const subsList = deliverableSubsMap[d.id] ?? []
                        const isOverdue = isTaskOverdue(d.due_date, d.due_time, d.status)
                        const otherCircle = d.circle && d.circle !== project.circle && circles.has(d.circle) ? circles.meta(d.circle) : null
                        return (
                          <div
                            key={d.id}
                            draggable={canManage}
                            onDragStart={(e) => {
                              if (!canManage) return
                              e.dataTransfer.effectAllowed = 'move'
                              e.dataTransfer.setData('text/plain', d.id)
                              setDragging({ kind: 'deliverable', id: d.id })
                            }}
                            onDragEnd={() => { setDragging(null); setDropTarget(null) }}
                            onClick={() => {
                              if (dragging) return
                              setEditModal(d)
                            }}
                            {...({ className: `ops-card pj5-card${canManage ? ' can-move' : ''}${dragging?.id === d.id ? ' is-dragging' : ''}` })}
                          >
                            <div className={`pj5-cardtitle${d.status === 'done' ? ' is-done' : ''}`}>
                              {d.needs_review && (
                                <DraftSwipe
                                  taskId={d.id} canDecide={canManage}
                                  onApproved={() => setDeliverables(prev => prev.map(x => (x.id === d.id ? { ...x, needs_review: false } : x)))}
                                  onDeclined={() => setDeliverables(prev => prev.filter(x => x.id !== d.id))}
                                />
                              )}
                              {d.title}
                            </div>
                            <div className="pj5-meta">
                                <div className="pj5-metaitems">
                                  {assignee && <span className="pj5-who">{assignee}</span>}
                                  {named && <NameTag name={named} />}
                                  <PriorityPicker taskId={d.id} priority={d.priority} canEdit={canManage} />
                                  {d.due_date && (isOverdue
                                    ? <V4Result tone="attention">{fmtTaskWhen(d.due_date, d.due_time)}<span className="sr-only"> · late</span></V4Result>
                                    : <span className="pj5-when">{fmtTaskWhen(d.due_date, d.due_time)}</span>)}
                                  {otherCircle && d.circle && <span className="pj5-circ" title={otherCircle.label}><CircleSeal slug={d.circle} size={16} />{otherCircle.label}</span>}
                                </div>
                                <button type="button" onClick={(e) => toggleDeliverableSubscription(d.id, e)} aria-pressed={isSubbed}
                                  title={isSubbed ? 'Stop watching' : 'Watch'} aria-label={isSubbed ? 'Stop watching this subtask' : 'Watch this subtask'}
                                  className={`pj5-bell${isSubbed ? ' on' : ''}`}>
                                  <V4Icon name="bell" size={16} />
                                </button>
                              </div>
                            {subsList.length > 0 && (
                              <div style={{ marginTop: 5 }}>
                                <SubscriberNames subs={subsList} max={4} />
                              </div>
                            )}
                          </div>
                        )
                      })}
                    </>)}
                  </div>
                )
              })}
            </div>
          </div>

          {/* ── Events (M14) ─────────────────────────────────────────────────── */}
          <LinkedEventsList
            events={projectEvents}
            addHref={isJoiningOrAbove(userRole) ? `/calendar?new=1&project=${project.id}` : null}
            hideWhenEmpty
          />

          {/* ── Updates feed ─────────────────────────────────────────────────── */}
          <div>
            <div style={{ fontFamily: 'var(--mono)', fontSize: 10, letterSpacing: '0.1em', textTransform: 'uppercase', color: 'var(--ink-4)', marginBottom: 14 }}>
              Updates
            </div>

            {canManage && (
              <div className="pj5-panel pj5-compose">
                <textarea
                  value={updateText}
                  onChange={e => setUpdateText(e.target.value)}
                  placeholder="Post an update on this task…"
                  aria-label="Update"
                  rows={3}
                  className="v4-input pj5-field"
                />
                <button
                  onClick={postUpdate}
                  disabled={postingUpdate || !updateText.trim()}
                  className="v4-btn v4-btn--primary"
                >
                  {postingUpdate ? 'Posting…' : 'Post update'}
                </button>
              </div>
            )}

            {updates.length === 0 ? (
              <div className="pj5-empty pj5-empty--left">No updates yet.</div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 0 }}>
                {updates.map((u, i) => {
                  const author = u.user_profiles?.first_name ?? u.user_profiles?.username ?? 'Team'
                  const date = fmtDate(u.created_at, 'day')
                  return (
                      // Review: no rail line (#37); when and who in meta text, the newest marked in ink
                      <div key={u.id} className={`pj5-update${i === 0 ? ' is-new' : ''}`}>
                        <div className="pj5-update__when"><span>{date}</span><span className="pj5-update__who">{author}</span></div>
                        <p>{u.content}</p>
                      </div>
                    )
                })}
              </div>
            )}
          </div>
        </div>

        {/* ── Right column — admin panel ────────────────────────────────────── */}
        {isAdmin && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
            <div className="pj5-panel pj5-settings">
              <div className="pj5-label">Task settings</div>

              {settingsBlock && (
                // Review: not waiting on anyone, so not yellow: a quiet note with the lock (#34, #36)
                <div className="pj5-lock">
                  <InlineIcon name="lock" />You can view these settings but not change them.{' '}
                  <button type="button" onClick={() => setNotice(settingsBlock)} className="pj5-why">
                    Why?
                  </button>
                </div>
              )}

              <div style={{ marginBottom: 12 }}>
                <label htmlFor="pj-name" style={{ display: 'block', fontSize: 12, fontWeight: 600, color: 'var(--ink-3)', marginBottom: 6 }}>Name</label>
                <input id="pj-name" value={editTitle} onChange={e => setEditTitle(e.target.value)} maxLength={300} disabled={!!settingsBlock}
                  className="v4-input pj5-field" />
              </div>

              <div style={{ marginBottom: 12 }}>
                <label htmlFor="pj-description" style={{ display: 'block', fontSize: 12, fontWeight: 600, color: 'var(--ink-3)', marginBottom: 6 }}>Description</label>
                <textarea id="pj-description" value={editDescription} onChange={e => setEditDescription(e.target.value)} rows={3} maxLength={5000} disabled={!!settingsBlock}
                  placeholder="What this task is for, and what done looks like"
                  className="v4-input pj5-field" />
              </div>

              <div style={{ marginBottom: 12 }}>
                <label htmlFor="pj-tags" style={{ display: 'block', fontSize: 12, fontWeight: 600, color: 'var(--ink-3)', marginBottom: 6 }}>Tags</label>
                {settingsBlock ? (project.tags?.length ? <TagPills tags={project.tags} max={10} /> : <span style={{ fontSize: 13, color: 'var(--ink-4)' }}>No tags</span>)
                  : <TagPicker id="pj-tags" value={editTags} onChange={setEditTags} suggestions={tagSuggestions([project, ...deliverables])} />}
              </div>

              <div style={{ marginBottom: 12 }}>
                <label style={{ display: 'block', fontSize: 12, fontWeight: 600, color: 'var(--ink-3)', marginBottom: 6 }}>Status</label>
                <select value={editStatus} onChange={e => setEditStatus(e.target.value)} aria-label="Status" className="v4-input pj5-field">
                  <option value="later">Later</option>
                  <option value="pending">Idea</option>
                  <option value="backlog">To do</option>
                  <option value="in_progress">In progress</option>
                  <option value="review">Review</option>
                  <option value="done">Done</option>
                  <option value="paused">Paused</option>
                </select>
              </div>

              <div style={{ marginBottom: 12 }}>
                <label style={{ display: 'block', fontSize: 12, fontWeight: 600, color: 'var(--ink-3)', marginBottom: 6 }}>Deadline</label>
                <CalendarPicker value={editDeadline} onChange={setEditDeadline} placeholder="No deadline" />
              </div>

              <div style={{ marginBottom: 12 }}>
                <label htmlFor="pd-circle" style={{ display: 'block', fontSize: 12, fontWeight: 600, color: 'var(--ink-3)', marginBottom: 6 }}>Circle</label>
                <CirclePicker id="pd-circle" value={editCircle} onChange={v => {
                  const next = v as CircleSlug | ''
                  const block = settingsBlock ?? circleChangeBlock(next, userRole, leadCircles, circles)
                  if (block) setNotice(block)
                  else { setEditCircle(next); if (next !== editCircle) setEditTeam('') }
                }} />
              </div>

              {editCircle && teams.some(t => t.circle === editCircle) && (
                <div style={{ marginBottom: 12 }}>
                  <label style={{ display: 'block', fontSize: 12, fontWeight: 600, color: 'var(--ink-3)', marginBottom: 6 }}>Subcircle</label>
                  <TeamPicker circle={editCircle} teams={teams} value={editTeam} onChange={setEditTeam} color={circles.meta(editCircle).color} size="sm" />
                </div>
              )}

              <label style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer', marginBottom: 14 }}>
                <input type="checkbox" checked={editOpenCollab} onChange={e => setEditOpenCollab(e.target.checked)} style={{ accentColor: 'var(--ink, #111317)' }} />
                <span style={{ fontSize: 12, color: 'var(--ink-2)' }}>Open for offers to help</span>
              </label>

              <button
                onClick={saveProjectSettings}
                disabled={savingSettings || !!settingsBlock}
                className="v4-btn v4-btn--primary v4-btn--sm"
              >
                {savingSettings ? 'Saving…' : 'Save settings'}
              </button>
            </div>
          </div>
        )}

      </div>

      <PermissionNoticeModal notice={notice} directory={circleDirectory} onClose={() => setNotice(null)} />

      {/* ── The task pop-up ─────────────────────────────────────────────────────── */}
      {editModal && (
        <TaskModal
          task={editModal}
          canManage={canManage}
          userId={userId}
          people={people}
          projects={projectOptions}
          teams={teams}
          tagSuggestions={tagSuggestions([project, ...deliverables])}
          fullPageLink={false}
          onClose={() => setEditModal(null)}
          onSaved={t => {
            // Filed into another project, or onto the board: it leaves this project's list
            setDeliverables(prev => (t.project_id === project.id ? prev.map(d => (d.id === t.id ? t : d)) : prev.filter(d => d.id !== t.id)))
            setEditModal(null)
          }}
          onDeleted={id => { setDeliverables(prev => prev.filter(d => d.id !== id)); setEditModal(null) }}
          onSubscribersChange={subs => setDeliverableSubsMap(prev => ({ ...prev, [editModal.id]: subs }))}
        />
      )}

    </div>
  )
}
