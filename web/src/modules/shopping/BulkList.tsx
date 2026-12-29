'use client'
import { useEffect, useMemo, useState } from 'react'
import { Button, EmptyState, Icon, SectionHead } from '@/core/components/v4'
import { fmtDate, plural } from '@/core/lib/format'
import { amount, byStore, counted, readNumber, splitNames, use, type Staple } from './bulk'
import type { Board } from './ops'
import { tripWhen, useAct, type Act } from './ShoppingPage'

/** What someone typed and didn't save yet. Kept on this phone, so a call or a closed page loses nothing */
type Draft = Partial<Record<'left' | 'buy' | 'unit' | 'store', string>>
const KEY = 'shop-bulk-draft'

/**
 * The dry goods from the big shops (Roux, 28 Dec 2026): count what's left, see what gets used, fill in what to buy.
 * One page for the trip and for the monthly count. Everyone here may count; what's to buy shows on the List too.
 */
export default function Bulk({ board, staples, act, busy }: { board: Board; staples: Staple[]; act: Act; busy: boolean }) {
  const [draft, setDraft] = useState<Record<string, Draft>>({})
  useEffect(() => {
    try {
      const kept = JSON.parse(localStorage.getItem(KEY) ?? 'null') as { day: string; draft: Record<string, Draft> } | null
      if (kept?.day === board.today) setDraft(kept.draft) // eslint-disable-line react-hooks/set-state-in-effect -- read once from this phone after hydration
    } catch { /* no storage: nothing kept */ }
  }, []) // eslint-disable-line react-hooks/exhaustive-deps -- only when the page opens
  const keep = (next: Record<string, Draft>) => {
    setDraft(next)
    try { localStorage.setItem(KEY, JSON.stringify({ day: board.today, draft: next })) } catch { /* no storage */ }
  }
  const type = (id: string, x: Draft) => keep({ ...draft, [id]: { ...draft[id], ...x } })

  const rows = staples.flatMap(s => { const r = changes(s, draft[s.id] ?? {}, board.today); return r ? [r] : [] })
  const wrong = staples.find(s => (['left', 'buy'] as const).some(k => draft[s.id]?.[k] !== undefined && readNumber(draft[s.id][k]!) === undefined))
  const save = async () => {
    const sent = draft
    if (await act({ action: 'bulk_save', rows })) {
      setDraft(now => {
        // Typed while it was saving: stays
        const rest = Object.fromEntries(Object.entries(now).filter(([id, d]) => d !== sent[id]))
        try { localStorage.setItem(KEY, JSON.stringify({ day: board.today, draft: rest })) } catch { /* no storage */ }
        return rest
      })
    }
  }

  const { last, next } = counted(staples)
  const groups = useMemo(() => byStore(staples, s => s.store), [staples])
  const stores = [...new Set(staples.flatMap(s => (s.store ? [s.store] : [])))]
  const toBuy = staples.filter(s => s.buy).length
  const uses = new Map(staples.map(s => { const typed = draft[s.id]?.left; const n = typed === undefined ? undefined : readNumber(typed); return [s.id, use(s, board.today, n)] }))
  const open = staples.filter(s => uses.get(s.id)!.suggest && !(draft[s.id]?.buy ?? shownBuy(s)))

  return (
    <>
      <TripLine board={board} act={act} busy={busy} />
      <p className="shop-intro">
        Write what’s left of each thing, before new shopping is put away, and how much to buy.{' '}
        {last ? <>Last counted <b>{fmtDate(last, 'weekday')}</b>{next && next > board.today ? <>, next around <b>{fmtDate(next, 'weekday')}</b>.</> : <>. <b>It’s time to count again.</b></>}</> : 'From the second count on, the portal knows how much gets used and suggests what to buy.'}
        {toBuy > 0 && ` ${plural(toBuy, 'thing')} to buy so far.`}
      </p>
      {open.length > 0 && <Button size="sm" variant="secondary" onClick={() => keep({ ...draft, ...Object.fromEntries(open.map(s => [s.id, { ...draft[s.id], buy: String(uses.get(s.id)!.suggest) }])) })}>{`Fill in ${plural(open.length, 'suggestion')}`}</Button>}
      {!staples.length && <EmptyState icon="box" title="Nothing here yet" text="Add the things you buy in bulk, like rice, oil and sugar." />}
      {groups.map(g => (
        <section key={g.store ?? ''}>
          <SectionHead title={g.store ?? 'Which shop?'} />
          <div className="shop-rows">
            {g.items.map(s => <Row key={s.id} s={s} draft={draft[s.id] ?? {}} type={x => type(s.id, x)} suggest={uses.get(s.id)!} board={board} />)}
          </div>
        </section>
      ))}
      <datalist id="bulk-stores">{stores.map(s => <option key={s} value={s} />)}</datalist>
      <datalist id="bulk-units">{['kg', 'L', 'jars', 'bottles', 'cans', 'bags', 'packs', 'boxes'].map(u => <option key={u} value={u} />)}</datalist>
      <AddNames act={act} busy={busy} />
      {rows.length > 0 && (
        <div className="shop-bar" role="region" aria-label="Not saved yet">
          <b>{wrong ? `Check the number for ${wrong.name}` : `${plural(rows.length, 'thing')} changed`}</b>
          <Button size="sm" disabled={busy || !!wrong} onClick={save}>Save</Button>
          <Button size="sm" variant="quiet" onClick={() => { if (confirm('Clear what you typed and didn’t save?')) keep({}) }}>Clear</Button>
        </div>
      )}
    </>
  )
}

const shownLeft = (s: Staple, today: string) => (s.counts[0]?.on === today ? String(s.counts[0].left) : '')
const shownBuy = (s: Staple) => (s.buy?.n != null ? String(s.buy.n) : '')
/** Only what differs from what is saved, or null */
function changes(s: Staple, d: Draft, today: string): Record<string, unknown> | null {
  const row: Record<string, unknown> = {}
  if (d.left !== undefined && d.left.trim() !== shownLeft(s, today)) row.left = readNumber(d.left)
  if (d.buy !== undefined && d.buy.trim() !== shownBuy(s)) row.buy = readNumber(d.buy)
  if (d.unit !== undefined && d.unit.trim() !== (s.unit ?? '')) row.unit = d.unit.trim()
  if (d.store !== undefined && d.store.trim() !== (s.store ?? '')) row.store = d.store.trim()
  return Object.keys(row).length ? { id: s.id, ...row } : null
}

function Row({ s, draft, type, suggest, board }: { s: Staple; draft: Draft; type: (x: Draft) => void; suggest: ReturnType<typeof use>; board: Board }) {
  const { act, busy, error } = useAct()
  const [edit, setEdit] = useState(false)
  const [name, setName] = useState(s.name)
  const mayChange = board.role === 'team' || s.mine
  const last = s.counts.find(c => c.on !== board.today)
  const unit = draft.unit ?? s.unit ?? ''
  const buy = draft.buy ?? shownBuy(s)
  const month = suggest.perDay === null ? null : suggest.perDay * 30
  return (
    <div className="shop-row bulk-row">
      <span>
        <b>{s.name}</b>
        <small>{[last && `${amount(last.left, s.unit)} left on ${fmtDate(last.on, 'day')}`, month !== null && `about ${amount(month, s.unit)} used a month`, s.also && `also on the food run: ${s.also}`].filter(Boolean).join(' · ') || (s.counts.length ? 'Counted today' : 'Not counted yet')}</small>
        {suggest.problem && <small className="shop-bad">{suggest.problem.kind === 'more' ? 'More is left than there was, so something bought wasn’t written down.' : `Bought “${suggest.problem.qty ?? 'no amount'}” since then, so the use isn’t known. Amounts like “10 kg” add up.`}</small>}
      </span>
      <div className="bulk-fields">
        <label>Left <span><input inputMode="decimal" aria-label={`${s.name}: left`} value={draft.left ?? shownLeft(s, board.today)} onChange={e => type({ left: e.target.value })} />{unit}</span></label>
        <label>Buy <span><input inputMode="decimal" aria-label={`${s.name}: buy`} placeholder={s.buy && s.buy.n === null ? s.buy.qty ?? '' : ''} value={buy} onChange={e => type({ buy: e.target.value })} />{unit}</span></label>
        {/* Once both are known they're only in the way */}
        {(edit || !s.unit) && <label>Counted in <input list="bulk-units" maxLength={20} placeholder="kg, jars…" aria-label={`${s.name}: counted in`} value={unit} onChange={e => type({ unit: e.target.value })} /></label>}
        {(edit || !s.store) && <label>Shop <input list="bulk-stores" maxLength={60} aria-label={`${s.name}: shop`} value={draft.store ?? s.store ?? ''} onChange={e => type({ store: e.target.value })} /></label>}
        <button className="shop-icon" aria-label={`Change ${s.name}`} aria-expanded={edit} onClick={() => setEdit(v => !v)}><Icon name="pencil" size={16} /></button>
      </div>
      {!!suggest.suggest && buy.trim() !== String(suggest.suggest) && <Button size="sm" variant="secondary" onClick={() => type({ buy: String(suggest.suggest) })}>{`Suggested: ${amount(suggest.suggest, unit || null)}`}</Button>}
      {edit && mayChange && (
        <form className="shop-acts bulk-edit" onSubmit={async e => { e.preventDefault(); if (name.trim() === s.name || await act({ action: 'bulk_rename', id: s.id, name })) setEdit(false) }}>
          <input aria-label="Name" required maxLength={120} value={name} onChange={e => setName(e.target.value)} />
          <Button size="sm" type="submit" variant="secondary" disabled={busy || !name.trim()}>Save the name</Button>
          <Button size="sm" variant="quiet" disabled={busy} onClick={() => { if (confirm(`Take ${s.name} off the bulk list?`)) void act({ action: 'bulk_stop', id: s.id }) }}>We don’t buy this any more</Button>
        </form>
      )}
      {error && <p className="shop-error" role="alert">{error}</p>}
    </div>
  )
}

function AddNames({ act, busy }: { act: Act; busy: boolean }) {
  const [text, setText] = useState('')
  const [store, setStore] = useState('')
  const names = splitNames(text)
  return (
    <form className="shop-add" onSubmit={async e => { e.preventDefault(); if (names.length && await act({ action: 'bulk_names', names, store })) setText('') }}>
      <div className="shop-add__row">
        <input aria-label="Add to the bulk list" placeholder="Add things: rice, beans, lentils" value={text} onChange={e => setText(e.target.value)} />
        <input aria-label="Shop" placeholder="Shop" list="bulk-stores" className="shop-short" maxLength={60} value={store} onChange={e => setStore(e.target.value)} />
        <Button type="submit" disabled={busy || !names.length}>{names.length > 1 ? `Add ${names.length}` : 'Add'}</Button>
      </div>
    </form>
  )
}

/** When someone drives next. The team sets it; until then what's to buy waits without a date */
function TripLine({ board, act, busy }: { board: Board; act: Act; busy: boolean }) {
  const [open, setOpen] = useState(false)
  const [f, setF] = useState({ on_date: '', from_time: '08:00', to_time: '17:00' })
  const trip = board.trips.find(t => t.kind === 'bulk' && t.status === 'planned' && t.on_date >= board.today)
  const team = board.role === 'team'
  return (
    <div className="shop-card bulk-trip">
      <h3>{trip ? `${trip.name}: ${tripWhen(trip, board.today)}` : 'The next bulk trip has no date yet'}</h3>
      {trip?.buyer && <p>{trip.buyer} goes.</p>}
      {!trip && team && !open && <div className="shop-acts"><Button size="sm" variant="secondary" onClick={() => setOpen(true)}>Set the date</Button></div>}
      {!trip && open && (
        <form className="shop-form" onSubmit={async e => { e.preventDefault(); if (await act({ action: 'trip_new', name: 'Bulk trip', kind: 'bulk', closes_hours: 0, ...f })) setOpen(false) }}>
          <label>Day <input type="date" required min={board.today} value={f.on_date} onChange={e => setF({ ...f, on_date: e.target.value })} /></label>
          <label>Leaves <input type="time" required value={f.from_time} onChange={e => setF({ ...f, from_time: e.target.value })} /></label>
          <label>Back <input type="time" required value={f.to_time} onChange={e => setF({ ...f, to_time: e.target.value })} /></label>
          <div className="shop-acts"><Button size="sm" type="submit" disabled={busy || !f.on_date || f.to_time <= f.from_time}>Save</Button><Button size="sm" variant="secondary" onClick={() => setOpen(false)}>Cancel</Button></div>
        </form>
      )}
    </div>
  )
}
