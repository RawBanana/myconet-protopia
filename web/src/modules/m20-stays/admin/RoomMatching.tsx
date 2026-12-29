'use client'

/**
 * Room suggestions, above the calendar (Roux, 29 Dec 2026): who could sleep where so people change rooms less, with why.
 * One press makes all the moves of a suggestion or none, and Undo puts everyone back. What may happen without asking is
 * set here for each kind of change. The working out is in lib/match-rooms.ts.
 */
import { useRouter } from 'next/navigation'
import { useState } from 'react'
import { Button, Icon } from '@/core/components/v4'
import { createClient } from '@/core/lib/supabase/client'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Mode } from '../lib/match-rooms'
import type { MatchView, Suggestion } from '../lib/match-server'
import type { Leg } from '../lib/rooms'
import { dates, day } from '../lib/show'
import { Fold } from './Fold'
import '../matching.css'

const db = () => createClient() as unknown as SupabaseClient

/** Asks the portal to look again: for everyone, or for one stay */
async function look(body: { stay?: string; want?: string } = {}): Promise<{ view: MatchView | null } | { error: string }> {
  try {
    const res = await fetch('/api/stays/rooms', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
    const r = await res.json() as { view?: MatchView | null; error?: string }
    return res.ok ? { view: r.view ?? null } : { error: r.error ?? 'That didn’t work. Try again.' }
  } catch { return { error: 'No connection. Try again.' } }
}

const Plan = ({ legs, view, days }: { legs: Leg[]; view: MatchView; days?: boolean }) => (
  <span className="rm-plan">{legs.map((l, i) => <span key={l.from}>{i > 0 && <span className="rm-comma">, </span>}<b>{l.item ? view.rooms[l.item] ?? 'Room' : 'No room'}</b>{(days || legs.length > 1) && <> {short(l.from, l.to)}</>}</span>)}</span>
)
/** The card's first line has the year */
const short = (from: string, to: string) => dates(from, to).replace(/,? \d{4}/g, '')
const changesText = (n: number) => (n === 0 ? 'no room change' : n === 1 ? '1 room change' : `${n} room changes`)

function Card({ s, view, admin, onDone }: { s: Suggestion; view: MatchView; admin: boolean; onDone: (text: string, undo?: string) => void }) {
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const who = view.names[s.for_stay] ?? 'Someone', stay = view.stays[s.for_stay], others = s.moves.slice(1), { wait, dates: ask } = s.hints
  async function rpc(name: string, args: Record<string, unknown>, what: string, text: string, undo?: string) {
    setBusy(what); setError('')
    const { error: e } = await db().rpc(name, args)
    setBusy('')
    if (e) setError(e.message); else onDone(text, undo)
  }
  async function pick(want: string) {
    setBusy(want); setError('')
    const r = await look({ stay: s.for_stay, want })
    setBusy('')
    if ('error' in r) setError(r.error); else onDone('')
  }
  const kind = view.kinds.find(k => k.key === s.want)?.label
  return (
    <li className="rm-card">
      <div className="rm-top">
        <b translate="no">{who}</b> <span className="sty-quiet">{stay && dates(stay.from, stay.to)}</span>
        {s.moves.length > 0 && <span className="rm-gain">{s.moves[0].was.every(l => !l.item) ? 'Gets a room' : <>{changesText(s.changes_now)} → {changesText(s.changes)}</>}</span>}
      </div>
      {s.why && s.moves.length > 0 && <p className="rm-why">{s.why}{s.by_ai && <span className="rm-ai" title="The AI chose between several plans that all fit"><Icon name="spark" size={12} /> AI</span>}</p>}
      {s.problem === 'kind' && <p className="rm-why">What kind of room should they have?</p>}
      {s.problem === 'none' && <p className="rm-why">{kind ? <>No {kind} fits, not even with swaps.</> : 'No room of their kind fits, not even with swaps.'} Pick another kind, or other dates.</p>}
      {s.problem === 'best' && <p className="rm-why">This is the best that fits: {changesText(s.changes_now)}.</p>}
      {s.problem === 'dates' && <p className="rm-why">{changesText(s.changes_now)}, and no swap helps with the dates as they are.</p>}
      {s.moves.length > 0 && (
        <ul className="rm-moves">
          {s.moves.map(m => (
            <li key={m.stay}>
              <span translate="no">{view.names[m.stay]}</span>
              <span className="rm-was"><small>Now</small> <Plan legs={m.was} view={view} /></span>
              <span className="rm-now"><small>New</small> <Plan legs={m.now} view={view} days /></span>
              {admin && m.stay !== s.for_stay && <button type="button" className="rm-keep" disabled={!!busy} onClick={() => void rpc('room_suggestion_no', { p_id: s.id, p_keep: m.stay }, 'keep', `${view.names[m.stay]} keeps their room`)}>Keep their room</button>}
            </li>
          ))}
        </ul>
      )}
      {wait && <p className="rm-hint"><span translate="no">{view.names[wait.stay]}</span> hasn’t paid yet, and the room is held until {day(wait.until)}. If they don’t come, <span translate="no">{who}</span> could have {changesText(wait.changes)}.</p>}
      {ask && <p className="rm-hint">Worth asking <span translate="no">{view.names[ask.stay]}</span>: with {dates(ask.from, ask.to)}, <span translate="no">{who}</span> could have {changesText(ask.changes)}. Dates never change from here.</p>}
      {error && <p className="rp-bad" role="alert">{error}</p>}
      {admin && (
        <div className="rm-acts">
          {s.moves.length > 0 && <Button size="sm" disabled={!!busy} onClick={() => void rpc('room_suggestion_apply', { p_id: s.id }, 'go', others.length ? `Done: ${s.moves.length} people have their new rooms` : `Done: ${who} has the new room`, s.id)}>{busy === 'go' ? 'Saving…' : others.length ? `Make all ${s.moves.length} changes` : 'Make this change'}</Button>}
          {(s.problem === 'kind' || s.problem === 'none') && view.kinds.filter(k => k.key !== s.want).map(k => <button key={k.key} type="button" className="ct-chip" disabled={!!busy} onClick={() => void pick(k.key)}>{busy === k.key ? 'Looking…' : k.label}</button>)}
          <Button size="sm" variant="secondary" disabled={!!busy} onClick={() => void rpc('room_suggestion_no', { p_id: s.id }, 'no', '')}>{s.moves.length ? 'Not this' : 'Leave it'}</Button>
        </div>
      )}
    </li>
  )
}

const KINDS = [
  { key: 'give', label: 'Someone booked has no room', hint: 'A free bed of the kind they chose. Only for guests who haven’t arrived.' },
  { key: 'later', label: 'Rooms change before people arrive', hint: 'Also swaps between guests.' },
  { key: 'here', label: 'Someone here changes rooms', hint: 'Never a night they already slept.' },
] as const
const MODES: { value: Mode; label: string }[] = [{ value: 'auto', label: 'By itself' }, { value: 'ask', label: 'Ask first' }, { value: 'off', label: 'Off' }]

export function RoomMatching({ first, admin }: { first: MatchView; admin: boolean }) {
  const router = useRouter()
  const [busy, setBusy] = useState(false)
  const [said, setSaid] = useState<{ text: string; undo?: string; bad?: boolean } | null>(null)
  // After a change the other suggestions may no longer hold, so it looks again before the page reads everything
  const after = async (text: string, undo?: string) => { setSaid(text ? { text, undo } : null); router.refresh(); await look(); router.refresh() }
  async function again() {
    setBusy(true); setSaid(null)
    const r = await look()
    setBusy(false)
    setSaid('error' in r ? { text: r.error, bad: true } : { text: r.view?.open.length ? 'Up to date' : 'Up to date: nothing better to suggest' })
    router.refresh()
  }
  async function undo(id: string) {
    setBusy(true)
    const { error } = await db().rpc('room_suggestion_undo', { p_id: id })
    setBusy(false)
    if (error) setSaid({ text: `Not undone: ${error.message}`, bad: true }); else void after('Put back as it was')
  }
  async function set(args: Record<string, unknown>) {
    setBusy(true)
    const { error } = await db().rpc('room_match_set', args)
    setBusy(false)
    if (error) setSaid({ text: error.message, bad: true }); else void after('Saved')
  }
  return (
    <Fold id="matching" className="ct-sec rm" title="Room suggestions" count={first.open.length}>
      {said && <p className={said.bad ? 'rp-bad' : 'rm-said'} role="status">{said.text}{said.undo && <button type="button" className="ct-chip" disabled={busy} onClick={() => void undo(said.undo!)}>Undo</button>}</p>}
      {first.open.length ? <ul className="rm-list">{first.open.map(s => <Card key={s.id} s={s} view={first} admin={admin} onDone={(t, u) => void after(t, u)} />)}</ul>
        : <p className="sty-quiet">Nothing to suggest: everyone booked has a room, with as few changes as fit.</p>}
      <div className="rm-foot">
        {admin && <button type="button" className="ct-chip" disabled={busy} onClick={() => void again()}><Icon name="search" size={14} /> {busy ? 'Looking…' : 'Look again'}</button>}
        {first.done.length > 0 && (
          <details>
            <summary className="ct-chip">Done lately</summary>
            <ul className="rm-done">
              {first.done.map(s => (
                <li key={s.id}><span><span translate="no">{first.names[s.for_stay]}</span>: <Plan legs={s.moves[0].now} view={first} />{s.moves.length > 1 && <>, and {s.moves.length - 1} more</>} <small>{s.by_itself ? 'by itself' : 'approved'}, {day(s.decided_at)}</small></span>
                  {admin && <button type="button" className="ct-chip" disabled={busy} onClick={() => void undo(s.id)}>Undo</button>}</li>
              ))}
            </ul>
          </details>
        )}
        {admin && (
          <details>
            <summary className="ct-chip">What happens by itself</summary>
            <div className="rm-set">
              {KINDS.map(k => (
                <label key={k.key}><span>{k.label}<small>{k.hint}</small></span>
                  <select className="v4-select" disabled={busy} value={first.settings[k.key]} onChange={e => void set({ [`p_${k.key}`]: e.target.value })}>{MODES.map(m => <option key={m.value} value={m.value}>{m.label}</option>)}</select></label>
              ))}
              <label><span>AI helps to choose<small>It picks when several plans fit, and reads which room a guest wrote they’d like. It sees no names or contacts.</small></span>
                <input type="checkbox" disabled={busy} checked={first.settings.ai} onChange={e => void set({ p_ai: e.target.checked })} /></label>
              {first.keeps.length > 0 && <p>Keep their room: {first.keeps.map(k => <button key={k} type="button" className="ct-chip" disabled={busy} title="Let them be moved again" onClick={async () => { const { error } = await db().rpc('room_keep_end', { p_stay: k }); void after(error ? error.message : '') }}><span translate="no">{first.names[k]}</span> <Icon name="x" size={12} /></button>)}</p>}
              <p className="sty-quiet">Prices and dates never change, and no guest is written to.</p>
            </div>
          </details>
        )}
      </div>
    </Fold>
  )
}

/** "Find the best room", in the side panel and on the stay page: the answer opens right there */
export function FindRoom({ stayId, reload }: { stayId: string; reload?: () => Promise<void> }) {
  const router = useRouter()
  const [busy, setBusy] = useState(false)
  const [view, setView] = useState<MatchView | null>(null)
  const [said, setSaid] = useState('')
  async function find() {
    setBusy(true); setSaid('')
    const r = await look({ stay: stayId })
    setBusy(false)
    if ('error' in r) setSaid(r.error); else setView(r.view)
  }
  const s = view?.open.find(x => x.for_stay === stayId)
  return (
    <span className="rp-btn">
      <Button size="sm" variant="secondary" icon="spark" disabled={busy} onClick={() => void find()}>{busy ? 'Looking…' : 'Find the best room'}</Button>
      {said && <span className="rp-quiet" role="status">{said}</span>}
      {s && view && <ul className="rm-list rm-list--in"><Card s={s} view={view} admin onDone={text => { setView(null); setSaid(text); void reload?.(); router.refresh() }} /></ul>}
    </span>
  )
}
