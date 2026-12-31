'use client'
import { useEffect, useMemo, useState } from 'react'
import { Button, Chip, ChipRow, EmptyState, Icon, PageHeader, Result } from '@/core/components/v4'
import { useEach } from '@/core/lib/use-each'
import { useServerState } from '@/core/lib/use-server-state'
import { fmtDate, plural } from '@/core/lib/format'
import { byTrip, CATEGORIES, catLabel, readAmount, whenWords, type Board, type Category, type Currency, type Needed, type Trip } from './ops'
import Bulk from './BulkList'
import { byStore, type Staple } from './bulk'
import Deliveries from './Deliveries'
import Driver from './Driver.tsx'
import type { DriverPrice } from './driver.ts'
import { Costs, Stock } from './Costs'
import './shopping.css'

/**
 * Shopping (Roux, 23 Dec 2026): what we need, when it is bought or delivered, and what it costs.
 *   List: anyone adds; the team ticks what was bought, with the price
 *   Bulk: the dry goods from the big shops, counted once a month (28 Dec)
 *   Deliveries: the dates ahead, the weekly days behind them, who shops
 *   Driver: what trips and errands cost (30 Dec)
 *   Costs, What we have: for the team
 * The database (public.supply_act) decides who may do what; the page follows changes live.
 */
export type Act = (body: Record<string, unknown>) => Promise<boolean>
type Lens = 'list' | 'bulk' | 'deliveries' | 'driver' | 'costs' | 'stock'

export const tripWhen = (t: Trip, today: string) => `${fmtDate(t.on_date, 'weekday')}${whenWords(t.on_date, today) ? ` (${whenWords(t.on_date, today)})` : ''}, ${t.from_time}–${t.to_time}`

/** Saves one change. A row that calls this itself has its own `busy` and `error`, so the other rows stay usable */
export function useAct() {
  const { run, busy, error } = useEach()
  const act: Act = body => run('it', async () => {
    const res = await fetch('/api/shopping', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).catch(() => null)
    const data = await res?.json().catch(() => null) as { error?: string } | null
    return { error: res?.ok ? null : { message: data?.error ?? 'No connection. Try again.' } }
  })
  return { act, busy: busy('it'), error: error('it') }
}

export default function ShoppingPage({ initial, bulk, driver }: { initial: Board; bulk: Staple[] | null; driver: DriverPrice[] | null }) {
  const [board] = useServerState(initial)
  const [staples] = useServerState(bulk)
  const [prices] = useServerState(driver)
  const [lens, setLensState] = useState<Lens>('list')
  const { act, busy, error } = useAct()
  const team = board.role === 'team'
  const lenses: { key: Lens; label: string }[] = [{ key: 'list', label: 'List' }, ...(staples ? [{ key: 'bulk' as const, label: 'Bulk' }] : []), { key: 'deliveries', label: 'Deliveries' }, ...(prices ? [{ key: 'driver' as const, label: 'Driver' }] : []), ...(team ? [{ key: 'costs' as const, label: 'Costs' }, { key: 'stock' as const, label: 'What we have' }] : [])]

  useEffect(() => {
    const l = new URLSearchParams(window.location.search).get('view') as Lens | null
    if (l && ['list', 'bulk', 'deliveries', 'driver', 'costs', 'stock'].includes(l)) setLensState(l) // eslint-disable-line react-hooks/set-state-in-effect -- read once from the address after hydration
  }, [])
  const setLens = (l: Lens) => {
    setLensState(l)
    const u = new URL(window.location.href); u.searchParams.set('view', l); window.history.replaceState(null, '', u)
  }
  const next = board.trips.find(t => t.status === 'planned' && t.on_date >= board.today && new Date(`${t.on_date}T${t.to_time}:00-06:00`) > new Date())
  const shown = lenses.some(l => l.key === lens) ? lens : 'list'

  return (
    <div className="v4-page shop">
      <PageHeader title="Shopping"
        subtitle={next ? <>Next: <b>{next.name}</b>, {tripWhen(next, board.today)}{next.guess && ' (not confirmed yet)'}.</> : 'What we need, when it comes and what it costs.'} />
      <ChipRow>{lenses.map(l => <Chip key={l.key} on={shown === l.key} onClick={() => setLens(l.key)} count={l.key === 'list' ? board.needed.length : undefined}>{l.label}</Chip>)}</ChipRow>
      {error && <p className="shop-error" role="alert">{error}</p>}
      {shown === 'list' && <ListView board={board} staples={staples ?? []} act={act} busy={busy} />}
      {shown === 'bulk' && staples && <Bulk board={board} staples={staples} act={act} busy={busy} />}
      {shown === 'deliveries' && <Deliveries board={board} act={act} busy={busy} />}
      {shown === 'driver' && prices && <Driver board={board} prices={prices} />}
      {shown === 'costs' && <Costs board={board} />}
      {shown === 'stock' && <Stock board={board} />}
    </div>
  )
}

export function MoneyInput({ amount, currency, onAmount, onCurrency, label }: { amount: string; currency: Currency; onAmount: (s: string) => void; onCurrency: (c: Currency) => void; label: string }) {
  return (
    <span className="shop-money">
      <select aria-label="Currency" value={currency} onChange={e => onCurrency(e.target.value as Currency)}><option value="CRC">₡</option><option value="USD">$</option></select>
      <input aria-label={label} placeholder={label} inputMode="decimal" value={amount} onChange={e => onAmount(e.target.value)} />
    </span>
  )
}

function ListView({ board, staples, act, busy }: { board: Board; staples: Staple[]; act: Act; busy: boolean }) {
  const team = board.role === 'team'
  const [picked, setPicked] = useState<string[]>([])
  const [edit, setEdit] = useState<string | null>(null)
  // The bulk list apart, by shop: that's how it's bought and how the receipts come
  const groups = useMemo(() => {
    const shop = new Map(staples.flatMap(s => (s.buy ? [[s.buy.id, s.store] as const] : [])))
    return byTrip(board.needed, board.trips.filter(t => t.status === 'planned')).flatMap(({ trip, items }) => {
      if (trip && trip.kind !== 'bulk') return [{ key: trip.id, title: trip.name, trip, items }]
      const rest = items.filter(i => !shop.has(i.id)), bulk = items.filter(i => shop.has(i.id))
      return [...byStore(bulk, i => shop.get(i.id) ?? null).map(g => ({ key: `${trip?.id ?? 'later'}-${g.store ?? ''}`, title: `${trip?.name ?? 'Bulk trip'}: ${g.store ?? 'any shop'}`, trip, items: g.items })),
        ...(rest.length ? [{ key: trip?.id ?? 'later', title: trip?.name ?? 'No date yet', trip, items: rest }] : [])]
    })
  }, [board, staples])
  const chosen = picked.filter(id => board.needed.some(n => n.id === id))
  const toggle = (id: string) => setPicked(p => (p.includes(id) ? p.filter(x => x !== id) : [...p, id]))

  return (
    <>
      <AddItem board={board} act={act} busy={busy} />
      {!groups.length && <EmptyState icon="cart" title="Nothing on the list" text="Add what ran out or what you need for a project. It goes on the next delivery or shopping run by itself." />}
      {groups.map(({ key, title, trip, items }) => (
        <section key={key} className="shop-group">
          <header>
            <div>
              <h2>{title}</h2>
              <small>{trip ? <>{tripWhen(trip, board.today)}{trip.buyer && <> · {trip.buyer}</>}{new Date(trip.closes_at) > new Date() ? <> · list closes {fmtDate(trip.closes_at, 'weekdayTime', { timeZone: 'America/Costa_Rica' })}</> : ' · list closed, only urgent things are added'}</> : title === 'No date yet' ? 'These wait for a delivery or trip that brings them.' : 'The trip has no date yet.'}</small>
            </div>
            {team && <Button size="sm" variant="quiet" onClick={() => setPicked(p => (items.every(i => p.includes(i.id)) ? p.filter(x => !items.some(i => i.id === x)) : [...new Set([...p, ...items.map(i => i.id)])]))}>{items.every(i => picked.includes(i.id)) ? 'Choose none' : 'Choose all'}</Button>}
          </header>
          <ul>
            {items.map(i => edit === i.id
              ? <li key={i.id}><EditItem item={i} board={board} act={act} busy={busy} onClose={() => setEdit(null)} /></li>
              : (
                <li key={i.id} className="shop-item">
                  <label>
                    {team && <input type="checkbox" checked={picked.includes(i.id)} onChange={() => toggle(i.id)} />}
                    <span>
                      <b>{i.name}</b>{i.qty && <span className="shop-qty">{i.qty}</span>}
                      {i.urgent && <Result tone="attention" icon={null}>Urgent</Result>}
                      <small>{[catLabel(i.category), board.projects.find(p => p.id === i.initiative_id)?.name, i.note, i.asked_name && `asked by ${i.asked_name}`, i.missed ? `not found ${plural(i.missed, 'time')}` : ''].filter(Boolean).join(' · ')}</small>
                    </span>
                  </label>
                  {(team || i.asked_by === board.me) && <button className="shop-icon" aria-label={`Change ${i.name}`} onClick={() => setEdit(i.id)}><Icon name="pencil" size={16} /></button>}
                </li>
              ))}
          </ul>
        </section>
      ))}
      {team && chosen.length > 0 && <BuyBar key={chosen.length ? 'on' : 'off'} ids={chosen} board={board} act={act} busy={busy} onDone={() => setPicked([])} />}
    </>
  )
}

/** What was ticked: bought, with one price for all of it, or not there */
function BuyBar({ ids, board, act, busy, onDone }: { ids: string[]; board: Board; act: Act; busy: boolean; onDone: () => void }) {
  const [amount, setAmount] = useState('')
  const [currency, setCurrency] = useState<Currency>(board.settings?.currency ?? 'CRC')
  const price = readAmount(amount)
  const wrong = !!amount.trim() && price === null
  const one = ids.length === 1 ? board.needed.find(n => n.id === ids[0])?.name : null
  return (
    <div className="shop-bar" role="region" aria-label="Chosen things">
      <b>{one ?? plural(ids.length, 'thing')}</b>
      <MoneyInput amount={amount} currency={currency} onAmount={setAmount} onCurrency={setCurrency} label={one ? 'Price' : 'Price for all of it'} />
      <Button size="sm" disabled={busy || wrong} onClick={async () => { if (await act({ action: 'bought', ids, amount: price, currency })) onDone() }}>{wrong ? 'Check the price' : price === null ? 'Bought, no price yet' : 'Bought'}</Button>
      <Button size="sm" variant="secondary" disabled={busy} onClick={async () => { if (await act({ action: 'missing', ids })) onDone() }}>Not available</Button>
      <Button size="sm" variant="quiet" onClick={onDone}>Cancel</Button>
    </div>
  )
}

function AddItem({ board, act, busy }: { board: Board; act: Act; busy: boolean }) {
  const [name, setName] = useState('')
  const [qty, setQty] = useState('')
  const [more, setMore] = useState(false)
  const [urgent, setUrgent] = useState(false)
  const [category, setCategory] = useState('')
  const [note, setNote] = useState('')
  const [project, setProject] = useState('')
  const [got, setGot] = useState(false)
  const [amount, setAmount] = useState('')
  const [currency, setCurrency] = useState<Currency>(board.settings?.currency ?? 'CRC')
  const price = readAmount(amount)
  const wrong = got && !!amount.trim() && price === null
  const already = board.needed.find(n => n.name.toLowerCase() === name.trim().toLowerCase())
  return (
    <form className="shop-add" onSubmit={async e => {
      e.preventDefault()
      if (!name.trim()) return
      const thing = { name, qty, category, note, initiative_id: project }
      if (await act(got ? { action: 'bought_new', ...thing, amount: price, currency } : { action: 'add', ...thing, urgent })) { setName(''); setQty(''); setNote(''); setUrgent(false); setAmount('') }
    }}>
      <div className="shop-add__row">
        <input aria-label="What do we need?" placeholder="What do we need?" list="shop-known" value={name} maxLength={120} onChange={e => setName(e.target.value)} />
        <input aria-label="How much" placeholder="How much" className="shop-short" value={qty} maxLength={60} onChange={e => setQty(e.target.value)} />
        <Button type="submit" disabled={busy || wrong || !name.trim()}>{got ? 'Save' : 'Add'}</Button>
      </div>
      <datalist id="shop-known">{board.known.map(k => <option key={k} value={k} />)}</datalist>
      {already && !got && <p className="shop-hint">Already on the list{already.qty ? `: ${already.qty}` : ''}.</p>}
      <div className="shop-add__more">
        {!got && <label><input type="checkbox" checked={urgent} onChange={e => setUrgent(e.target.checked)} /> Urgent</label>}
        {board.role === 'team' && <label><input type="checkbox" checked={got} onChange={e => setGot(e.target.checked)} /> Already bought</label>}
        {got && <MoneyInput amount={amount} currency={currency} onAmount={setAmount} onCurrency={setCurrency} label="Price" />}
        {!more && <Button size="sm" variant="quiet" onClick={() => setMore(true)}>Note, kind or project</Button>}
        {more && <Fields board={board} category={category} setCategory={setCategory} note={note} setNote={setNote} project={project} setProject={setProject} auto />}
      </div>
    </form>
  )
}

function Fields({ board, category, setCategory, note, setNote, project, setProject, auto }: { board: Board; category: string; setCategory: (s: string) => void; note: string; setNote: (s: string) => void; project: string; setProject: (s: string) => void; auto?: boolean }) {
  return (
    <>
      <label>Kind <select value={category} onChange={e => setCategory(e.target.value)}>{auto && <option value="">Work it out</option>}{CATEGORIES.map(c => <option key={c.key} value={c.key}>{c.label}</option>)}</select></label>
      <label>Project <select value={project} onChange={e => setProject(e.target.value)}><option value="">None</option>{board.projects.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
      <input aria-label="Note" placeholder="Note, for example the brand" value={note} maxLength={500} onChange={e => setNote(e.target.value)} />
    </>
  )
}

function EditItem({ item, board, act, busy, onClose }: { item: Needed; board: Board; act: Act; busy: boolean; onClose: () => void }) {
  const [name, setName] = useState(item.name)
  const [qty, setQty] = useState(item.qty ?? '')
  const [urgent, setUrgent] = useState(item.urgent)
  const [category, setCategory] = useState<string>(item.category)
  const [note, setNote] = useState(item.note ?? '')
  const [project, setProject] = useState(item.initiative_id ?? '')
  const [trip, setTrip] = useState(item.pinned ? item.trip_id ?? '' : '')
  const team = board.role === 'team'
  return (
    <form className="shop-edit" onSubmit={async e => {
      e.preventDefault()
      const moved = team && trip !== (item.pinned ? item.trip_id ?? '' : '')
      if (await act({ action: 'edit', id: item.id, name, qty, urgent, category: category as Category, note, initiative_id: project, ...(moved ? { trip_id: trip } : {}) })) onClose()
    }}>
      <div className="shop-add__row">
        <input aria-label="Name" value={name} required maxLength={120} onChange={e => setName(e.target.value)} />
        <input aria-label="How much" placeholder="How much" className="shop-short" value={qty} maxLength={60} onChange={e => setQty(e.target.value)} />
      </div>
      <div className="shop-add__more">
        <label><input type="checkbox" checked={urgent} onChange={e => setUrgent(e.target.checked)} /> Urgent</label>
        <Fields board={board} category={category} setCategory={setCategory} note={note} setNote={setNote} project={project} setProject={setProject} />
        {team && <label>When <select value={trip} onChange={e => setTrip(e.target.value)}><option value="">The next one that fits</option>{board.trips.filter(t => t.status === 'planned' && t.on_date >= board.today).map(t => <option key={t.id} value={t.id}>{fmtDate(t.on_date, 'weekday')}, {t.name}</option>)}</select></label>}
      </div>
      <div className="shop-acts">
        <Button size="sm" type="submit" disabled={busy || !name.trim()}>Save</Button>
        <Button size="sm" variant="secondary" onClick={onClose}>Cancel</Button>
        <Button size="sm" variant="quiet" disabled={busy} onClick={async () => { if (await act({ action: 'drop', id: item.id })) onClose() }}>Not needed any more</Button>
      </div>
    </form>
  )
}
