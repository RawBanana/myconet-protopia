'use client'

import type { ReactNode } from 'react'
import { CircleSeal } from '@/core/components/v4/CircleSeal'
import Link from 'next/link'
import { useCircles } from '@/core/components/CirclesProvider'
import { fmtTaskWhen, isTaskOverdue } from '@/core/lib/tasks'
import { DraftSwipe } from './DraftSwipe'
import type { Project, Deliverable, SubscriberProfile } from './types'
import { PriorityPicker } from './Priority'
import { TagPills } from './TagPicker'
import { fmtDate, initials } from '@/core/lib/format'
import { Icon } from '@/core/components/v4'
import './initiatives.css'

// ─── v4 cards (Task board, v4.62.0) ──────────────────────────────────────────
// On screen a project is a "task" and its deliverables are its "subtasks" (LEXICON, 20 Nov); a deliverable with no
// project is a task of its own. Same drag rules as the cards above.

export type Person = { id?: string | null; name: string }

function Avatars({ people, max = 3 }: { people: Person[]; max?: number }) {
  if (!people.length) return null
  return (
    <span className="ops4-avs" title={people.map(p => p.name).join(', ')}>
      {people.slice(0, max).map((p, i) => <span key={(p.id ?? p.name) + i} className="ops4-av">{initials(p.name)}</span>)}
      {people.length > max && <span className="ops4-av ops4-av--more">+{people.length - max}</span>}
    </span>
  )
}

/** The project a card's task is in */
function InProject({ title }: { title?: string | null }) {
  return title ? <div className="ops4-initiative" title={`Project: ${title}`}><Icon name="grid" size={13} /><span>{title}</span></div> : null
}

function dragProps(id: string, canMove: boolean, onDragStart?: (id: string) => void, onDragEnd?: () => void, onBlockedDrag?: () => void) {
  return {
    draggable: canMove || !!onBlockedDrag,
    onDragStart: (e: React.DragEvent) => {
      if (!canMove) { e.preventDefault(); onBlockedDrag?.(); return }
      e.dataTransfer.effectAllowed = 'move'
      e.dataTransfer.setData('text/plain', id)
      onDragStart?.(id)
    },
    onDragEnd: canMove ? () => onDragEnd?.() : undefined,
    title: canMove ? undefined : "You can't move this card. Drag it to see why",
  }
}

export function V4ProjectCard({ project, subtaskCount, doneCount, canMove, people, watchers, teamName, initiativeTitle, onOpen, onDragStart, onDragEnd, onBlockedDrag, isDragging, controls }: {
  project: Project; subtaskCount: number; doneCount: number; canMove: boolean
  /** Opens the task's window over the board; a ⌘/Ctrl-click or middle click still opens its full page */
  onOpen?: () => void
  /** The lead first, then whoever has a subtask */
  people: Person[]
  watchers: SubscriberProfile[]
  teamName?: string | null
  initiativeTitle?: string | null
  onDragStart?: (id: string) => void; onDragEnd?: () => void; onBlockedDrag?: () => void; isDragging?: boolean
  /** Its pickers for a touch screen (CardControls), for those who may change it */
  controls?: ReactNode
}) {
  const circles = useCircles()
  const meta = project.circle && circles.has(project.circle) ? circles.meta(project.circle) : null
  const deadline = project.deadline ? new Date(project.deadline + 'T00:00:00') : null
  const today = new Date(); today.setHours(0, 0, 0, 0)
  const late = !!deadline && deadline < today && project.status !== 'done'
  const pct = subtaskCount ? Math.round((doneCount / subtaskCount) * 100) : 0
  const isIdea = project.status === 'pending'
  const watchNames = watchers.map(s => s.first_name ?? s.username ?? 'Member')
  return (
    <div className={controls ? 'ops7-item' : undefined}>
    <Link prefetch={false} href={`/operations/${project.id}`} className="ops4-link"
      onClick={e => { if (!onOpen || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return; e.preventDefault(); onOpen() }}>
      <div className={`ops-card ops4-card${isDragging ? ' is-dragging' : ''}${canMove ? ' can-move' : ''}`} {...dragProps(project.id, canMove, onDragStart, onDragEnd, onBlockedDrag)}>
        <b className="ops4-title">{project.title}</b>
        <InProject title={initiativeTitle} />
        {(meta || teamName) && (
          <div className="ops4-circ">
            {meta && <CircleSeal slug={project.circle} size={16} />}
            {meta?.label}{teamName ? `${meta ? ' · ' : ''}${teamName}` : ''}
          </div>
        )}
        {!!project.tags?.length && <div className="ops4-tags"><TagPills tags={project.tags} /></div>}
        {!isIdea && subtaskCount > 0 && (
          <div className="ops4-prog" role="img" aria-label={`${doneCount} of ${subtaskCount} subtasks done`}><i style={{ width: `${pct}%` }} /></div>
        )}
        <div className="ops4-foot">
          <small>
            {subtaskCount === 0 ? (isIdea ? 'Task idea' : 'No subtasks yet') : `${doneCount}/${subtaskCount} subtasks`}
            {deadline && <span className={late ? 'ops4-late' : 'ops4-due'}>{late ? 'late · ' : ''}{fmtDate(deadline, 'day')}</span>}
            {watchNames.length > 0 && <span className="ops4-watch" title={`Watching: ${watchNames.join(', ')}`}>{watchNames.length} watching</span>}
          </small>
          <Avatars people={people} />
        </div>
      </div>
    </Link>
    {controls}
    </div>
  )
}

export function V4TaskCard({ task, canMove, onOpen, projectTitle, initiativeTitle, onDragStart, onDragEnd, onBlockedDrag, isDragging, onApproved, onDeclined, controls }: {
  task: Deliverable; canMove: boolean; onOpen: () => void
  /** In the Subtasks view: the task it belongs to */
  projectTitle?: string | null
  initiativeTitle?: string | null
  onApproved?: () => void; onDeclined?: () => void
  onDragStart?: (id: string) => void; onDragEnd?: () => void; onBlockedDrag?: () => void; isDragging?: boolean
  /** Its pickers for a touch screen (CardControls), for those who may change it */
  controls?: ReactNode
}) {
  const circles = useCircles()
  const meta = task.circle && circles.has(task.circle) ? circles.meta(task.circle) : null
  const late = isTaskOverdue(task.due_date, task.due_time, task.status)
  const who = task.user_profiles?.first_name ?? task.assignee_username ?? (!task.assignee_id ? task.assignee_name : null) ?? null
  return (
    <div className={controls ? 'ops7-item' : undefined}>
    <div role="button" tabIndex={0} aria-label={task.title} onClick={onOpen} onKeyDown={e => { if (e.key === 'Enter') onOpen() }} className="ops4-link">
      <div className={`ops-card ops4-card ops4-card--task${isDragging ? ' is-dragging' : ''}${canMove ? ' can-move' : ''}`} style={{ ['--c' as string]: meta?.color ?? 'var(--ink-4)' }}
        {...dragProps(`task:${task.id}`, canMove, onDragStart, onDragEnd, onBlockedDrag)}>
        <span className="ops4-kind">{projectTitle ? `Subtask · ${projectTitle}` : 'Task of its own'}</span>
        <b className="ops4-title">
          {task.needs_review && <DraftSwipe taskId={task.id} canDecide={canMove} onApproved={onApproved} onDeclined={onDeclined} />}{task.title}
        </b>
        <InProject title={initiativeTitle} />
        {!!task.tags?.length && <div className="ops4-tags"><TagPills tags={task.tags} /></div>}
        <div className="ops4-foot">
          <small>
            <PriorityPicker key={task.priority} taskId={task.id} priority={task.priority} canEdit={canMove} />
            {meta && !projectTitle ? <>{meta.label}</> : null}
            {task.due_date && <span className={late ? 'ops4-late' : 'ops4-due'}>{late ? 'late · ' : ''}{fmtTaskWhen(task.due_date, task.due_time)}</span>}
          </small>
          {who && <Avatars people={[{ id: task.assignee_id, name: who }]} />}
        </div>
      </div>
    </div>
    {controls}
    </div>
  )
}
