'use client'
import { useMemo, useState } from 'react'
import { Button, Chip, ChipRow, EmptyState, Result, SectionHead } from '@/core/components/v4'
import { fmtDate, plural } from '@/core/lib/format'
import { addDays, by, CATEGORIES, catLabel, daysBetween, fmt, fmtMoney, foodPerDay, priced, products, readAmount, regular, spending, toCsv, total, weeks, weight, type Board, type Bought, type Currency, type Money, type Product } from './ops'
import { MoneyInput, useAct } from './ShoppingPage'

const PERIODS = [[30, '30 days'], [90, '3 months'], [365, 'A year']] as const

/** What was spent: by week, kind, project and thing, and what food costs a person a day */
export function Costs({ board }: { board: Board }) {
  const [days, setDays] = useState(30)
  const [only, setOnly] = useState(false)
  const s = board.settings!
  const all = useMemo(() => spending(board.bought ?? [], board.receipts ?? []), [board])
  const from = addDays(board.today, -days)
  const now = all.filter(x => x.on > from)
  const things = (board.bought ?? []).filter(b => b.bought_on > from)
  const missing = things.filter(b => !priced(b))
  const food = foodPerDay(all, board.heads ?? [], from, board.today)
  const project = new Map(board.projects.map(p => [p.id, p.name]))
  const download = () => {
    const a = document.createElement('a')
    a.href = URL.createObjectURL(new Blob([toCsv(board)], { type: 'text/csv' })); a.download = `shopping-${board.today}.csv`; a.click()
    URL.revokeObjectURL(a.href)
  }
  if (!(board.bought ?? []).length && !(board.receipts ?? []).length) return <EmptyState icon="cart" title="No purchases yet" text="Tick things on the list as bought, with what they cost. Spending by week, kind and project shows here, and what food costs a person a day." />
  return (
    <>
      <div className="shop-head"><ChipRow>{PERIODS.map(([n, l]) => <Chip key={n} on={days === n} onClick={() => setDays(n)}>{l}</Chip>)}</ChipRow><Button size="sm" variant="secondary" onClick={download}>Download (CSV)</Button></div>
      <div className="shop-kpis">
        <div><small>Spent</small><b>{fmtMoney(total(now), s)}</b><span>{plural(things.length, 'thing')} bought</span></div>
        <div><small>Food, a person a day</small><b>{food ? fmtMoney(food.amount, s) : '—'}</b><span>{food ? `over ${plural(food.days, 'day')}, ${Math.round(food.people / food.days)} people a day` : 'after a week of prices'}</span></div>
        <button onClick={() => setOnly(o => !o)} aria-pressed={only} disabled={!missing.length}><small>Without a price</small><b className={missing.length ? 'shop-bad' : ''}>{missing.length}</b><span>{missing.length ? (only ? 'showing only these' : 'show them') : 'every price is known'}</span></button>
      </div>
      <div className="shop-two">
        <Bars title="By week" rows={weeks(all, board.today).map(w => ({ label: fmtDate(w.week), amount: w.amount }))} board={board} />
        <Bars title="By kind" rows={by(now, x => x.category).sort((a, b) => weight(b.amount, s) - weight(a.amount, s)).map(x => ({ label: catLabel(x.key), amount: x.amount }))} board={board} />
        {now.some(x => x.project) && <Bars title="By project" rows={by(now, x => x.project).sort((a, b) => weight(b.amount, s) - weight(a.amount, s)).map(x => ({ label: project.get(x.key) ?? 'A finished project', amount: x.amount }))} board={board} />}
      </div>
      <SectionHead title="Everything bought" />
      <div className="shop-rows">{(only ? missing : things).slice(0, 300).map(b => <BoughtRow key={b.id} b={b} board={board} />)}</div>
    </>
  )
}

function Bars({ title, rows, board }: { title: string; rows: { label: string; amount: Money }[]; board: Board }) {
  const s = board.settings!
  const most = Math.max(1, ...rows.map(r => weight(r.amount, s)))
  return (
    <section className="shop-card">
      <h3>{title}</h3>
      <dl className="shop-bars">{rows.map(r => <div key={r.label}><dt>{r.label}</dt><dd><span style={{ width: `${(weight(r.amount, s) / most) * 100}%` }} /></dd><dd className="shop-num">{fmtMoney(r.amount, s)}</dd></div>)}</dl>
    </section>
  )
}

function BoughtRow({ b, board }: { b: Bought; board: Board }) {
  const { act, busy, error } = useAct()
  const [open, setOpen] = useState(false)
  const [amount, setAmount] = useState(b.cost === null ? '' : String(b.cost))
  const [currency, setCurrency] = useState<Currency>(b.currency ?? board.settings!.currency)
  const price = readAmount(amount)
  return (
    <div className="shop-row">
      <span><b>{b.name}</b>{b.qty && <span className="shop-qty">{b.qty}</span>}<small>{[fmtDate(b.bought_on, 'weekday'), catLabel(b.category), b.bought_name && `by ${b.bought_name}`, board.projects.find(p => p.id === b.initiative_id)?.name].filter(Boolean).join(' · ')}</small></span>
      {open ? (
        <form className="shop-acts" onSubmit={async e => { e.preventDefault(); if (await act({ action: 'price', id: b.id, amount: price ?? '', currency })) setOpen(false) }}>
          <MoneyInput amount={amount} currency={currency} onAmount={setAmount} onCurrency={setCurrency} label="Price" />
          <Button size="sm" type="submit" disabled={busy || (!!amount.trim() && price === null)}>Save</Button>
          <Button size="sm" variant="quiet" disabled={busy} onClick={() => act({ action: 'not_bought', ids: [b.id] })}>Not bought after all</Button>
          <Button size="sm" variant="quiet" onClick={() => setOpen(false)}>Cancel</Button>
        </form>
      ) : <button className="shop-price" onClick={() => setOpen(true)} aria-label={`Change the price of ${b.name}`}>{b.cost !== null && b.currency ? fmt(b.cost, b.currency) : b.receipt_id ? 'On a receipt' : <Result tone="bad" icon={null}>Add a price</Result>}</button>}
      {error && <p className="shop-error" role="alert">{error}</p>}
    </div>
  )
}

/** What was bought and isn't used up yet, how long things last, and what is about to run out */
export function Stock({ board }: { board: Board }) {
  const all = useMemo(() => products(board.bought ?? [], board.needed, board.today), [board])
  const low = all.filter(p => p.low && regular(p))
  const here = all.filter(p => p.here.length)
  if (!all.length) return <EmptyState icon="box" title="Nothing yet" text="What was bought shows here until someone says it’s used up. That’s how the portal learns how long things last." />
  const p = { board }
  return (
    <>
      {low.length > 0 && <><SectionHead title="Probably running out" /><div className="shop-rows">{low.map(x => <ProductRow key={x.key} p={x} {...p} />)}</div></>}
      {CATEGORIES.map(c => {
        const xs = here.filter(x => x.category === c.key)
        return xs.length ? <section key={c.key}><SectionHead title={c.label} /><div className="shop-rows">{xs.map(x => <ProductRow key={x.key} p={x} {...p} />)}</div></section> : null
      })}
    </>
  )
}

function ProductRow({ p, board }: { p: Product; board: Board }) {
  const { act, busy, error } = useAct()
  const wanted = board.needed.some(n => n.name.trim().toLowerCase() === p.name.trim().toLowerCase())
  const ago = daysBetween(p.last, board.today)
  return (
    <div className="shop-row">
      <span><b>{p.name}</b>{p.qty && <span className="shop-qty">{p.qty}</span>}<small>{[`bought ${ago === 0 ? 'today' : ago === 1 ? 'yesterday' : `${ago} days ago`}`, p.lasts !== null ? `lasts about ${plural(p.lasts, 'day')}` : p.every !== null ? `bought every ${plural(p.every, 'day')}` : '', p.price && `last price ${fmt(p.price.amount, p.price.currency)}`].filter(Boolean).join(' · ')}</small></span>
      <span className="shop-acts">
        {p.here.length > 0 && <Button size="sm" variant="secondary" disabled={busy} onClick={() => act({ action: 'used_up', ids: p.here.map(h => h.id) })}>Used up</Button>}
        {wanted ? <Result tone="good">On the list</Result> : <Button size="sm" variant="quiet" disabled={busy} onClick={() => act({ action: 'add', name: p.name, qty: p.qty ?? '', category: p.category })}>Buy again</Button>}
      </span>
      {error && <p className="shop-error" role="alert">{error}</p>}
    </div>
  )
}
