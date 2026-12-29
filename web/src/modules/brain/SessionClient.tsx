'use client'

import { useState } from 'react'
import Link from 'next/link'
import type { SupabaseClient } from '@supabase/supabase-js'
import { Button, Chip, ChipRow, EmptyState, Icon, PageHeader, Tag } from '@/core/components/v4'
import { createClient } from '@/core/lib/supabase/client'
import { useEach, type Busy, type Failed, type RunEach as Run } from '@/core/lib/use-each'
import { fmtDate, plural } from '@/core/lib/format'
import type { PathStep } from './lib'
import {
  choiceWords, GROUP_LABEL, TROUBLE_LABEL,
  type BoardTask, type Choice, type Chosen, type FinalSay, type Group, type Opportunity, type Session, type Trouble, type View,
} from './session'
import './brain.css'

const db = () => createClient() as unknown as SupabaseClient
type Named = { id: string; name: string }
type Front = { step: PathStep; tasks: (BoardTask & { trouble: Trouble | null })[] }
const GROUPS: Group[] = ['proposals', 'ideas', 'projects', 'tasks']

/** One screen for the whole room; anyone can also open it on their own phone, and every screen follows the others */
export default function SessionClient({ me, people, last, front, list, views, chosen }: {
  me: string; people: Named[]; last: Session | null; front: Front[]; list: Opportunity[]; views: View[]; chosen: Chosen[]
}) {
  const { run, busy, error, any } = useEach()
  const [part, setPart] = useState<'where' | 'list' | 'end'>('where')
  const open = last && !last.ended_at ? last : null

  const here = new Set(open?.present)
  // Whoever is in the room comes first in every list of names
  const names = [...people].sort((a, b) => Number(here.has(b.id)) - Number(here.has(a.id)))
  const name = (id: string | null) => people.find(p => p.id === id)?.name

  return (
    <div className="v4-page brn brs">
      <PageHeader back={{ href: '/order', label: 'Order of events' }} title="Decide together"
        subtitle="Start with the step we’re in, then give everything else a place: now, next, later or dropped." />
      {['start', 'room', 'end'].map(k => error(k) && <p key={k} className="brn-error" role="alert">{error(k)}</p>)}
      {!open && <Start me={me} people={people} last={last} count={list.length} busy={busy} run={run} />}
      {!open && last && chosen.length > 0 && (
        <section><div className="brn-head"><h2>The last one, {fmtDate(last.started_at)}</h2></div><Decided chosen={chosen} name={name} /></section>
      )}
      {open && (
        <>
          <Room session={open} people={people} busy={busy} run={run} />
          <ChipRow>
            <Chip on={part === 'where'} onClick={() => setPart('where')}>1. Where we are</Chip>
            <Chip on={part === 'list'} onClick={() => setPart('list')} count={list.length}>2. Opportunities</Chip>
            <Chip on={part === 'end'} onClick={() => setPart('end')} count={chosen.length}>3. What we decided</Chip>
          </ChipRow>
          {part === 'where' && <Where session={open} front={front} names={names} busy={busy} error={error} run={run} onNext={() => setPart('list')} left={list.length} />}
          {part === 'list' && <Opportunities session={open} me={me} front={front} list={list} views={views} names={names} name={name} busy={busy} error={error} run={run} onEnd={() => setPart('end')} />}
          {part === 'end' && (
            <section>
              {chosen.length ? <Decided chosen={chosen} name={name} busy={busy} error={error} onUndo={c => void run(c.id, () => db().rpc('brain_unchoose', { p_choice: c.id }))} />
                : <EmptyState title="Nothing decided yet" text="What you decide shows here, and the order and the board change right away." />}
              <div className="brn-actions brs-end">
                <Button disabled={any} onClick={() => void run('end', () => db().rpc('brain_session_end', { p_session: open.id }))}>End the session</Button>
                <Button variant="quiet" onClick={() => setPart('list')}>Keep going</Button>
                <span className="v4-hint">It’s kept with who was here and what changed. What’s left waits for the next one.</span>
              </div>
            </section>
          )}
        </>
      )}
    </div>
  )
}

function People({ label, ids, people, disabled, onChange }: { label: string; ids: string[]; people: Named[]; disabled?: boolean; onChange: (ids: string[]) => void }) {
  return (
    <div className="brs-people" role="group" aria-label={label}>
      {ids.map(id => people.find(p => p.id === id)).filter(p => !!p).map(p => (
        <button key={p.id} type="button" className="brs-person" disabled={disabled} aria-label={`Take ${p.name} off`} onClick={() => onChange(ids.filter(x => x !== p.id))}>{p.name} <Icon name="x" size={16} /></button>
      ))}
      <select className="v4-input" aria-label={`${label}: add someone`} disabled={disabled} value="" onChange={e => e.target.value && onChange([...ids, e.target.value])}>
        <option value="">+ Add someone</option>
        {people.filter(p => !ids.includes(p.id)).map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
      </select>
    </div>
  )
}

function WhoCalls({ say, person, people, disabled, onChange }: { say: FinalSay; person: string | null; people: Named[]; disabled?: boolean; onChange: (say: FinalSay, person: string | null) => void }) {
  return (
    <div className="brs-calls">
      <label>When we don’t agree
        <select className="v4-input" disabled={disabled} value={say} onChange={e => onChange(e.target.value as FinalSay, person)}>
          <option value="lead">The current step’s lead decides</option>
          <option value="person">One person decides</option>
          <option value="together">It waits until we do</option>
        </select>
      </label>
      {say === 'person' && (
        <label>Who
          <select className="v4-input" disabled={disabled} value={person ?? ''} onChange={e => onChange(say, e.target.value || null)}>
            <option value="">Choose someone</option>
            {people.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
        </label>
      )}
    </div>
  )
}

function Start({ me, people, last, count, busy, run }: { me: string; people: Named[]; last: Session | null; count: number; busy: Busy; run: Run }) {
  const [present, setPresent] = useState<string[]>([me])
  const [say, setSay] = useState<FinalSay>(last?.final_say ?? 'lead')
  const [person, setPerson] = useState<string | null>(last?.final_person ?? null)
  return (
    <section className="v4-card brs-start">
      <h2>Who’s here?</h2>
      <People label="Who’s here" ids={present} people={people} onChange={setPresent} />
      <WhoCalls say={say} person={person} people={people} onChange={(s, p) => { setSay(s); setPerson(p) }} />
      <div className="brn-actions">
        <Button disabled={busy('start') || !present.length || (say === 'person' && !person)}
          onClick={() => void run('start', () => db().rpc('brain_session_start', { p_present: present, p_final_say: say, p_final_person: say === 'person' ? person : null }))}>{busy('start') ? 'Starting…' : 'Start the session'}</Button>
        <span className="v4-hint">{count ? `${plural(count, 'opportunity', 'opportunities')} without a place yet. You don’t have to finish them all.` : 'Everything has a place already.'}</span>
      </div>
    </section>
  )
}

function Room({ session: s, people, busy, run }: { session: Session; people: Named[]; busy: Busy; run: Run }) {
  const save = (row: Partial<Pick<Session, 'present' | 'final_say' | 'final_person'>>) => void run('room', () => db().from('brain_sessions').update(row).eq('id', s.id))
  return (
    <details className="brs-room">
      <summary>{plural(s.present.length, 'person', 'people')} here. When we don’t agree, {s.final_say === 'lead' ? 'the current step’s lead decides' : s.final_say === 'person' ? `${people.find(p => p.id === s.final_person)?.name ?? 'one person'} decides` : 'it waits'}.</summary>
      <People label="Who’s here" ids={s.present} people={people} disabled={busy('room')} onChange={present => save({ present })} />
      <WhoCalls say={s.final_say} person={s.final_person} people={people} disabled={busy('room')} onChange={(final_say, final_person) => save({ final_say, final_person: final_say === 'person' ? final_person : null })} />
    </details>
  )
}

/** The step we're in and the one after: what's left, what's stuck, and who has it */
function Where({ session, front, names, busy, error, run, onNext, left }: { session: Session; front: Front[]; names: Named[]; busy: Busy; error: Failed; run: Run; onNext: () => void; left: number }) {
  const lead = (id: string, owner: string) => void run(id, () => db().rpc('brain_choose', { p_session: session.id, p_kind: 'step', p_ref: id, p_choice: 'lead', p_owner: owner || null }))
  const take = (t: BoardTask, step: PathStep, owner: string) => void run(t.id, () => db().rpc('brain_choose', { p_session: session.id, p_kind: t.kind, p_ref: t.id, p_choice: step.state === 'now' ? 'now' : 'next', p_step: step.id, p_owner: owner }))
  return (
    <section>
      {!front.length && <EmptyState title="Every step is going" text="Choose what comes next from the opportunities." />}
      <div className="brs-front">
        {front.map(({ step: s, tasks }) => {
          const todo = s.checks.filter(c => !c.met && (c.kind === 'do' || !s.checks.some(x => x.kind === 'do')))
          const stuck = tasks.filter(t => t.trouble)
          return (
            <article className={`v4-card brs-step brs-step--${s.state}`} key={s.id}>
              <Tag>{s.state === 'now' ? 'Now' : 'Next'}</Tag>
              <h2>{s.title}</h2>
              <label className="brs-field">Lead
                <select className="v4-input" value={s.lead_id ?? ''} disabled={busy(s.id)} onChange={e => lead(s.id, e.target.value)}><option value="">Nobody yet</option>{names.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}</select>
              </label>
              {error(s.id) && <p className="brn-error" role="alert">{error(s.id)}</p>}
              <div className="brn-part">
                <b>What’s left</b>
                {todo.length ? <ul className="brn-checks">{todo.map(c => (
                  <li key={c.id}>{c.measure
                    ? <><span className="brn-box" aria-hidden /><span>{c.label}<small>Ticks itself</small></span></>
                    : <label><input type="checkbox" checked={false} disabled={busy(c.id)} onChange={() => void run(c.id, () => db().from('brain_checks').update({ done_at: new Date().toISOString() }).eq('id', c.id))} /><span>{c.label}</span></label>}{error(c.id) && <p className="brn-error" role="alert">{error(c.id)}</p>}</li>
                ))}</ul> : <p className="v4-hint">{s.checks.length ? 'Everything to do is done.' : 'Nobody has said what has to be true yet. Edit the step on the Living brain page.'}</p>}
              </div>
              <div className="brn-part">
                <b>Needs someone or something ({stuck.length} of {plural(tasks.length, 'open task')})</b>
                {stuck.length ? <ul className="brs-stuck">{stuck.slice(0, 8).map(t => (
                  <li key={t.id}>
                    <span><Link href={t.kind === 'card' ? `/operations/${t.id}` : `/operations?task=${t.id}`} prefetch={false}>{t.title}</Link>
                      <small>{TROUBLE_LABEL[t.trouble!]}{t.trouble === 'late' && t.due ? `, due ${fmtDate(t.due)}` : ''}{t.owner ? `, ${t.owner}` : ''}</small>{error(t.id) && <small className="brn-error" role="alert">{error(t.id)}</small>}</span>
                    {!t.owner && <select className="v4-input" aria-label={`Who takes “${t.title}”`} value="" disabled={busy(t.id)} onChange={e => e.target.value && take(t, s, e.target.value)}><option value="">Who takes it?</option>{names.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}</select>}
                  </li>
                ))}</ul> : <p className="v4-hint">{tasks.length ? 'Nothing is stuck and everything has someone.' : 'No open tasks.'}</p>}
                {stuck.length > 8 && s.initiative_id && <Link className="brn-link" href={`/operations/projects/${s.initiative_id}`}>{stuck.length - 8} more in Operations</Link>}
              </div>
            </article>
          )
        })}
      </div>
      <div className="brn-actions brs-end"><Button icon="right" onClick={onNext}>{left ? `Go through ${plural(left, 'opportunity', 'opportunities')}` : 'Opportunities'}</Button></div>
    </section>
  )
}

function Opportunities({ session, me, front, list, views, names, name, busy, error, run, onEnd }: {
  session: Session; me: string; front: Front[]; list: Opportunity[]; views: View[]; names: Named[]; name: (id: string | null) => string | undefined; busy: Busy; error: Failed; run: Run; onEnd: () => void
}) {
  const [at, setAt] = useState<{ id: string; n: number } | null>(null)
  // When one is decided, here or on someone's phone, the one that takes its place in the list comes up
  const found = at ? list.findIndex(o => o.id === at.id) : -1
  const n = found >= 0 ? found : Math.min(at?.n ?? 0, list.length - 1)
  const o = list[n]
  const go = (to: number) => { const x = list[to]; if (x) setAt({ id: x.id, n: to }) }
  if (!o) return <EmptyState icon="check" title="Everything has a place" text="Look at what you decided, then end the session." action={{ href: '/order', label: 'See the order' }} />
  return (
    <section className="brs-cols">
      <div>
        <Card key={o.id} o={o} session={session} me={me} front={front} views={views.filter(v => v.ref_id === o.id)} names={names} name={name} busy={busy} error={error} run={run} onDone={() => setAt({ id: '', n })} />
        <div className="brs-steer">
          <Button variant="secondary" size="sm" disabled={n === 0} onClick={() => go(n - 1)}>Back</Button>
          <span>{n + 1} of {list.length}</span>
          {n < list.length - 1 ? <Button variant="secondary" size="sm" onClick={() => go(n + 1)}>Skip for now</Button> : <Button variant="secondary" size="sm" onClick={onEnd}>What we decided</Button>}
        </div>
      </div>
      <nav className="brs-list" aria-label="All opportunities">
        {GROUPS.map(g => {
          const mine = list.filter(x => x.group === g)
          return mine.length > 0 && (
            <details key={`${g}-${o.group === g}`} open={o.group === g}>
              <summary>{GROUP_LABEL[g]} <small>{mine.length}</small></summary>
              {mine.map(x => {
                const said = views.filter(v => v.ref_id === x.id).length
                return <button key={x.id} type="button" aria-current={x.id === o.id || undefined} onClick={() => go(list.indexOf(x))}><span>{x.title}</span>{said > 0 && <small>{plural(said, 'view')}</small>}</button>
              })}
            </details>
          )
        })}
      </nav>
    </section>
  )
}

function Card({ o, session, me, front, views, names, name, busy, error, run, onDone }: {
  o: Opportunity; session: Session; me: string; front: Front[]; views: View[]; names: Named[]; name: (id: string | null) => string | undefined; busy: Busy; error: Failed; run: Run; onDone: () => void
}) {
  const [owner, setOwner] = useState(o.ownerId ?? '')
  const [own, setOwn] = useState(false)
  const [split, setSplit] = useState(false)
  const [who, setWho] = useState(me)
  const [text, setText] = useState('')
  const now = front.find(f => f.step.state === 'now')?.step, next = front.find(f => f.step.state === 'next')?.step
  const step = o.size === 'step' || (o.size === 'either' && own)
  // A step of its own stands next to the current one; a task goes into the step
  const into = (c: Choice) => (step ? now ?? next : c === 'now' ? now : c === 'next' ? next : undefined)
  const caller = session.final_say === 'person' ? session.final_person : session.final_say === 'lead' ? now?.lead_id ?? null : null
  const words: Record<Choice, string> = o.size === 'yesno'
    ? { now: o.tag === 'New crew' ? 'Add it to the schedule' : 'We’re doing this', next: '', later: 'Ask again in four weeks', drop: 'We won’t do this' }
    : step
      ? { now: now ? `Before “${now.title}”: it becomes what we do now` : 'It becomes what we do now', next: now ? `Right after “${now.title}”` : 'The first step to come', later: 'At the end of the order', drop: o.kind === 'project' ? 'The project is paused' : 'Off this list' }
      : { now: now ? `Into “${now.title}”` : 'There’s no current step', next: next ? `Into “${next.title}”` : 'There’s no next step', later: o.kind === 'note' ? 'Comes back in four weeks' : 'Waits in Later on the board', drop: o.kind === 'card' || o.kind === 'task' ? 'Moves to Later, and isn’t brought up again' : 'Off this list' }
  const label: Record<Choice, string> = { now: o.size === 'yesno' ? 'Yes' : 'Now', next: 'Next', later: 'Later', drop: 'Drop' }
  const cant = (c: Choice) => !step && o.size !== 'yesno' && (c === 'now' ? !now : c === 'next' ? !next : false)
  async function choose(c: Choice) {
    const ok = await run(o.id, () => db().rpc('brain_choose', {
      p_session: session.id, p_kind: o.kind, p_ref: o.id, p_choice: c, p_step: into(c)?.id ?? null, p_own_step: step,
      p_owner: owner && owner !== o.ownerId ? owner : null, p_called_by: split ? caller : null,
    }))
    if (ok) onDone()
  }
  async function say() {
    if (await run(`say-${o.id}`, () => db().from('brain_views').insert({ kind: o.kind, ref_id: o.id, person_id: who || null, body: text.trim() }))) setText('')
  }
  const long = o.title.length > 140
  return (
    <article className="v4-card brs-card">
      <Tag>{o.tag}</Tag>
      <h2 className={long ? 'is-long' : undefined}>{o.title}</h2>
      {o.detail && <p>{o.detail.length > 500 ? `${o.detail.slice(0, 500)}…` : o.detail}</p>}

      <div className="brn-part">
        <b>How we see it</b>
        {views.length > 0 && <ul className="brs-views">{views.map(v => (
          <li key={v.id}><span><b>{name(v.person_id) ?? 'Someone'}</b> {v.body}{error(v.id) && <small className="brn-error" role="alert">{error(v.id)}</small>}</span>
            {(v.created_by === me || v.person_id === me) && <Button size="sm" variant="quiet" disabled={busy(v.id)} aria-label={`Remove what ${name(v.person_id) ?? 'someone'} said`} onClick={() => void run(v.id, () => db().from('brain_views').delete().eq('id', v.id))}>Remove</Button>}</li>
        ))}</ul>}
        <form className="brs-say" onSubmit={e => { e.preventDefault(); if (text.trim()) void say() }}>
          <select className="v4-input" aria-label="Who says this" value={who} onChange={e => setWho(e.target.value)}>{names.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}</select>
          <input className="v4-input" aria-label="Their view" placeholder="Their view, in a few words" maxLength={600} value={text} onChange={e => setText(e.target.value)} />
          <Button size="sm" variant="secondary" type="submit" disabled={busy(`say-${o.id}`) || !text.trim()}>Add</Button>
        </form>
        {error(`say-${o.id}`) && <p className="brn-error" role="alert">{error(`say-${o.id}`)}</p>}
      </div>

      <div className="brs-how">
        {o.size !== 'yesno' && (
          <label className="brs-field">{step ? 'Who leads it' : 'Who takes it'}
            <select className="v4-input" value={owner} onChange={e => setOwner(e.target.value)}><option value="">Nobody yet</option>{names.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}</select>
          </label>
        )}
        {o.size === 'either' && <label className="brs-check"><input type="checkbox" checked={own} onChange={e => setOwn(e.target.checked)} /> It’s big enough to be its own step</label>}
        {session.final_say !== 'together'
          ? <label className="brs-check"><input type="checkbox" checked={split} disabled={!caller} onChange={e => setSplit(e.target.checked)} /> {caller ? `We don’t all agree: ${name(caller) ?? 'the lead'} decides` : 'If you don’t agree, choose who leads the current step first'}</label>
          : <p className="v4-hint">If you don’t agree, skip it. It comes back next time.</p>}
      </div>
      <div className="brs-choices">
        {(['now', 'next', 'later', 'drop'] as const).filter(c => words[c]).map(c => (
          <button key={c} type="button" className="brs-choice" disabled={busy(o.id) || cant(c)} onClick={() => void choose(c)}><b>{label[c]}</b><small>{words[c]}</small></button>
        ))}
      </div>
      {error(o.id) && <p className="brn-error" role="alert">{error(o.id)}</p>}
    </article>
  )
}

/** What a session decided. Also the record of one that has ended */
export function Decided({ chosen, name, busy, error, onUndo }: { chosen: Chosen[]; name: (id: string | null) => string | undefined; busy?: Busy; error?: Failed; onUndo?: (c: Chosen) => void }) {
  return (
    <div className="v4-card brs-decided">
      {chosen.map(c => (
        <div className="brn-line" key={c.id}>
          <span>{c.title}<small>{[choiceWords(c), name(c.owner_id), c.called_by && `we didn’t agree, ${name(c.called_by) ?? 'the lead'} decided`].filter(Boolean).join(' · ')}</small></span>
          {error?.(c.id) && <small className="brn-error" role="alert">{error(c.id)}</small>}
          {onUndo && <Button size="sm" variant="quiet" disabled={busy?.(c.id)} aria-label={`Undo “${c.title}”`} onClick={() => onUndo(c)}>Undo</Button>}
        </div>
      ))}
    </div>
  )
}
