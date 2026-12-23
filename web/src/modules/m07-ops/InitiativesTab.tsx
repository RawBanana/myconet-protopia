'use client'

import { useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { Button, Icon } from '@/core/components/v4'
import { CircleSeal } from '@/core/components/v4/CircleSeal'
import { useCircles } from '@/core/components/CirclesProvider'
import { fmtDate, plural } from '@/core/lib/format'
import { InitiativeModal } from './InitiativeModal'
import { PersonAvatar } from './PersonPicker'
import type { TaskPerson } from './TaskModal'
import type { Deliverable, Project } from './types'
import { INITIATIVE_STATUSES, initiativeHref, initiativeProgress, isPastTarget, type Initiative } from './lib/initiatives'
import './initiatives.css'

/** The bar and its count: "12 of 28 done" */
export function InitiativeBar({ done, total, pct }: { done: number; total: number; pct: number }) {
  return (
    <span className="in-bar">
      <span className="ops4-prog" role="img" aria-label={`${done} of ${total} done`}><i style={{ width: `${pct}%` }} /></span>
      <small>{total ? `${pct}% · ${done} of ${total} done` : 'No tasks yet'}</small>
    </span>
  )
}

/** Operations › Projects: every project with its lead, dates, progress and what's late, by status */
export function InitiativesTab({ initiatives, projects, tasks, people, userId, canStart }: {
  initiatives: Initiative[]
  projects: Project[]
  tasks: Deliverable[]
  people: TaskPerson[]
  userId: string | null
  canStart: boolean
}) {
  const circles = useCircles()
  const router = useRouter()
  const [starting, setStarting] = useState(false)
  const start = canStart ? <Button variant="secondary" size="sm" icon="plus" onClick={() => setStarting(true)}>New project</Button> : null
  return (
    <section aria-label="Projects">
      <div className="in-intro">
        <p>A project brings tasks from any circle together, with one lead, dates and its progress.</p>
        {start}
      </div>
      {initiatives.length === 0 && <div className="in-none">No projects yet.{canStart ? ' Start one, then put tasks in it.' : ''}</div>}
      {INITIATIVE_STATUSES.map(s => {
        const list = initiatives.filter(i => i.status === s.key)
        if (!list.length) return null
        return (
          <div key={s.key} className="in-group">
            <h2>{s.label} <span>{list.length}</span></h2>
            <ul className="in-list">
              {list.map(i => {
                const p = initiativeProgress(i.id, projects, tasks)
                const lead = people.find(x => x.id === i.lead_user_id)
                const past = isPastTarget(i)
                return (
                  <li key={i.id}>
                    <Link href={initiativeHref(i.id)} className="in-row">
                      <span className="in-name">
                        <b>{i.title}</b>
                        <span className="in-circles">
                          {p.circles.filter(c => circles.has(c)).map(c => <span key={c} title={circles.meta(c).label}><CircleSeal slug={c} size={16} /></span>)}
                          {plural(p.tasks, 'task')}
                        </span>
                      </span>
                      <span className="in-lead">{lead ? <><PersonAvatar name={lead.name} src={lead.avatar_url} size={24} />{lead.name}</> : <em>No lead yet</em>}</span>
                      <span className={`in-when${past ? ' ops4-late' : ''}`}>
                        {i.target_date ? <>{past ? 'was due ' : 'by '}{fmtDate(i.target_date, 'day', { yearIfOther: true })}</> : <em>No target date</em>}
                      </span>
                      <InitiativeBar done={p.stepsDone} total={p.steps} pct={p.pct} />
                      <span className="in-late">{p.late > 0 && <span className="ops4-late"><Icon name="alert" size={14} />{p.late} late</span>}</span>
                    </Link>
                  </li>
                )
              })}
            </ul>
          </div>
        )
      })}
      {starting && <InitiativeModal initiative={null} people={people} userId={userId} onClose={() => setStarting(false)} onSaved={i => router.push(initiativeHref(i.id))} />}
    </section>
  )
}
