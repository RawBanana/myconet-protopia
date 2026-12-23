'use client'
import { useState } from 'react'
import { Chip, ChipRow, IconTile, List, ListRow, SectionHead, StatusPill, statusFromDb } from '@/core/components/v4'
import { fmtDate } from '@/core/lib/format'

export type DashTask = {
  id: string; title: string; status: string; due: string | null
  projectId: string | null; projectTitle: string | null; circle: string | null
  /** The project it's in (initiatives), its own or its task's */
  initiative: string | null
}
/** A step of the order of events: what the community does now, or next (brain_focus) */
export type Focus = { state: 'now' | 'next'; title: string; initiative_id: string }

const FILTERS: [string, string][] = [['open', 'Not done'], ['backlog', 'To do'], ['in_progress', 'In progress'], ['review', 'Review'], ['done', 'Done']]

/**
 * Your tasks on My dashboard (My tasks is no longer its own page). First only the ones for what the community does now,
 * or for the next step when there are none (the board was too long to start from); the board's own columns after that.
 */
export default function YourTasks({ tasks, focus = [] }: { tasks: DashTask[]; focus?: Focus[] }) {
  const forStep = (s?: Focus) => (s ? tasks.filter(t => t.status !== 'done' && t.initiative === s.initiative_id) : [])
  const step = [focus.find(s => s.state === 'now'), focus.find(s => s.state === 'next')].find(s => forStep(s).length)
  const first = forStep(step)
  const [picked, setF] = useState<string | null>(null)
  // Follows the order: when the step is done or changes, so does what comes first
  const f = picked && (picked !== 'first' || step) ? picked : step ? 'first' : 'open'
  const [all, setAll] = useState(false)
  const list = f === 'first' ? first : tasks.filter(t => f === 'open' ? t.status !== 'done' : t.status === f)
  const shown = all ? list : list.slice(0, 5)
  const openCount = tasks.filter(t => t.status !== 'done').length

  return (
    <>
      <SectionHead title={`Your tasks · ${openCount} not done`} action={{ href: '/operations', label: 'Open Operations →' }} />
      <ChipRow>
        {step && <Chip on={f === 'first'} onClick={() => { setF('first'); setAll(false) }} count={first.length}>First: {step.title}</Chip>}
        {FILTERS.map(([k, label]) => <Chip key={k} on={f === k} onClick={() => { setF(k); setAll(false) }}>{label}</Chip>)}
      </ChipRow>
      <List>
        {shown.length ? shown.map(t => (
          <ListRow key={t.id} href={t.projectId ? `/operations/${t.projectId}` : `/operations?task=${t.id}`}
            lead={<IconTile name="tasks" tone="grey" />}
            title={t.title}
            meta={[t.projectTitle ?? 'On the board', t.due ? `due ${fmtDate(t.due + 'T12:00:00Z', 'weekday')}` : null].filter(Boolean).join(' · ')}
            trail={<StatusPill status={statusFromDb(t.status)} />} />
        )) : <ListRow title="No tasks with this status" />}
      </List>
      {list.length > 5 && !all && (
        <p className="v4-more"><button type="button" className="v4-btn v4-btn--quiet" onClick={() => setAll(true)}>See all {list.length} tasks →</button></p>
      )}
    </>
  )
}
