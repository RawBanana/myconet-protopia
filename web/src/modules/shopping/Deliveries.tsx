'use client'
import { useState } from 'react'
import { Button, EmptyState, Result, SectionHead } from '@/core/components/v4'
import { fmtDate, plural } from '@/core/lib/format'
import { CATEGORIES, catLabel, fmt, fmtMoney, readAmount, spending, total, WEEKDAYS, type Board, type Buyer, type Currency, type Day, type Trip } from './ops'
import Sending from './Sending'
import { MoneyInput, tripWhen, useAct, type Act } from './ShoppingPage'

/** The dates ahead, the weekly days they come from, and who shops */
export default function Deliveries({ board, act, busy }: { board: Board; act: Act; busy: boolean }) {
  const team = board.role === 'team'
  const [form, setForm] = useState<{ day?: Day; once?: boolean } | null>(null)
  const ahead = board.trips.filter(t => t.on_date >= board.today && t.status !== 'done')
  const past = board.trips.filter(t => t.status !== 'skipped' && (t.on_date < board.today || t.status === 'done')).reverse()
  const late = past.filter(t => t.status === 'planned' && team)
  const p = { board, act, busy }
  return (
    <>
      {late.length > 0 && <><SectionHead title="Did these happen?" /><div className="shop-cards">{late.map(t => <TripCard key={t.id} t={t} board={board} />)}</div></>}
      <SectionHead title="Coming up" />
      {ahead.length ? <div className="shop-cards">{ahead.map(t => <TripCard key={t.id} t={t} board={board} />)}</div> : <EmptyState icon="calendar" title="No dates yet" text="Set the days things are delivered or bought, and the dates are booked here by themselves, three weeks ahead." />}

      <SectionHead title="Every week" />
      <div className="shop-cards">
        {board.days.map(d => form?.day?.id === d.id
          ? <DayForm key={d.id} day={d} {...p} onClose={() => setForm(null)} />
          : (
            <article key={d.id} className="shop-card">
              <h3>{d.name} {d.guess && <Result tone="attention" icon={null}>First guess</Result>}</h3>
              <p>{WEEKDAYS.filter(([n]) => d.weekdays.includes(n)).map(([, w]) => w).join(', ')}, {d.from_time}–{d.to_time}</p>
              <small>{d.kind === 'delivery' ? 'Comes to us' : 'Someone goes shopping'} · {d.categories.length ? d.categories.map(catLabel).join(', ') : 'everything'} · list closes {d.closes_hours} h before{d.note ? ` · ${d.note}` : ''}</small>
              {team && <div className="shop-acts"><Button size="sm" variant="secondary" onClick={() => setForm({ day: d })}>{d.guess ? 'Set the real times' : 'Change'}</Button></div>}
            </article>
          ))}
        {form && !form.day && <DayForm once={form.once} {...p} onClose={() => setForm(null)} />}
      </div>
      {team && !form && <div className="shop-acts"><Button size="sm" variant="secondary" icon="plus" onClick={() => setForm({})}>Add a weekly day</Button><Button size="sm" variant="secondary" icon="plus" onClick={() => setForm({ once: true })}>Add one date</Button></div>}

      {team && past.length > late.length && <><SectionHead title="Before" /><div className="shop-cards">{past.filter(t => t.status === 'done').slice(0, 30).map(t => <TripCard key={t.id} t={t} board={board} />)}</div></>}
      {team && <Buyers {...p} />}
    </>
  )
}

function TripCard({ t, board }: { t: Trip; board: Board }) {
  const { act, busy, error } = useAct()
  const [open, setOpen] = useState<'move' | 'receipt' | null>(null)
  const [date, setDate] = useState(t.on_date)
  const [from, setFrom] = useState(t.from_time)
  const [to, setTo] = useState(t.to_time)
  const [buyer, setBuyer] = useState(t.buyer_id ?? '')
  const [amount, setAmount] = useState('')
  const [currency, setCurrency] = useState<Currency>(board.settings?.currency ?? 'CRC')
  const team = board.role === 'team'
  const waiting = board.needed.filter(n => n.trip_id === t.id)
  const got = (board.bought ?? []).filter(b => b.trip_id === t.id)
  const slips = (board.receipts ?? []).filter(r => r.trip_id === t.id)
  const unpriced = got.filter(b => b.cost === null && !b.receipt_id).length
  const spent = spending(got, slips)
  // Only once an admin turned sending on (Sending.tsx)
  const reachable = board.settings?.send_lists && board.buyers?.find(b => b.id === t.buyer_id)?.phone
  const price = readAmount(amount)
  const skipped = t.status === 'skipped'
  return (
    <article className={`shop-card${skipped ? ' shop-card--off' : ''}`}>
      <h3>{t.name} {skipped && <Result tone="neutral">Skipped</Result>}{t.status === 'done' && <Result tone="good">Done</Result>}{t.guess && !skipped && t.status === 'planned' && <Result tone="attention" icon={null}>First guess</Result>}</h3>
      <p>{tripWhen(t, board.today)}</p>
      <small>
        {[t.buyer ?? (t.kind !== 'delivery' ? 'nobody shops yet' : ''), waiting.length ? `${plural(waiting.length, 'thing')} to get` : '', got.length ? `${plural(got.length, 'thing')} bought` : '',
          board.settings && spent.length ? fmtMoney(total(spent), board.settings) : '', unpriced ? `${unpriced} without a price` : '', t.sent_at ? `list sent ${fmtDate(t.sent_at, 'dayTime', { timeZone: 'America/Costa_Rica' })}` : ''].filter(Boolean).join(' · ') || 'Nothing on it yet'}
      </small>
      {slips.length > 0 && <ul className="shop-slips">{slips.map(r => <li key={r.id}>Receipt {fmt(r.amount, r.currency)} <Button size="sm" variant="quiet" disabled={busy} onClick={() => act({ action: 'receipt', id: r.id })}>Remove</Button></li>)}</ul>}
      {open === 'move' && (
        <form className="shop-form" onSubmit={async e => { e.preventDefault(); if (await act({ action: 'trip', id: t.id, on_date: date, from_time: from, to_time: to, buyer_id: buyer })) setOpen(null) }}>
          <label>Day <input type="date" required min={board.today} value={date} onChange={e => setDate(e.target.value)} /></label>
          <label>From <input type="time" required value={from} onChange={e => setFrom(e.target.value)} /></label>
          <label>To <input type="time" required value={to} onChange={e => setTo(e.target.value)} /></label>
          <label>Who <BuyerPick board={board} value={buyer} onChange={setBuyer} /></label>
          <div className="shop-acts"><Button size="sm" type="submit" disabled={busy || to <= from}>Save this date</Button><Button size="sm" variant="secondary" onClick={() => setOpen(null)}>Cancel</Button></div>
        </form>
      )}
      {open === 'receipt' && (
        <form className="shop-form" onSubmit={async e => { e.preventDefault(); if (price !== null && await act({ action: 'receipt', trip_id: t.id, amount: price, currency })) { setOpen(null); setAmount('') } }}>
          <MoneyInput amount={amount} currency={currency} onAmount={setAmount} onCurrency={setCurrency} label="Total on the receipt" />
          <div className="shop-acts"><Button size="sm" type="submit" disabled={busy || price === null}>Save</Button><Button size="sm" variant="secondary" onClick={() => setOpen(null)}>Cancel</Button></div>
        </form>
      )}
      {team && !open && (
        <div className="shop-acts">
          {t.status === 'planned' && waiting.length > 0 && reachable && t.on_date >= board.today && <Button size="sm" variant="secondary" disabled={busy} onClick={() => { if (confirm(`Send ${plural(waiting.length, 'thing')} to ${t.buyer} on WhatsApp now?`)) void act({ action: 'send', id: t.id }) }}>{t.sent_at ? 'Send the list again' : 'Send the list'}</Button>}
          {!skipped && t.on_date <= board.today && <Button size="sm" variant="secondary" onClick={() => setOpen('receipt')}>Add a receipt</Button>}
          {t.status === 'planned' && t.on_date <= board.today && <Button size="sm" variant="secondary" disabled={busy} onClick={() => act({ action: 'trip', id: t.id, status: 'done' })}>It happened</Button>}
          {t.status === 'planned' && t.on_date >= board.today && <Button size="sm" variant="quiet" onClick={() => setOpen('move')}>Change</Button>}
          {t.status === 'planned' && <Button size="sm" variant="quiet" disabled={busy} onClick={() => act({ action: 'trip', id: t.id, status: 'skipped' })}>Skip</Button>}
          {t.status !== 'planned' && <Button size="sm" variant="quiet" disabled={busy} onClick={() => act({ action: 'trip', id: t.id, status: 'planned' })}>{skipped ? 'Bring it back' : 'Not done yet'}</Button>}
        </div>
      )}
      {error && <p className="shop-error" role="alert">{error}</p>}
    </article>
  )
}

function BuyerPick({ board, value, onChange }: { board: Board; value: string; onChange: (v: string) => void }) {
  return <select value={value} onChange={e => onChange(e.target.value)}><option value="">Nobody yet</option>{(board.buyers ?? []).map(b => <option key={b.id} value={b.id}>{b.name}</option>)}</select>
}

function DayForm({ day, once, board, act, busy, onClose }: { day?: Day; once?: boolean; board: Board; act: Act; busy: boolean; onClose: () => void }) {
  const [f, setF] = useState({ name: day?.name ?? '', kind: day?.kind ?? 'delivery', weekdays: day?.weekdays ?? [], on_date: board.today, from_time: day?.from_time ?? '09:00', to_time: day?.to_time ?? '12:00', closes_hours: day?.closes_hours ?? 12, buyer_id: day?.buyer_id ?? '', categories: day?.categories ?? [], note: day?.note ?? '' })
  const set = (x: Partial<typeof f>) => setF(v => ({ ...v, ...x }))
  const flip = <T,>(xs: T[], x: T) => (xs.includes(x) ? xs.filter(y => y !== x) : [...xs, x])
  const ready = f.name.trim() && f.to_time > f.from_time && (once || f.weekdays.length > 0)
  return (
    <form className="shop-card shop-form" onSubmit={async e => { e.preventDefault(); if (await act({ action: once ? 'trip_new' : 'day', id: day?.id, ...f })) onClose() }}>
      <label>Name <input required maxLength={80} placeholder="Vegetables, gas, hardware…" value={f.name} onChange={e => set({ name: e.target.value })} /></label>
      <label>How <select value={f.kind} onChange={e => set({ kind: e.target.value as Day['kind'] })}><option value="delivery">It’s delivered to us</option><option value="run">Someone goes shopping</option></select></label>
      {once ? <label>Day <input type="date" required min={board.today} value={f.on_date} onChange={e => set({ on_date: e.target.value })} /></label>
        : <fieldset><legend>Days</legend>{WEEKDAYS.map(([n, w]) => <label key={n}><input type="checkbox" checked={f.weekdays.includes(n)} onChange={() => set({ weekdays: flip(f.weekdays, n) })} /> {w}</label>)}</fieldset>}
      <label>From <input type="time" required value={f.from_time} onChange={e => set({ from_time: e.target.value })} /></label>
      <label>To <input type="time" required value={f.to_time} onChange={e => set({ to_time: e.target.value })} /></label>
      <label>List closes, hours before <input type="number" min={0} max={168} value={f.closes_hours} onChange={e => set({ closes_hours: Number(e.target.value) })} /></label>
      <label>Who shops <BuyerPick board={board} value={f.buyer_id} onChange={buyer_id => set({ buyer_id })} /></label>
      <fieldset><legend>Brings (none ticked: everything)</legend>{CATEGORIES.map(c => <label key={c.key}><input type="checkbox" checked={f.categories.includes(c.key)} onChange={() => set({ categories: flip(f.categories, c.key) })} /> {c.label}</label>)}</fieldset>
      <label>Note <input maxLength={500} placeholder="Supplier, where to unload…" value={f.note} onChange={e => set({ note: e.target.value })} /></label>
      <div className="shop-acts">
        <Button size="sm" type="submit" disabled={busy || !ready}>Save</Button>
        <Button size="sm" variant="secondary" onClick={onClose}>Cancel</Button>
        {day && <Button size="sm" variant="quiet" disabled={busy} onClick={async () => { if (await act({ action: 'day_stop', id: day.id })) onClose() }}>Stop this day</Button>}
      </div>
    </form>
  )
}

/** Who shops, with the number they answer from. Admins change it */
function Buyers({ board, act, busy }: { board: Board; act: Act; busy: boolean }) {
  const [edit, setEdit] = useState<Partial<Buyer> | null>(null)
  const s = board.settings
  const [rate, setRate] = useState(String(s?.crc_per_usd ?? ''))
  if (!s) return null
  return (
    <>
      <SectionHead title="Who shops" />
      <div className="shop-cards">
        {(board.buyers ?? []).map(b => edit?.id === b.id ? null : (
          <article key={b.id} className="shop-card">
            <h3>{b.name} {!b.phone && <Result tone="bad" icon={null}>No WhatsApp number</Result>}</h3>
            <small>{b.phone ? `+${b.phone} · ` : ''}{b.language === 'es' ? 'Spanish' : 'English'}. {b.phone ? 'What they write to our WhatsApp number about shopping lands on the list.' : 'Add the number so they can answer on WhatsApp.'}</small>
            {board.admin && <div className="shop-acts"><Button size="sm" variant="secondary" onClick={() => setEdit(b)}>Change</Button></div>}
          </article>
        ))}
        {edit && (
          <form className="shop-card shop-form" onSubmit={async e => { e.preventDefault(); if (await act({ action: 'buyer', ...edit })) setEdit(null) }}>
            <label>Name <input required maxLength={60} value={edit.name ?? ''} onChange={e => setEdit({ ...edit, name: e.target.value })} /></label>
            <label>WhatsApp number <input inputMode="tel" placeholder="+506 8888 7777" value={edit.phone ?? ''} onChange={e => setEdit({ ...edit, phone: e.target.value })} /></label>
            <label>Language <select value={edit.language ?? 'es'} onChange={e => setEdit({ ...edit, language: e.target.value as Buyer['language'] })}><option value="es">Spanish</option><option value="en">English</option></select></label>
            <div className="shop-acts"><Button size="sm" type="submit" disabled={busy}>Save</Button><Button size="sm" variant="secondary" onClick={() => setEdit(null)}>Cancel</Button>
              {edit.id && <Button size="sm" variant="quiet" disabled={busy} onClick={async () => { if (await act({ action: 'buyer', id: edit.id, stop: true })) setEdit(null) }}>Doesn’t shop any more</Button>}</div>
          </form>
        )}
      </div>
      {board.admin && (
        <div className="shop-settings">
          {!edit && <Button size="sm" variant="secondary" icon="plus" onClick={() => setEdit({ language: 'es' })}>Add someone</Button>}
          <Sending board={board} act={act} busy={busy} />
          <label>Prices are usually in <select value={s.currency} disabled={busy} onChange={e => act({ action: 'settings', currency: e.target.value })}><option value="CRC">colones</option><option value="USD">dollars</option></select></label>
          <label>Colones for a dollar <input className="shop-short" inputMode="decimal" placeholder="empty: shown apart" value={rate} onChange={e => setRate(e.target.value)} onBlur={() => { const n = rate.trim() ? readAmount(rate) : null; if ((n ?? null) !== s.crc_per_usd && (n !== null || !rate.trim())) void act({ action: 'settings', crc_per_usd: n === null ? '' : n }) }} /></label>
        </div>
      )}
    </>
  )
}
