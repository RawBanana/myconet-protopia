'use client'
import { useCallback, useEffect, useRef, useState } from 'react'
import { Button, Icon, Result, SectionHead } from '@/core/components/v4'
import { fmtDate, plural } from '@/core/lib/format'
import { useEach } from '@/core/lib/use-each'
import { useSpeech } from '@/core/lib/use-speech'
import { ANSWER_MAX, type SpokenAnswer, type Topic } from './topics'
import type { TopicsPage } from './topics-server'
import '@/modules/gaps/gaps.css'
import './questions.css'

/**
 * What guests asked and the assistant couldn't answer (Roux, 29 Dec 2026), a missing fact like any other data gap: the same
 * question from several people once, an answer we already have to confirm with one tap, the rest to say or write, one at a
 * time or several at once. Every answer goes to what the assistant knows. Nothing goes to a guest unless they are ticked.
 * On Admin › WhatsApp › AI assistant, and the first few (`first`) on Data gaps.
 */
const URL = '/api/admin/whatsapp/ai/topics'
async function call<T>(body?: object): Promise<{ body: T; error: null } | { body: null; error: string }> {
  const res = await fetch(URL, { cache: 'no-store', ...(body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {}) }).catch(() => null)
  if (!res) return { body: null, error: 'That didn’t work. Check your connection and try again.' }
  const b = await res.json().catch(() => ({})) as T & { error?: string }
  return res.ok ? { body: b, error: null } : { body: null, error: b.error ?? 'Something went wrong. Try again.' }
}

type Save = (items: { id: string; answer: string; send?: { phone: string; ref: string }[] }[], key: string) => Promise<boolean>

export default function GuestQuestions({ first, onTaught }: { first?: number; onTaught?: () => void }) {
  const [page, setPage] = useState<TopicsPage | null>(null)
  const [error, setError] = useState('')
  const [grouping, setGrouping] = useState(false)
  const [last, setLast] = useState<{ said: string; undo?: string[] } | null>(null)
  const { run, busy, error: failed } = useEach({ refresh: false })
  const tried = useRef(false)

  const load = useCallback(async (): Promise<TopicsPage | null> => {
    const r = await call<TopicsPage>()
    if (r.error !== null) { setError(r.error); return null }
    setError(''); setPage(r.body)
    return r.body
  }, [])
  const group = useCallback(async (left: number) => {
    setGrouping(true)
    // A long list goes in parts; it stops when a part changes nothing
    for (let i = 0; i < 6 && left; i++) {
      const r = await call({ do: 'group' })
      if (r.error !== null) { setError(r.error); break }
      const next = (await load())?.loose ?? 0
      if (next >= left) break
      left = next
    }
    setGrouping(false)
  }, [load])
  useEffect(() => {
    void Promise.resolve().then(load).then(p => { if (p?.loose && p.ai && !tried.current) { tried.current = true; void group(p.loose) } })
  }, [load, group])
  useEffect(() => { if (!last) return; const t = setTimeout(() => setLast(null), 12000); return () => clearTimeout(t) }, [last])

  const act = async (key: string, body: object, said?: string) => {
    let ids: string[] | undefined
    setLast(null)
    const ok = await run(key, async () => {
      const r = await call<{ ids?: string[] }>(body)
      if (r.error !== null) return { error: { message: r.error } }
      ids = r.body.ids; await load()
      return { error: null }
    })
    if (ok && said) setLast({ said, undo: ids })
    return ok
  }
  const save: Save = async (items, key) => {
    let out: { ids: string[]; unsent: { phone: string; why: string }[] } | null = null
    setLast(null)
    const ok = await run(key, async () => {
      const r = await call<{ ids: string[]; unsent: { phone: string; why: string }[] }>({ do: 'answer', items })
      if (r.error !== null) return { error: { message: r.error } }
      out = r.body; await load()
      return { error: null }
    })
    if (!ok || !out) return false
    const { ids, unsent } = out as { ids: string[]; unsent: { phone: string; why: string }[] }
    const sent = items.reduce((n, i) => n + (i.send?.length ?? 0), 0)
    if (unsent.length) setLast({ said: `Saved, but not sent: ${unsent[0].why}` })
    // What was sent can't be taken back, so neither can the answer
    else setLast({ said: sent ? 'Saved and sent.' : ids.length === 1 ? 'Saved. The assistant knows it now.' : `${ids.length} answers saved. The assistant knows them now.`, undo: sent ? undefined : ids })
    onTaught?.()
    return true
  }

  if (!page) return error ? <section id="questions"><SectionHead title="Questions from guests" /><p className="gap-failed" role="alert">{error}</p></section> : null
  const confirm = page.topics.filter(t => t.kind === 'confirm')
  const team = page.topics.filter(t => t.kind === 'team')
  const aside = page.topics.filter(t => t.kind === 'aside')
  if (first && !confirm.length && !team.length) return null
  const all = [...confirm, ...team]
  const shown = first ? all.slice(0, first) : all
  const asked = all.reduce((n, t) => n + t.asked.length, 0)
  const card = (t: Topic) => <TopicCard key={t.id} t={t} busy={busy(t.id)} failed={failed(t.id)} save={save} act={act} />

  return (
    <section id="questions" className="gq">
      <SectionHead title="Questions from guests" />
      <p className="gq-lead">{!all.length ? <span>Nothing is waiting for an answer.</span> : <>
        {team.length > 0 && <><b>{team.length} to answer</b>{confirm.length > 0 ? ', ' : '. '}</>}{confirm.length > 0 && <><b>{confirm.length} to confirm</b>. </>}
        <span>Together they settle {plural(asked, 'question')}.</span> <span>Nothing is sent to a guest unless you tick them.</span>
      </>}</p>
      {grouping && <p className="v4-hint" role="status">Putting new questions with the ones that ask the same…</p>}
      {error && <p className="gap-failed" role="alert">{error}{page.loose > 0 && page.ai && !grouping && <> <Button size="sm" variant="quiet" onClick={() => group(page.loose)}>Try again</Button></>}</p>}

      {!first && all.length > 1 && page.ai && <SayAll topics={all} save={save} failed={failed('all')} saving={busy('all')} />}

      {shown.some(t => t.kind === 'confirm') && <><h3 className="gq-h">Is this right?</h3><div className="gap-list">{shown.filter(t => t.kind === 'confirm').map(card)}</div></>}
      {shown.some(t => t.kind === 'team') && <><h3 className="gq-h">Only you know</h3><div className="gap-list">{shown.filter(t => t.kind === 'team').map(card)}</div></>}
      {first && all.length > shown.length && <p className="gap-more"><Button size="sm" variant="secondary" href="/admin/whatsapp/ai#questions">{`Show all ${all.length}`}</Button></p>}

      {!first && aside.length > 0 && (
        <details className="gap-lately">
          <summary>Set aside: nothing to teach ({aside.length})</summary>
          <p className="v4-hint">About one person’s booking, or not a question. If someone still waits for a reply, answer in their chat.</p>
          <div className="gap-card">
            {aside.map(t => (
              <div key={t.id} className="gap-row gap-row--long">
                <div className="gap-what"><b className="gap-words" translate="no">{t.asked[0].question}</b><Who t={t} />{t.reason && <p className="gap-said" translate="no">{t.reason}</p>}</div>
                <div className="gap-acts gap-acts--row">
                  <Button size="sm" variant="quiet" href="/admin/inbox">Open the inbox →</Button>
                  <Button size="sm" variant="quiet" disabled={busy(t.id)} onClick={() => act(t.id, { do: 'need', id: t.id })}>Needs an answer</Button>
                  <Button size="sm" variant="quiet" disabled={busy(t.id)} onClick={() => act(t.id, { do: 'dismiss', ids: [t.id] }, 'Taken off the list.')}>Not needed</Button>
                </div>
                {failed(t.id) && <p className="gap-failed" role="alert">{failed(t.id)}</p>}
              </div>
            ))}
          </div>
          {aside.length > 1 && <p className="gap-more"><Button size="sm" variant="secondary" disabled={busy('aside')} onClick={() => act('aside', { do: 'dismiss', ids: aside.map(t => t.id) }, 'Taken off the list.')}>{`Take all ${aside.length} off the list`}</Button></p>}
          {failed('aside') && <p className="gap-failed" role="alert">{failed('aside')}</p>}
        </details>
      )}

      {last && <div className="gap-last" role="status">
        <span>{last.said}</span>
        {last.undo && <Button size="sm" variant="secondary" disabled={busy('undo')} onClick={async () => { if (await act('undo', { do: 'undo', ids: last.undo })) onTaught?.() }}>Undo</Button>}
        <button type="button" aria-label="Close" onClick={() => setLast(null)}><Icon name="x" size={16} /></button>
      </div>}
      {failed('undo') && <p className="gap-failed" role="alert">{failed('undo')}</p>}
    </section>
  )
}

function Who({ t }: { t: Topic }) {
  const names = t.askers.map(a => a.name || `+${a.phone}`)
  return <small className="gq-who"><span translate="no">{names.slice(0, 3).join(', ')}</span>{names.length > 3 && <span> and {names.length - 3} more</span>} · {fmtDate(t.asked[0].at, 'day')}</small>
}

function Mic({ listening, disabled, onClick, label }: { listening: boolean; disabled?: boolean; onClick: () => void; label: string }) {
  return <Button size="sm" variant={listening ? 'primary' : 'secondary'} icon="mic" disabled={disabled} aria-pressed={listening} aria-label={listening ? 'Stop listening' : label} onClick={onClick}>{listening ? 'Stop' : 'Say it'}</Button>
}

/** One question: check or give its answer, by voice or typing */
function TopicCard({ t, busy, failed, save, act }: { t: Topic; busy: boolean; failed: string; save: Save; act: (key: string, body: object, said?: string) => Promise<boolean> }) {
  const confirm = t.kind === 'confirm'
  const [text, setText] = useState(t.suggestion ?? '')
  const [editing, setEditing] = useState(!confirm)
  const [send, setSend] = useState<string[]>([])
  // One reference per person: pressing Save again never sends twice
  const [refs] = useState(() => new Map(t.askers.map(a => [a.phone, crypto.randomUUID() as string])))
  const { listening, problem, toggle, stop } = useSpeech(v => setText(v.slice(0, ANSWER_MAX)))
  const reachable = t.askers.filter(a => a.reachable)
  const done = () => { stop(); void save([{ id: t.id, answer: text, send: send.map(phone => ({ phone, ref: refs.get(phone) ?? crypto.randomUUID() })) }], t.id) }

  return (
    <article className="gap-card gq-card">
      <b className="gap-words" translate="no">{t.question}</b>
      <Who t={t} />
      {editing
        ? <div className="gap-answer"><textarea rows={text.length > 120 || listening ? 4 : 2} maxLength={ANSWER_MAX} value={text} disabled={busy} onChange={e => setText(e.target.value)} placeholder={listening ? 'Listening…' : 'Your answer'} aria-label={`Answer to: ${t.question}`} /></div>
        : <p className="gq-found"><span translate="no">{t.suggestion}</span></p>}
      {confirm && <small className="gq-who">From <span translate="no">{t.source}</span></small>}
      {problem && <p className="gap-failed" role="alert">{problem}</p>}
      {text.trim() && reachable.length > 0 && (
        <div className="gq-send">{reachable.map(a => (
          <label key={a.phone}><input type="checkbox" checked={send.includes(a.phone)} disabled={busy} onChange={e => setSend(s => (e.target.checked ? [...s, a.phone] : s.filter(p => p !== a.phone)))} /><span>Also send it to <span translate="no">{a.name || `+${a.phone}`}</span> on WhatsApp</span></label>
        ))}</div>
      )}
      <div className="gap-acts gap-acts--row">
        {editing && <Mic listening={listening} disabled={busy} onClick={() => toggle(text)} label={`Say the answer to: ${t.question}`} />}
        <Button size="sm" disabled={busy || !text.trim()} onClick={done}>{busy ? 'Saving…' : editing ? 'Save' : 'Yes, that’s right'}</Button>
        {!editing && <Button size="sm" variant="secondary" disabled={busy} onClick={() => setEditing(true)}>Change it</Button>}
        <span><Button size="sm" variant="quiet" disabled={busy} onClick={() => act(t.id, { do: 'dismiss', ids: [t.id] }, 'Taken off the list.')}>Not needed</Button></span>
      </div>
      {t.asked.length > 1 && (
        <details className="gq-asked">
          <summary>{plural(t.asked.length, 'question')} it answers</summary>
          <ul>{t.asked.map(q => <li key={q.id}><span translate="no">{q.question}</span> <Button size="sm" variant="quiet" disabled={busy} onClick={() => act(t.id, { do: 'split', id: q.id })}>Not the same</Button></li>)}</ul>
        </details>
      )}
      {failed && <p className="gap-failed" role="alert">{failed}</p>}
    </article>
  )
}

/** Several answers in one go: they talk, the AI matches it to the questions, they check it and save */
function SayAll({ topics, save, saving, failed }: { topics: Topic[]; save: Save; saving: boolean; failed: string }) {
  const [text, setText] = useState('')
  const [reading, setReading] = useState(false)
  const [error, setError] = useState('')
  const [found, setFound] = useState<(SpokenAnswer & { on: boolean })[] | null>(null)
  const { listening, problem, toggle, stop } = useSpeech(setText)
  const name = (id: string) => topics.find(t => t.id === id)?.question ?? ''
  const edit = (id: string, c: Partial<SpokenAnswer & { on: boolean }>) => setFound(f => f && f.map(a => (a.id === id ? { ...a, ...c } : a)))
  const chosen = (found ?? []).filter(a => a.on && a.answer.trim() && name(a.id))

  async function match() {
    stop(); setReading(true); setError(''); setFound(null)
    const r = await call<{ answers: SpokenAnswer[] }>({ do: 'spoken', text })
    setReading(false)
    if (r.error !== null) { setError(r.error); return }
    setFound(r.body.answers.map(a => ({ ...a, on: !a.check })))
  }
  return (
    <div className="gap-card gq-card gq-all">
      <b>Answer several at once</b>
      <small className="gq-who">Look through the questions below, then say what you know in any order. You check it before it’s saved.</small>
      <div className="gap-answer"><textarea rows={text || listening ? 5 : 2} value={text} disabled={reading || saving} onChange={e => setText(e.target.value)} placeholder={listening ? 'Listening…' : 'What you know, in your own words'} aria-label="Several answers in one go" /></div>
      <div className="gap-acts gap-acts--row">
        <Mic listening={listening} disabled={reading || saving} onClick={() => { setFound(null); toggle(text) }} label="Say several answers" />
        <Button size="sm" disabled={reading || saving || !text.trim()} onClick={match}>{reading ? 'Reading it…' : 'Find the questions it answers'}</Button>
      </div>
      {(problem || error) && <p className="gap-failed" role="alert">{error || problem}</p>}
      {found && (found.length === 0 ? <p className="v4-hint">None of the questions is answered by that.</p> : (
        <div className="gq-found-list">
          {found.filter(a => name(a.id)).map(a => (
            <div key={a.id}>
              <label><input type="checkbox" checked={a.on} disabled={saving} onChange={e => edit(a.id, { on: e.target.checked })} /><b translate="no">{name(a.id)}</b></label>
              <div className="gap-answer"><textarea rows={2} maxLength={ANSWER_MAX} value={a.answer} disabled={saving} onChange={e => edit(a.id, { answer: e.target.value })} aria-label={`Answer to: ${name(a.id)}`} /></div>
              {a.check && <Result tone="attention">Check the amount</Result>}
            </div>
          ))}
          <div className="gap-acts gap-acts--row"><Button size="sm" disabled={saving || !chosen.length} onClick={async () => { if (await save(chosen.map(a => ({ id: a.id, answer: a.answer })), 'all')) { setFound(null); setText('') } }}>{saving ? 'Saving…' : `Save ${plural(chosen.length, 'answer')}`}</Button></div>
          {failed && <p className="gap-failed" role="alert">{failed}</p>}
        </div>
      ))}
    </div>
  )
}
