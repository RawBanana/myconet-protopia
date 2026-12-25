'use client'
import { useState } from 'react'
import Link from 'next/link'
import { Button, Chip, ChipRow, Icon, statusFromDb, STATUS_LABEL } from '@/core/components/v4'
import { CircleSeal } from '@/core/components/v4/CircleSeal'
import { useCircles } from '@/core/components/CirclesProvider'
import { createClient } from '@/core/lib/supabase/client'
import { fmtDate } from '@/core/lib/format'
import { dueWords, type DayTask } from './today'

const FIRST = 5
const STATUSES = ['backlog', 'in_progress', 'review', 'done'] as const
const day = (iso: string) => fmtDate(`${iso}T12:00:00Z`, 'weekday', { timeZone: 'UTC' })
const href = (t: DayTask) => t.big ? `/operations/${t.id}` : t.parentId ? `/operations/${t.parentId}?task=${t.id}` : `/operations?task=${t.id}`

/** Where it stands, in the line under the title; To do goes without saying */
const standing = (t: DayTask) => t.status !== 'backlog' && <span key="s">{STATUS_LABEL[statusFromDb(t.status)]}</span>

/** What the database said, in words for the page */
function why(e: { code?: string; message: string }): string {
  return e.code === '42501' || e.code === 'P0001' ? `${e.message}.` : 'That didn’t save. Check your connection and try again.'
}

/** A row that was just changed stays where it was, with Undo, though the server's list no longer has it */
type Kept = { task: DayTask; at: number }
function withKept(tasks: DayTask[], kept: Kept[]): DayTask[] {
  const out = tasks.filter(t => !kept.some(k => k.task.id === t.id))
  for (const k of [...kept].sort((a, b) => a.at - b.at)) out.splice(Math.min(k.at, out.length), 0, k.task)
  return out
}

/** Your tasks: tick one off, or open it here to change where it stands and write a note */
export function MyTasks({ tasks, today }: { tasks: DayTask[]; today: string }) {
  const [kept, setKept] = useState<Kept[]>([])
  const [open, setOpen] = useState<string | null>(null)
  const [all, setAll] = useState(false)
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<{ id: string; text: string } | null>(null)
  const rows = withKept(tasks, kept)
  const shown = all ? rows : rows.slice(0, FIRST)

  async function save(t: DayTask, status: string | null, notes: string | null): Promise<boolean> {
    setBusy(t.id); setError(null)
    // A null leaves that field as it is (update_my_task); the generated types don't know
    const { error: e } = await createClient().rpc('update_my_task', { p_task: t.id, p_status: status as string, p_notes: notes as string })
    setBusy(null)
    if (e) setError({ id: t.id, text: why(e) })
    return !e
  }
  async function setStatus(t: DayTask, status: string) {
    const was = kept.find(k => k.task.id === t.id)
    if (status === 'done') {
      const at = rows.findIndex(r => r.id === t.id)
      setKept(k => [...k, { task: t, at }])
      setOpen(null)
      if (!await save(t, 'done', null)) setKept(k => k.filter(x => x.task.id !== t.id))
    } else if (await save(t, status, null) && was) setKept(k => k.filter(x => x !== was))
  }

  if (!rows.length) return <p className="tdy-none">Nothing with your name on it. Tasks you take, or that someone gives you, show here.</p>
  return (
    <>
      <ul className="tdy-list">
        {shown.map(t => {
          const done = kept.some(k => k.task.id === t.id)
          const due = dueWords(t.due, t.status, today, day)
          const words = (
            <>
              <b>{t.title}</b>
              <small>{done ? 'Done' : [due && <span key="d" className={due.late ? 'tdy-late' : undefined}>{due.text}</span>, standing(t), t.parent && <span key="p">{t.parent}</span>, t.priority === 'high' && <span key="h">High priority</span>].filter(Boolean)}</small>
            </>
          )
          if (t.big) return (
            <li key={t.id}>
              <Link prefetch={false} href={href(t)} className="tdy-row tdy-row--big">
                <span className="tdy-lead"><Icon name="board" size={20} /></span>
                <span className="tdy-main">{words}</span>
                <span className="tdy-end"><Icon name="right" size={16} /></span>
              </Link>
            </li>
          )
          return (
            <li key={t.id} className={done ? 'tdy-done' : undefined}>
              <div className="tdy-row">
                <button type="button" className="tdy-tick" role="checkbox" aria-checked={done} disabled={busy === t.id} aria-label={done ? `Not done: ${t.title}` : `Done: ${t.title}`}
                  onClick={() => setStatus(t, done ? t.status : 'done')}><i>{done && <Icon name="check" size={15} />}</i></button>
                {done
                  ? <span className="tdy-main">{words}</span>
                  : <button type="button" className="tdy-main" aria-expanded={open === t.id} onClick={() => setOpen(o => o === t.id ? null : t.id)}>{words}</button>}
                {done && <button type="button" className="tdy-undo" disabled={busy === t.id} onClick={() => setStatus(t, t.status)}>Undo</button>}
              </div>
              {open === t.id && !done && <Details key={t.id} task={t} busy={busy === t.id} onStatus={s => setStatus(t, s)} onNote={n => save(t, null, n)} />}
              {error?.id === t.id && <p className="tdy-error" role="alert">{error.text}</p>}
            </li>
          )
        })}
      </ul>
      {rows.length > FIRST && <button type="button" className="tdy-all" onClick={() => setAll(a => !a)}>{all ? 'Show fewer' : `Show all ${rows.length}`}</button>}
    </>
  )
}

function Details({ task: t, busy, onStatus, onNote }: { task: DayTask; busy: boolean; onStatus: (s: string) => void; onNote: (n: string) => Promise<boolean> }) {
  const [note, setNote] = useState(t.notes ?? '')
  const [saved, setSaved] = useState(t.notes ?? '')
  return (
    <div className="tdy-more">
      <div className="tdy-status" role="group" aria-label="Where it stands">
        {STATUSES.map(s => <button key={s} type="button" aria-pressed={t.status === s} disabled={busy} onClick={() => t.status !== s && onStatus(s)}>{STATUS_LABEL[statusFromDb(s)]}</button>)}
      </div>
      <textarea value={note} onChange={e => setNote(e.target.value)} rows={2} maxLength={5000} aria-label="Note" placeholder="Add a note for the others on it" />
      <div className="tdy-foot">
        {note.trim() !== saved.trim()
          ? <Button size="sm" disabled={busy} onClick={async () => { const n = note.trim(); if (await onNote(n)) setSaved(n) }}>{busy ? 'Saving…' : 'Save note'}</Button>
          : <span />}
        <Link prefetch={false} href={href(t)}>Open the task</Link>
      </div>
    </div>
  )
}

/** Your circles' tasks: what nobody has comes first, and you can take it */
export function TeamTasks({ tasks, circles, today }: { tasks: DayTask[]; circles: string[]; today: string }) {
  const all = useCircles()
  const [kept, setKept] = useState<Kept[]>([])
  const [circle, setCircle] = useState<string | null>(null)
  const [more, setMore] = useState(false)
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<{ id: string; text: string } | null>(null)
  const list = withKept(tasks, kept)
  const has = circles.filter(c => list.some(t => t.circle === c))
  const picked = circle && has.includes(circle) ? circle : null
  const rows = picked ? list.filter(t => t.circle === picked) : list
  const shown = more ? rows : rows.slice(0, FIRST)

  async function take(t: DayTask, yes: boolean) {
    setBusy(t.id); setError(null)
    // Not in the generated types yet (instance/migrations/20270308900000_protopia_today.sql)
    const { error: e } = await (createClient() as unknown as import('@supabase/supabase-js').SupabaseClient).rpc('task_take', { p_task: t.id, p_take: yes })
    setBusy(null)
    if (e) { setError({ id: t.id, text: why(e) }); return }
    if (yes) setKept(k => [...k, { task: t, at: list.findIndex(r => r.id === t.id) }])
    else setKept(k => k.filter(x => x.task.id !== t.id))
  }

  if (!rows.length) return <p className="tdy-none">Nothing open right now. New tasks in your circles show here.</p>
  return (
    <>
      {has.length > 1 && (
        <ChipRow>
          <Chip on={!picked} onClick={() => setCircle(null)}>All</Chip>
          {has.map(c => <Chip key={c} on={picked === c} onClick={() => { setCircle(c); setMore(false) }} count={list.filter(t => t.circle === c).length}>{all.has(c) ? all.label(c) : c}</Chip>)}
        </ChipRow>
      )}
      <ul className="tdy-list">
        {shown.map(t => {
          const mine = kept.some(k => k.task.id === t.id)
          const due = dueWords(t.due, t.status, today, day)
          return (
            <li key={t.id}>
              <div className="tdy-row">
                <span className="tdy-lead"><CircleSeal slug={t.circle} size={22} title /></span>
                <Link prefetch={false} href={href(t)} className="tdy-main">
                  <b>{t.title}</b>
                  <small>{[(mine || t.who) && <span key="w">{mine ? 'Yours now' : t.who}</span>, due && <span key="d" className={due.late ? 'tdy-late' : undefined}>{due.text}</span>, standing(t)].filter(Boolean)}</small>
                </Link>
                {mine ? <button type="button" className="tdy-undo" disabled={busy === t.id} onClick={() => take(t, false)}>Undo</button>
                  : !t.who && <Button size="sm" variant="secondary" disabled={busy === t.id} aria-label={`Take it: ${t.title}`} onClick={() => take(t, true)}>Take it</Button>}
              </div>
              {error?.id === t.id && <p className="tdy-error" role="alert">{error.text}</p>}
            </li>
          )
        })}
      </ul>
      {rows.length > FIRST && <button type="button" className="tdy-all" onClick={() => setMore(m => !m)}>{more ? 'Show fewer' : `Show all ${rows.length}`}</button>}
    </>
  )
}
