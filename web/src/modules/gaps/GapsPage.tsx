'use client'
import { useEffect, useState } from 'react'
import Link from 'next/link'
import { Button, Chip, ChipRow, EmptyState, Icon, PageHeader, Result, SectionHead } from '@/core/components/v4'
import { useEach } from '@/core/lib/use-each'
import { useServerState } from '@/core/lib/use-server-state'
import { plural } from '@/core/lib/format'
import AnswerField, { gapCall } from './AnswerField'
import GuestQuestions from '@/modules/whatsapp/ai/GuestQuestions'
import SavedLately from './SavedLately'
import ToSort from './ToSort'
import { grouped, HERE, KIND_LABEL, OPEN, openLink, type Capture, type Gap, type GapPerson, type GapSettings, type Person } from './store'
import './gaps.css'

/**
 * Data gaps (Roux, 23 Dec 2026): everything missing, by person or event, to fill in here or to ask the team on WhatsApp
 * one question at a time. Answers land in the field itself; each can be undone. Writes go through /api/data-gaps.
 * Everything is dealt with where it stands (28 Dec): what WhatsApp couldn't place, then the gaps, then what was saved.
 */
export default function GapsPage(props: { gaps: Gap[]; settings: GapSettings | null; people: GapPerson[]; admin: boolean; initialError: string
  /** Anyone who can be chosen as a lead or for a task */ everyone: Person[]; /** The full question of prices and payments, by gap */ questions: Record<string, string>; captures: Capture[]; today: string
  /** Whether guests' WhatsApp questions show here (admins, with WhatsApp on) */ guests?: boolean
  /** Opened from "Ask people who are here now" */ here?: boolean }) {
  const { run, busy, error: failed } = useEach()
  const [gaps, setGaps] = useServerState(props.gaps)
  const [settings, setSettings] = useServerState(props.settings)
  const [error, setError] = useServerState(props.initialError)
  const [captures, setCaptures] = useServerState(props.captures)
  const [only, setOnly] = useState<number | null>(props.here ? HERE : null)
  // What was just saved, with the way back
  const [last, setLast] = useState<{ said: string; undo?: Record<string, unknown> } | null>(null)
  // Long enough to press Undo, then out of the way
  useEffect(() => { if (!last) return; const t = setTimeout(() => setLast(null), 12000); return () => clearTimeout(t) }, [last])
  const { people, admin, everyone, questions } = props
  const nameOf = (id: string | null) => people.find(p => p.user_id === id)?.name ?? 'the team'
  const groups = grouped(gaps)
  const shown = groups.some(g => g.key === only) ? groups.filter(g => g.key === only) : groups
  const count = (g: (typeof groups)[number]) => g.subjects.reduce((n, s) => n + s.gaps.length, 0)
  const missing = gaps.filter(g => OPEN.includes(g.status)).length
  const asked = gaps.filter(g => g.status === 'asked').length
  const done = gaps.filter(g => !OPEN.includes(g.status))

  /** `said`: shown with an Undo when it worked. What goes wrong shows on its own row, or below (`below`) when it has none */
  async function act(body: Record<string, unknown>, said?: string, below = !body.id) {
    setLast(null); setError('')
    let wrong = ''
    const ok = await run(String(body.id ?? body.action), async () => { const r = await gapCall(body); wrong = r.error ?? ''; return { error: r.error ? { message: r.error } : null } })
    if (!ok) { if (below) setError(wrong); return false }
    if (said) setLast({ said, undo: body.action === 'skip' ? { action: 'reopen', id: body.id } : body.action === 'capture' ? { action: 'capture', id: body.id, what: 'back' } : undefined })
    return true
  }
  // Which button was pressed: the row is also busy while "Not needed" saves
  const [asking, setAsking] = useState<string | null>(null)
  async function ask(id: string) {
    setAsking(id)
    await act({ action: 'ask', id }, 'The question is on its way on WhatsApp.')
    setAsking(a => (a === id ? null : a))
  }
  async function change(s: Partial<GapSettings>) {
    const before = settings
    setSettings(x => x && { ...x, ...s })
    if (!await act({ action: 'settings', settings: s })) setSettings(before)
  }

  return (
    <div className="v4-page gaps">
      <PageHeader title="Data gaps"
        subtitle={missing ? <><b>{plural(missing, 'thing')}</b> the portal doesn’t know yet{asked ? <>, {asked} being asked on WhatsApp</> : null}. Fill one in and it’s saved where it belongs.</> : 'What the portal doesn’t know yet.'} />

      <ToSort captures={captures.filter(c => c.status !== 'saved')} gaps={gaps} everyone={everyone} today={props.today} busy={busy} failed={failed} act={act}
        onSorted={(id, label, made) => { setCaptures(all => all.filter(c => c.id !== id)); setLast({ said: `Saved: ${label}.`, undo: { action: 'capture', id: made, what: 'undo' } }) }} />
      {props.guests && <GuestQuestions first={3} />}
      {groups.length > 1 && <div className="gap-chips" id="gaps"><ChipRow>
        <Chip on={shown === groups} onClick={() => setOnly(null)} count={missing}>All gaps</Chip>
        {groups.map(g => <Chip key={g.key} on={shown !== groups && only === g.key} onClick={() => setOnly(g.key)} count={count(g)}>{g.title}</Chip>)}
      </ChipRow></div>}
      {!groups.length && !error && <EmptyState icon="check" title="Nothing is missing" text="New gaps show here by themselves, for example when someone arrives without an email address." />}
      {shown.map(g => (
        <section key={g.key}>
          <SectionHead title={g.title} />
          <div className="gap-list">
            {g.subjects.map(s => (
              <article key={s.key} className="gap-card">
                <h3>{s.about}</h3>
                {s.gaps.map(x => (
                  <div key={x.id} className={`gap-row${x.kind === 'other' || questions[x.id] ? ' gap-row--long' : ''}`}>
                    <div className="gap-what">
                      <b>{x.kind === 'other' ? x.question : questions[x.id] ?? KIND_LABEL[x.kind]}</b>
                      {x.status === 'asked' && <Result tone="neutral">Asked {nameOf(x.asked_to)}</Result>}
                      {x.status === 'check' && <Result tone="attention">Answer to read</Result>}
                      {x.status === 'open' && <Result tone="bad" icon={null}>Missing</Result>}
                      {x.status === 'check' && <p className="gap-said">“{x.answer}”{x.via === 'whatsapp' ? `, ${nameOf(x.answered_by)} on WhatsApp` : ''}</p>}
                    </div>
                    <AnswerField id={x.id} kind={x.kind} label={`${KIND_LABEL[x.kind]}, ${s.about}`} people={everyone} initial={x.status === 'check' ? x.answer ?? '' : ''}
                      onSaved={status => { setGaps(all => all.filter(y => y.id !== x.id)); setLast(status === 'skipped' ? { said: 'Taken off the list.', undo: { action: 'reopen', id: x.id } } : { said: `Saved for ${s.about}.`, undo: { action: 'undo', id: x.id } }) }} />
                    <div className="gap-acts">
                      {openLink(x) && <Link href={openLink(x)!.href} prefetch={false} className="v4-btn v4-btn--quiet v4-btn--sm"><span>{openLink(x)!.label}</span></Link>}
                      {x.status !== 'asked' && x.kind !== 'birthday' && people.length > 0 && <Button size="sm" variant="quiet" disabled={busy(x.id)} aria-busy={asking === x.id} icon={asking === x.id ? 'loader' : undefined} onClick={() => void ask(x.id)}>{asking === x.id ? 'Sending…' : 'Ask on WhatsApp'}</Button>}
                      <Button size="sm" variant="quiet" disabled={busy(x.id)} onClick={() => act({ action: 'skip', id: x.id }, 'Taken off the list.')}>Not needed</Button>
                    </div>
                    {failed(x.id) && <p className="gap-failed" role="alert">{failed(x.id)}</p>}
                  </div>
                ))}
              </article>
            ))}
          </div>
        </section>
      ))}

      <SavedLately captures={captures.filter(c => c.status === 'saved')} done={done} gaps={gaps} everyone={everyone} busy={busy} failed={failed} act={act} nameOf={nameOf}
        onSaved={(said, undo) => setLast({ said, undo })} />

      {settings && (
        <section>
          <SectionHead title="Questions on WhatsApp" />
          <div className="v4-card gap-settings">
            <label className="gap-switch">
              <input type="checkbox" checked={settings.whatsapp_on} disabled={!admin || busy('settings')} onChange={e => change({ whatsapp_on: e.target.checked })} />
              <span><b>Send questions automatically</b><small>One question at a time per person. The next one goes once they’ve answered.</small></span>
            </label>
            <label className="gap-switch">
              <input type="checkbox" checked={settings.ask_self} disabled={!admin || busy('settings')} onChange={e => change({ ask_self: e.target.checked })} />
              <span><b>Ask people about themselves first</b><small>Only those on the team’s WhatsApp list. When off, only the people chosen below are asked.</small></span>
            </label>
            <div className="gap-fields">
              <label>From<input type="time" defaultValue={settings.ask_from.slice(0, 5)} disabled={!admin} onBlur={e => e.target.value && e.target.value !== settings.ask_from.slice(0, 5) && change({ ask_from: e.target.value })} /></label>
              <label>Until<input type="time" defaultValue={settings.ask_until.slice(0, 5)} disabled={!admin} onBlur={e => e.target.value && e.target.value !== settings.ask_until.slice(0, 5) && change({ ask_until: e.target.value })} /></label>
              <label>Most a day, each<input type="number" min={1} max={20} defaultValue={settings.per_day} disabled={!admin} onBlur={e => Number(e.target.value) !== settings.per_day && change({ per_day: Number(e.target.value) })} /></label>
            </div>
            <Askers title="About people, ask" ids={settings.ask_people} people={people} admin={admin} onChange={ask_people => change({ ask_people })} />
            <Askers title="About steps, events and projects, ask" ids={settings.ask_plans} people={people} admin={admin} onChange={ask_plans => change({ ask_plans })} />
            <p className="v4-hint">Roux gets the next question right after each answer, with no daily limit, and can say anything on WhatsApp: tasks, ideas, feedback and corrections go where they belong. To try the booking assistant from that number, start with “guest test” and finish with “end test”. Others can be asked when they wrote to our number in the last 24 hours.</p>
            {people.length > 0 && <ul className="gap-people">{people.map(p => <li key={p.user_id}>{p.cannot ?? `${p.name} can be asked now.`}</li>)}</ul>}
          </div>
        </section>
      )}

      {(last || error) && <div className="gap-last" role={error ? 'alert' : 'status'}>
        <span>{error || last?.said}</span>
        {!error && last?.undo && <Button size="sm" variant="secondary" disabled={busy(String(last.undo.id))} onClick={() => act(last.undo!, undefined, true)}>Undo</Button>}
        <button type="button" aria-label="Close" onClick={() => { setLast(null); setError('') }}><Icon name="x" size={16} /></button>
      </div>}
    </div>
  )
}

/** Who is asked, in order: a first choice and a second */
function Askers({ title, ids, people, admin, onChange }: { title: string; ids: string[]; people: GapPerson[]; admin: boolean; onChange: (ids: string[]) => void }) {
  const set = (i: number, id: string) => { const next = [...ids.slice(0, 2)]; next[i] = id; onChange([...new Set(next.filter(Boolean))]) }
  return (
    <div className="gap-askers">
      <span>{title}</span>
      {[0, 1].map(i => (
        <select key={i} aria-label={`${title}, ${i ? 'then' : 'first'}`} value={ids[i] ?? ''} disabled={!admin || (i === 1 && !ids[0])} onChange={e => set(i, e.target.value)}>
          <option value="">{i ? 'Then nobody' : 'Nobody'}</option>
          {people.map(p => <option key={p.user_id} value={p.user_id}>{i ? `Then ${p.name}` : p.name}</option>)}
        </select>
      ))}
    </div>
  )
}
