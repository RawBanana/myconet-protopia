'use client'

import { useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import type { SupabaseClient } from '@supabase/supabase-js'
import { Button, Chip, ChipRow, EmptyState, Icon, PageHeader, Tag } from '@/core/components/v4'
import { createClient } from '@/core/lib/supabase/client'
import type { Busy, Failed } from '@/core/lib/use-each'
import { fmtDate, plural } from '@/core/lib/format'
import { change, KIND_LABEL, KINDS_LABEL, SORTED_KINDS, withUnit, type Measure, type Note, type Rule, type SortedKind } from './lib'
import { useRun, type Run } from './parts'
import './brain.css'

const db = () => createClient() as unknown as SupabaseClient

/** Rows come from the server and follow it live (LiveRefresh), so nothing here copies them into state */
export default function BrainClient({ admin, measures, waiting, notes, rules }: {
  admin: boolean; measures: Measure[]; waiting: number; notes: Note[]; rules: Rule[]
}) {
  const { busy, error, run } = useRun()

  return (
    <div className="v4-page brn">
      <PageHeader title="Living brain"
        subtitle="What the portal learned, and the numbers behind the order of events. Only the team sees this page."
        actions={<><Button href="/order">Order of events</Button><Button variant="secondary" disabled={busy('think')} onClick={() => void run('think', () => db().rpc('brain_think_now'))}>{busy('think') ? 'Looking…' : 'Look again now'}</Button></>} />
      {error('think') && <p className="brn-error" role="alert">{error('think')}</p>}

      <Link href="/order#answers" className="v4-card brn-asks"><Icon name="flag" size={20} /><span><b>{waiting ? `${plural(waiting, 'suggestion')} ${waiting === 1 ? 'waits' : 'wait'} for an answer` : 'Nothing waits for an answer'}</b><small>What it suggests is answered in Order of events</small></span><Icon name="right" size={16} /></Link>

      <div className="brn-cols">
        <Knows notes={notes} busy={busy} error={error} run={run} />
        <div>
          <Tell />
          <Numbers measures={measures} rules={rules} admin={admin} busy={busy} error={error} run={run} />
        </div>
      </div>
    </div>
  )
}

function Tell() {
  const router = useRouter()
  const [text, setText] = useState('')
  const [state, setState] = useState<'idle' | 'busy'>('idle')
  const [said, setSaid] = useState<{ ok: boolean; text: string } | null>(null)
  async function send() {
    setState('busy'); setSaid(null)
    try {
      const res = await fetch('/api/brain/tell', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text }) })
      const r = await res.json() as { error?: string; sorted?: boolean; notes?: number; proposals?: number }
      if (!res.ok) throw new Error(r.error)
      setText('')
      const got = [r.notes && `${r.notes} to remember`, r.proposals && `${r.proposals} to answer in Order of events`].filter(Boolean).join(', ')
      setSaid({ ok: true, text: !r.sorted ? 'Saved. It will be sorted tomorrow morning.' : got ? `Sorted: ${got}.` : 'Read. There was nothing new in it.' })
      router.refresh()
    } catch (e) { setSaid({ ok: false, text: e instanceof TypeError || !(e as Error).message ? 'That didn’t send. Your words are still here: try again.' : (e as Error).message }) }
    setState('idle')
  }
  return (
    <section className="v4-card brn-tell">
      <label htmlFor="brn-tell"><b>Tell it something</b><small>A decision, something that went wrong, an idea, notes from a talk. It sorts the rest. Leave out private things about people.</small></label>
      <textarea id="brn-tell" className="v4-input" rows={4} maxLength={12000} value={text} onChange={e => setText(e.target.value)} />
      <div className="brn-actions">
        <Button size="sm" disabled={state === 'busy' || !text.trim()} onClick={() => void send()}>{state === 'busy' ? 'Sorting…' : 'Tell it'}</Button>
        {said && <span className={said.ok ? 'v4-hint' : 'brn-error'} role="status">{said.text}</span>}
      </div>
    </section>
  )
}

function Numbers({ measures, rules, admin, busy, error, run }: { measures: Measure[]; rules: Rule[]; admin: boolean; busy: Busy; error: Failed; run: Run }) {
  const known = measures.filter(m => m.value != null)
  return (
    <section>
      <div className="brn-head"><h2>The numbers</h2></div>
      <div className="v4-card brn-numbers">
        {known.map(m => {
          const c = change(m)
          const body = <><span>{m.label}{c && <small className={c.good ? 'is-good' : 'is-bad'}>{c.text} on {fmtDate(m.before_day!)}</small>}</span><b>{withUnit(m.value!, m.unit)}</b></>
          return m.link ? <Link key={m.key} href={m.link} title={m.hint ?? undefined}>{body}</Link> : <div key={m.key} title={m.hint ?? undefined}>{body}</div>
        })}
      </div>
      {admin && rules.length > 0 && (
        <details className="brn-more">
          <summary>What it watches for</summary>
          <p className="v4-hint">It speaks up when a number crosses the line. Each “No” makes it wait longer before it asks again.</p>
          {rules.map(r => {
            const m = measures.find(x => x.key === r.measure)
            const quiet = r.quiet_until && r.quiet_until > new Date().toISOString() ? r.quiet_until : null
            return (
              <div className="brn-rule" key={r.key}>
                <label><input type="checkbox" checked={r.is_on} disabled={busy(r.key)} onChange={() => void run(r.key, () => db().from('brain_rules').update({ is_on: !r.is_on }).eq('key', r.key))} /> {m?.label ?? r.measure}</label>
                <span>at
                  <input className="v4-input" type="number" aria-label={`${m?.label ?? r.measure}: the line`} defaultValue={r.threshold} disabled={busy(r.key)}
                    onBlur={e => { const n = Number(e.target.value); if (e.target.value !== '' && Number.isFinite(n) && n !== r.threshold) void run(r.key, () => db().from('brain_rules').update({ threshold: n }).eq('key', r.key)) }} />
                  {m?.unit} or {r.op === '>=' ? 'more' : 'less'}</span>
                <small>{r.said_yes} yes, {r.said_no} no{quiet ? `, quiet until ${fmtDate(quiet)}` : ''}</small>
                {error(r.key) && <p className="brn-error" role="alert">{error(r.key)}</p>}
              </div>
            )
          })}
        </details>
      )}
    </section>
  )
}

function Knows({ notes, busy, error, run }: { notes: Note[]; busy: Busy; error: Failed; run: Run }) {
  const [kind, setKind] = useState<SortedKind | 'all'>('all')
  const [open, setOpen] = useState<{ id: string; body: string; kind: SortedKind } | null>(null)
  const [all, setAll] = useState(false)
  // Only its own: another note may have been opened while this one saved
  const shut = (id: string) => setOpen(o => (o?.id === id ? null : o))
  const told = notes.filter(n => n.kind === 'told')
  const sorted = notes.filter(n => n.kind !== 'told')
  const list = kind === 'all' ? sorted : sorted.filter(n => n.kind === kind)
  const shown = all ? list : list.slice(0, 12)
  return (
    <section id="knows">
      <div className="brn-head"><h2>What it knows</h2></div>
      {told.map(n => (
        <div className="v4-card brn-told" key={n.id}>
          <p>{n.body.length > 240 ? `${n.body.slice(0, 240)}…` : n.body}</p>
          <div className="brn-actions">
            <Tag>Not sorted yet</Tag>
            <Button size="sm" variant="secondary" disabled={busy(n.id)} onClick={() => void run(n.id, async () => {
              const res = await fetch('/api/brain/tell', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ id: n.id }) })
              const r = await res.json().catch(() => ({})) as { error?: string; sorted?: boolean }
              return { error: res.ok && r.sorted ? null : { message: r.error ?? 'It couldn’t be sorted just now. It tries again tomorrow morning.' } }
            })}>{busy(n.id) ? 'Sorting…' : 'Sort it now'}</Button>
          </div>
          {error(n.id) && <p className="brn-error" role="alert">{error(n.id)}</p>}
        </div>
      ))}
      <ChipRow>
        <Chip on={kind === 'all'} onClick={() => setKind('all')} count={sorted.length}>All</Chip>
        {SORTED_KINDS.filter(k => sorted.some(n => n.kind === k)).map(k => <Chip key={k} on={kind === k} onClick={() => setKind(k)} count={sorted.filter(n => n.kind === k).length}>{KINDS_LABEL[k]}</Chip>)}
      </ChipRow>
      {!sorted.length && <EmptyState title="It doesn’t know anything yet" text="Tell it something above." />}
      <div className="brn-notes">
        {shown.map(n => (
          <article className="v4-card brn-note" key={n.id}>
            {open?.id === n.id ? (
              <>
                <select className="v4-input" aria-label="Kind" value={open.kind} onChange={e => setOpen({ ...open, kind: e.target.value as SortedKind })}>{SORTED_KINDS.map(k => <option key={k} value={k}>{KIND_LABEL[k]}</option>)}</select>
                <textarea className="v4-input" aria-label="Note" rows={4} maxLength={2000} value={open.body} onChange={e => setOpen({ ...open, body: e.target.value })} />
                <div className="brn-actions">
                  <Button size="sm" disabled={busy(n.id) || !open.body.trim()} onClick={() => void run(n.id, () => db().from('brain_notes').update({ body: open.body.trim(), kind: open.kind }).eq('id', n.id)).then(ok => { if (ok) shut(n.id) })}>Save</Button>
                  <Button size="sm" variant="quiet" onClick={() => setOpen(null)}>Cancel</Button>
                  <Button size="sm" variant="danger" disabled={busy(n.id)} onClick={() => void run(n.id, () => db().from('brain_notes').update({ status: 'dropped' }).eq('id', n.id)).then(ok => { if (ok) shut(n.id) })}>Forget</Button>
                </div>
                {error(n.id) && <p className="brn-error" role="alert">{error(n.id)}</p>}
              </>
            ) : (
              <>
                <div className="brn-note__top"><Tag>{KIND_LABEL[n.kind]}</Tag><Button size="sm" variant="quiet" aria-label={`Edit: ${n.body.slice(0, 60)}`} onClick={() => setOpen({ id: n.id, body: n.body, kind: n.kind as SortedKind })}>Edit</Button></div>
                <p>{n.body}</p>
                <small>{{ person: 'Told by the team', talk: 'From a conversation', meeting: 'From a meeting', brain: 'Learned by itself' }[n.source]}, {fmtDate(n.created_at)}</small>
              </>
            )}
          </article>
        ))}
      </div>
      {list.length > shown.length && <Button variant="secondary" size="sm" onClick={() => setAll(true)}>Show all {list.length}</Button>}
    </section>
  )
}
