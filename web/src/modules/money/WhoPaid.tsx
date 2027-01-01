'use client'

/** What came in through Wise: whose is it, and what was marked as paid by itself, with Undo (Roux, 1 Jan 2027). Admins only */
import Link from 'next/link'
import { useState } from 'react'
import { Button, Icon } from '@/core/components/v4'
import { fmtDate, plural } from '@/core/lib/format'
import { useEach } from '@/core/lib/use-each'
import { dayAt } from '@/modules/m20-stays/lib/show'
import { readAmount } from '@/modules/shopping/ops'
import type { MatchStay } from '@/modules/m20-stays/wise/match'
import { cash } from './lib'
import { guesses, nameOf, type Board, type Lately, type Waiting } from './who'
export type { Board } from './who'

const send = async (body: Record<string, unknown>) => {
  const res = await fetch('/api/money/wise', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
  const said = await res.json().catch(() => ({})) as { error?: string; problem?: string | null }
  return { error: res.ok ? (said.problem ? { message: said.problem } : null) : { message: said.error ?? 'That didn’t work. Try again in a minute.' } }
}
const sum = (amount: number | null, currency: string | null) => (amount === null ? 'An amount Wise didn’t say' : cash(amount, currency ?? 'USD'))

export default function WhoPaid({ board: b, connected }: { board: Board; connected: boolean }) {
  const { run, busy, error } = useEach()
  // Nothing to show until Wise is connected
  if (!connected && !b.waiting.length && !b.lately.length) return null
  const last = b.reading?.ok_at ?? b.reading?.heard_at
  return (
    <section aria-labelledby="who" className="who">
      <div className="mny-head"><h2 id="who">{b.waiting.length ? 'Who is this from?' : 'From Wise'}</h2>
        {connected && <Button size="sm" variant="quiet" disabled={busy('look')} onClick={() => run('look', () => send({ action: 'look' }))}>{busy('look') ? 'Looking…' : 'Look now'}</Button>}</div>
      {b.waiting.length > 0 && <>
        <p className="mny-hint who-top">This came in through Wise and it isn’t clear whose it is. Pick the person and it’s marked as paid on their stay. The same sender is known next time.</p>
        <ul className="who-list">{b.waiting.map(w => <One key={w.id} w={w} stays={b.stays} busy={busy(w.id)} error={error(w.id)} act={body => run(w.id, () => send({ id: w.id, ...body }))} />)}</ul>
      </>}
      {b.lately.length > 0 && (
        <details className="v4-card mny-card who-lately" open={!b.waiting.length && b.lately.length < 6}>
          <summary><span>Matched in the last 30 days</span> <small>{plural(b.lately.length, 'payment')}</small></summary>
          <ul>{b.lately.map(l => <Done key={l.id} l={l} busy={busy(l.id)} error={error(l.id)} undo={() => run(l.id, () => send({ action: 'undo', id: l.id }))} />)}</ul>
        </details>
      )}
      <p className="mny-hint who-foot">
        {error('look') || b.reading?.problem ? <span role="alert"><Icon name="alert" size={14} /> {error('look') || b.reading?.problem} </span> : null}
        {last ? <span>Last read {dayAt(last)}. </span> : connected && <span>Connected. Nothing has come in yet. </span>}
        {b.reading?.way === 'activity' && <span>Wise doesn’t share the message people write with this account, so payments are matched by name and amount.</span>}
      </p>
    </section>
  )
}

function One({ w, stays, busy, error, act }: { w: Waiting; stays: MatchStay[]; busy: boolean; error: string; act: (body: Record<string, unknown>) => Promise<boolean> }) {
  const [open, setOpen] = useState(false), [pick, setPick] = useState(''), [counts, setCounts] = useState(''), [keep, setKeep] = useState(true)
  const may = guesses(w, stays), chosen = stays.find(s => s.id === pick), other = !!chosen && !!w.currency && chosen.currency !== w.currency
  // Another currency: someone has to say what it counts for, so it opens instead of saving
  const tap = (s: MatchStay) => { if (w.currency === s.currency) void act({ action: 'match', stay: s.id, remember: true }); else { setPick(s.id); setOpen(true) } }
  return (
    <li className="v4-card who-one">
      <div className="who-what"><b>{sum(w.amount, w.currency)}</b><span>{w.sender ? <>from <b translate="no">{w.sender}</b></> : 'Wise didn’t say who sent it'}</span>
        <small>{fmtDate(w.at.slice(0, 10), 'day', { yearIfOther: true })}{w.reference && <> · <span translate="no">“{w.reference}”</span></>}</small></div>
      <div className="who-may">
        {may.map(s => <button key={s.id} type="button" className="who-pick" disabled={busy || w.amount === null} onClick={() => tap(s)}><b translate="no">{nameOf(s)}</b><small>{owes(s)}</small></button>)}
        <Button size="sm" variant="secondary" disabled={busy || w.amount === null} onClick={() => setOpen(!open)}>{may.length ? 'Someone else' : 'Pick the person'}</Button>
        <Button size="sm" variant="quiet" disabled={busy} onClick={() => act({ action: 'aside', remember: !!w.sender })}>Not a guest</Button>
      </div>
      {open && (
        <form className="who-form" onSubmit={e => { e.preventDefault(); void act({ action: 'match', stay: pick, remember: keep && !!w.sender, counts: other ? readAmount(counts) : undefined }) }}>
          <label className="v4-field"><span>Whose payment is it?</span><select className="v4-input" required value={pick} onChange={e => setPick(e.target.value)}><option value="" disabled>Pick one</option>
            {[...stays].sort((a, z) => nameOf(a).localeCompare(nameOf(z))).map(s => <option key={s.id} value={s.id} translate="no">{nameOf(s)}{s.check_in ? `, ${fmtDate(s.check_in, 'day', { yearIfOther: true })}` : ''} ({s.ref})</option>)}</select></label>
          {other && <label className="v4-field"><span>It came in as {w.currency}. How much does it count for, in {chosen.currency}?</span><input className="v4-input" required inputMode="decimal" value={counts} onChange={e => setCounts(e.target.value)} /></label>}
          {w.sender && <label className="mny-check"><input type="checkbox" checked={keep} onChange={e => setKeep(e.target.checked)} /><span>Money from <span translate="no">{w.sender}</span> is theirs next time too</span></label>}
          <div><Button type="submit" size="sm" disabled={busy || !pick || (other && !readAmount(counts))}>{busy ? 'Saving…' : 'Mark as paid'}</Button></div>
        </form>
      )}
      {error && <p className="v4-error-box" role="alert">{error}</p>}
    </li>
  )
}

const owes = (s: MatchStay) => (s.owed === null ? 'Total not known' : s.owed === 0 ? 'All paid' : `${cash(s.owed, s.currency)} still to pay`)

const HOW = { code: 'by the booking code', name: 'by name and amount', sender: 'by who sent it', hand: 'picked by hand' }
function Done({ l, busy, error, undo }: { l: Lately; busy: boolean; error: string; undo: () => void }) {
  const state = l.state === 'returned' ? 'Wise sent it back' : l.state === 'aside' ? 'Not a guest' : l.state === 'to_check' ? 'Only an email says so: check it' : l.tied ? 'Was written down already' : 'Paid'
  return (
    <li>
      <span className="mny-row__what"><b>{sum(l.amount, l.currency)}{l.stay ? <> · <Link prefetch={false} href={`/admin/stays/${l.stay}`} translate="no">{l.who}</Link></> : l.sender ? <> · <span translate="no">{l.sender}</span></> : null}</b>
        <small><span>{state}</span>{l.how && <span>, {HOW[l.how]}</span>}{l.counts !== null && l.counts_currency !== l.currency && <span> · counts as {cash(l.counts, l.counts_currency ?? 'USD')}</span>}{l.state === 'paid' && l.left !== null && <span> · {l.left > 0 ? `${cash(l.left, l.counts_currency ?? 'USD')} still to pay` : 'nothing left to pay'}</span>}<span> · {fmtDate(l.at.slice(0, 10), 'day', { yearIfOther: true })}</span></small>
        {error && <small role="alert" className="who-wrong">{error}</small>}</span>
      {l.undo && <Button size="sm" variant="quiet" disabled={busy} onClick={undo}>{busy ? 'Undoing…' : 'Undo'}</Button>}
    </li>
  )
}
