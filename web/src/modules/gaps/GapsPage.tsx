'use client'
import { useState, type ReactNode } from 'react'
import { useRouter } from 'next/navigation'
import { Button, EmptyState, PageHeader, Result, SectionHead } from '@/core/components/v4'
import { useServerState } from '@/core/lib/use-server-state'
import { fmtDate, plural } from '@/core/lib/format'
import AnswerField, { gapCall } from './AnswerField'
import { grouped, KIND_LABEL, OPEN, type Gap, type GapPerson, type GapSettings } from './store'
import './gaps.css'

/**
 * Data gaps (Roux, 23 Dec 2026): everything missing, by person or event, to fill in here or to ask the team on WhatsApp
 * one question at a time. Answers land in the field itself; each can be undone. Writes go through /api/data-gaps.
 */
export default function GapsPage(props: { gaps: Gap[]; settings: GapSettings | null; people: GapPerson[]; admin: boolean; initialError: string; /** What was said on WhatsApp, above the gaps */ children?: ReactNode }) {
  const router = useRouter()
  const [gaps, setGaps] = useServerState(props.gaps)
  const [settings, setSettings] = useServerState(props.settings)
  const [error, setError] = useServerState(props.initialError)
  const [busy, setBusy] = useState('')
  const { people, admin } = props
  const nameOf = (id: string | null) => people.find(p => p.user_id === id)?.name ?? 'the team'
  const groups = grouped(gaps)
  const missing = gaps.filter(g => OPEN.includes(g.status)).length
  const asked = gaps.filter(g => g.status === 'asked').length
  const done = gaps.filter(g => !OPEN.includes(g.status))

  async function act(body: Record<string, unknown>) {
    setBusy(String(body.id ?? body.action)); setError('')
    const r = await gapCall(body)
    setBusy('')
    if (r.error) { setError(r.error); return false }
    router.refresh()
    return true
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
      {error && <p className="gap-error" role="alert">{error}</p>}

      {props.children}
      {!groups.length && !error && <EmptyState icon="check" title="Nothing is missing" text="New gaps show here by themselves, for example when someone arrives without an email address." />}
      {groups.map(g => (
        <section key={g.key}>
          <SectionHead title={g.title} />
          <div className="gap-list">
            {g.subjects.map(s => (
              <article key={s.key} className="gap-card">
                <h3>{s.about}</h3>
                {s.gaps.map(x => (
                  <div key={x.id} className="gap-row">
                    <div className="gap-what">
                      <b>{x.kind === 'other' ? x.question : KIND_LABEL[x.kind]}</b>
                      {x.status === 'asked' && <Result tone="neutral">Asked {nameOf(x.asked_to)}</Result>}
                      {x.status === 'check' && <Result tone="attention">Answer to read</Result>}
                      {x.status === 'open' && <Result tone="bad" icon={null}>Missing</Result>}
                      {x.status === 'check' && <p className="gap-said">“{x.answer}”{x.via === 'whatsapp' ? `, ${nameOf(x.answered_by)} on WhatsApp` : ''}</p>}
                    </div>
                    <AnswerField id={x.id} kind={x.kind} label={`${KIND_LABEL[x.kind]}, ${s.about}`} onSaved={() => setGaps(all => all.filter(y => y.id !== x.id))} />
                    <div className="gap-acts">
                      {x.stay_id && <a href={`/admin/stays/${x.stay_id}`}>Open the stay</a>}
                      {x.status !== 'asked' && people.length > 0 && <Button size="sm" variant="quiet" disabled={!!busy} onClick={() => act({ action: 'ask', id: x.id })}>Ask on WhatsApp</Button>}
                      <Button size="sm" variant="quiet" disabled={!!busy} onClick={() => act({ action: 'skip', id: x.id })}>Not needed</Button>
                    </div>
                  </div>
                ))}
              </article>
            ))}
          </div>
        </section>
      ))}

      {settings && (
        <section>
          <SectionHead title="Questions on WhatsApp" />
          <div className="v4-card gap-settings">
            <label className="gap-switch">
              <input type="checkbox" checked={settings.whatsapp_on} disabled={!admin || !!busy} onChange={e => change({ whatsapp_on: e.target.checked })} />
              <span><b>Send questions automatically</b><small>One question at a time per person. The next one goes once they’ve answered.</small></span>
            </label>
            <label className="gap-switch">
              <input type="checkbox" checked={settings.ask_self} disabled={!admin || !!busy} onChange={e => change({ ask_self: e.target.checked })} />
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

      {done.length > 0 && (
        <section>
          <SectionHead title="Filled in lately" />
          <div className="v4-list">
            {done.map(x => (
              <div key={x.id} className="v4-row">
                <span className="v4-row__main">
                  <b>{x.about} · {KIND_LABEL[x.kind]}</b>
                  <small>{x.status === 'skipped' ? 'Not needed' : x.answer}{x.answered_at ? ` · ${fmtDate(x.answered_at, 'day')}` : ''}{x.via === 'whatsapp' ? ` · ${nameOf(x.answered_by)} on WhatsApp` : ''}</small>
                </span>
                <span className="v4-row__trail"><Button size="sm" variant="quiet" disabled={!!busy} onClick={() => act({ action: x.status === 'skipped' ? 'reopen' : 'undo', id: x.id })}>{x.status === 'skipped' ? 'Put back' : 'Undo'}</Button></span>
              </div>
            ))}
          </div>
        </section>
      )}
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
