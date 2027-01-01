'use client'

/**
 * Money (Roux, 1 Jan 2027): what comes in and goes out each month and over the next few, against a target that can go up month by
 * month. What came in, what is agreed or planned, and what nobody knows stay apart, and what isn't known is said.
 */
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useMemo, useState } from 'react'
import { Button, Chip, ChipRow, Icon, PageHeader } from '@/core/components/v4'
import { fmtDate, plural } from '@/core/lib/format'
import { InOut, LeftOver } from './Charts'
import Dialogs, { editOf, type Open } from './Dialogs'
import { addMonths, byKind, cash, catLabel, items, monthOf, months, range, sum, toUsd, usd, VIEWS, type Dir, type Item, type Kind, type Money, type Repeat, type Stay, type StayState, type View } from './lib'
import './money.css'

const LINES_SHOWN = 12

export default function MoneyPage({ money: m }: { money: Money }) {
  const router = useRouter()
  const now = monthOf(m.today)
  const [view, setView] = useState<View>('around'), [picked, setPicked] = useState(now), [whole, setWhole] = useState(false)
  const [open, setOpen] = useState<Open | null>(null), [all, setAll] = useState(false)
  const every = useMemo(() => items(m), [m])
  const [from, to] = range(view, m.today, every), shown = months(m, every, from, to)
  const at = months(m, every, picked, picked)[0], ahead = picked > now
  const inMonth = every.filter(x => x.month === picked), inView = every.filter(x => x.month >= from && x.month <= to)
  const costs = every.some(x => x.dir === 'out'), name = fmtDate(picked, 'monthLongYear')
  const pick = (mo: string) => { setPicked(mo); setAll(false) }
  const look = (v: View) => { setView(v); const [a, b] = range(v, m.today, every); if (picked < a || picked > b) pick(now) }
  const started = at.target ? Math.round((at.in.done / at.target) * 100) : 0, hoped = at.target ? Math.round((sum(at.in) / at.target) * 100) : 0
  const add = (dir: Dir, monthly = false) => setOpen({ kind: 'entry', dir, on: picked === now || monthly ? m.today : picked, monthly })
  const lines = all ? inMonth : inMonth.slice(0, LINES_SHOWN)
  const entry = (id: string) => { const r = m.repeats.find(x => x.kind === 'entry' && x.id === id), l = m.lines.find(x => x.kind === 'entry' && x.id === id)
    setOpen(r ? { kind: 'edit', row: editOf(r) } : l ? { kind: 'edit', row: { ...l, monthly: false, until: null } } : null) }

  return (
    <div className="v4-page v4-page--wide mny">
      <PageHeader title="Money" subtitle="What comes in and goes out each month, and what’s already known for the months ahead. Only admins see this page."
        actions={<><Button variant="secondary" icon="plus" onClick={() => add('in')}>Money in</Button><Button icon="plus" onClick={() => add('out')}>Money out</Button></>} />

      <section aria-labelledby="mny-month">
        <div className="mny-head">
          <h2 id="mny-month">{name}{picked === now && <small> so far</small>}</h2>
          <span className="mny-step"><button type="button" aria-label="The month before" disabled={picked <= addMonths(now, -12)} onClick={() => pick(addMonths(picked, -1))}><Icon name="left" size={18} /></button><button type="button" aria-label="The month after" disabled={picked >= addMonths(now, 11)} onClick={() => pick(addMonths(picked, 1))}><Icon name="right" size={18} /></button></span>
        </div>
        <div className="mny-tiles">
          <div className="v4-card mny-tile"><span>{ahead ? 'Expected in' : 'Came in'}</span><b>{usd(ahead ? sum(at.in) : at.in.done)}</b>{!ahead && at.in.ahead > 0 && <small>{usd(at.in.ahead)} more expected</small>}{ahead && <small>Agreed or planned</small>}</div>
          <div className="v4-card mny-tile"><span>{ahead ? 'Planned out' : 'Went out'}</span><b>{at.out.n ? usd(ahead ? sum(at.out) : at.out.done) : '–'}</b>{at.out.n ? !ahead && at.out.ahead > 0 && <small>{usd(at.out.ahead)} more planned</small> : <small>No costs entered</small>}</div>
          <div className="v4-card mny-tile"><span>{at.in.ahead + at.out.ahead > 0 ? 'Left over, as expected' : 'Left over'}</span><b>{at.left === null ? '–' : usd(at.left)}</b>{at.left === null && <small>Needs the costs</small>}</div>
          <div className="v4-card mny-tile"><span>Target for money in</span><b>{at.target === null ? '–' : usd(at.target)}</b>
            {at.target !== null && <><i className="mny-meter" aria-hidden="true"><i style={{ width: `${Math.min(100, hoped)}%` }} className="is-ahead" /><i style={{ width: `${Math.min(100, started)}%` }} /></i><small>{ahead ? `${hoped}% of it expected` : hoped > started ? `${started}% in, ${hoped}% with what’s expected` : `${started}% in`}</small></>}
            <button type="button" className="mny-turn" onClick={() => setOpen({ kind: 'target', month: picked, amount: at.target })}>{at.target === null ? 'Set a target' : 'Change'}</button></div>
        </div>
        {(at.apart.length > 0 || at.unknown > 0) && <p className="mny-hint">
          {at.apart.map(a => <span key={a.dir + a.currency}>{cash(a.amount, a.currency)} {a.dir === 'in' ? 'in' : 'out'} isn’t added up: there’s no rate for it. </span>)}
          {at.unknown > 0 && <span>The money isn’t known for {plural(at.unknown, 'stay')} starting in {name}. <a href="#mny-missing">See which</a></span>}</p>}
      </section>

      <section aria-labelledby="mny-time">
        <div className="mny-head"><h2 id="mny-time">Month by month</h2></div>
        <div className="mny-views"><ChipRow>{VIEWS.map(v => <Chip key={v.key} on={view === v.key} onClick={() => look(v.key)}>{v.label}</Chip>)}</ChipRow></div>
        <div className="v4-card mny-card"><h3>In and out</h3><InOut key={view} months={shown} today={m.today} picked={picked} pick={pick} /><p className="mny-hint">Press a month to see what’s in it. The months ahead hold only what is agreed or entered, so they fill up as people book.</p></div>
        <div className="v4-card mny-card"><h3>What’s left each month</h3>
          {shown.some(v => v.left !== null) ? <LeftOver key={view} months={shown} picked={picked} pick={pick} />
            : <><p className="mny-hint">This needs what goes out. Start with what’s paid every month, such as rent, pay and internet.</p><div><Button variant="secondary" icon="plus" onClick={() => add('out', true)}>Add a monthly cost</Button></div></>}</div>
      </section>

      <section aria-labelledby="mny-kinds">
        <div className="mny-head"><h2 id="mny-kinds">Where it comes from and goes</h2><button type="button" className="mny-turn" onClick={() => setWhole(!whole)}>{whole ? `Only ${name}` : 'All the months above'}</button></div>
        <div className="mny-two">
          <Kinds title="Money in" rows={byKind(whole ? inView : inMonth, 'in')} dir="in" none={whole ? 'Nothing in these months.' : 'Nothing this month.'} />
          <Kinds title="Money out" rows={byKind(whole ? inView : inMonth, 'out')} dir="out" none={costs ? (whole ? 'Nothing in these months.' : 'Nothing this month.') : 'No costs entered yet.'} />
        </div>
      </section>

      <section aria-labelledby="mny-lines">
        <div className="mny-head"><h2 id="mny-lines">Everything in {name}</h2></div>
        {inMonth.length === 0 ? <p className="mny-hint">Nothing yet.</p> : (
          <div className="v4-card mny-list"><ul>{lines.map(x => <li key={x.key}><Row x={x} onEntry={entry} onDay={item => setOpen({ kind: 'day', item })} /></li>)}</ul>
            {inMonth.length > LINES_SHOWN && <Button variant="quiet" onClick={() => setAll(!all)}>{all ? 'Show fewer' : `Show all ${inMonth.length}`}</Button>}</div>
        )}
      </section>

      <section aria-labelledby="mny-every">
        <div className="mny-head"><h2 id="mny-every">Every month</h2><Button size="sm" variant="secondary" icon="plus" onClick={() => add('out', true)}>Add a monthly cost</Button></div>
        <Repeats rows={m.repeats.filter(r => !r.until || r.until >= m.today)} rate={m.rate} onEntry={entry} />
      </section>

      <Missing m={m} every={every} onRate={() => setOpen({ kind: 'rate', rate: m.rate })} />

      {open && <Dialogs open={open} today={m.today} onClose={changed => { setOpen(null); if (changed) router.refresh() }} />}
    </div>
  )
}

function Kinds({ title, rows, dir, none }: { title: string; rows: Kind[]; dir: Dir; none: string }) {
  const most = Math.max(1, ...rows.map(r => r.done + r.ahead))
  return (
    <div className="v4-card mny-card"><h3>{title}</h3>
      {rows.length === 0 ? <p className="mny-hint">{none}</p> : (
        <ul className={`mny-kinds is-${dir}`}>{rows.map(r => (
          <li key={r.key}><span>{catLabel(r.key)}</span><b>{usd(r.done + r.ahead)}</b>
            <i aria-hidden="true">{r.done > 0 && <i style={{ width: `${(r.done / most) * 100}%` }} />}{r.ahead > 0 && <i className="is-ahead" style={{ width: `${(r.ahead / most) * 100}%` }} />}</i>
            {r.ahead > 0 && <small>{r.done > 0 ? `${usd(r.ahead)} of it still to come` : 'Still to come'}</small>}</li>
        ))}</ul>
      )}
    </div>
  )
}

/** One amount: what was entered here opens to change it, a payment opens its day, a stay its page */
function Row({ x, onEntry, onDay }: { x: Item; onEntry: (id: string) => void; onDay: (x: Item) => void }) {
  const note = x.kind === 'due' ? (x.late ? 'Still to pay, they’re here already' : 'Still to pay, due when they arrive') : x.every === 'month' ? 'Every month' : x.every === 'year' ? 'Every year' : x.kind === 'stay' && x.dayUnsure ? 'Day not sure' : x.state === 'ahead' ? 'Planned' : ''
  const inside = <>
    <span className="mny-row__day">{x.late ? 'Now' : fmtDate(x.on)}</span>
    <span className="mny-row__what"><b>{x.what ? <span translate="no">{x.what}</span> : catLabel(x.category)}</b><small>{x.what && <span>{catLabel(x.category)}</span>}{note && <span>{x.what && ' · '}{note}</span>}{x.note && <span translate="no"> · {x.note}</span>}</small></span>
    <span className={`mny-row__sum${x.state === 'ahead' ? ' is-ahead' : ''}`}><b>{x.dir === 'in' ? '+' : '−'}{cash(x.amount, x.currency)}</b>{x.currency !== 'USD' && <small>{x.usd === null ? 'not added up' : `about ${usd(x.usd)}`}</small>}</span>
  </>
  if (x.kind === 'entry') return <button type="button" className="mny-row" onClick={() => onEntry(x.id)}>{inside}</button>
  if (x.kind === 'stay') return <button type="button" className="mny-row" onClick={() => onDay(x)}>{inside}</button>
  return <Link className="mny-row" prefetch={false} href={x.kind === 'due' ? `/admin/stays/${x.stay}` : x.kind === 'laundry' ? '/laundry' : x.kind === 'shopping' ? '/shopping' : '/admin/accounts'}>{inside}</Link>
}

function Repeats({ rows, rate, onEntry }: { rows: Repeat[]; rate: number | null; onEntry: (id: string) => void }) {
  if (!rows.length) return <div className="v4-card mny-card"><p className="mny-hint">Nothing yet. What’s paid every month is entered once and then counts in every month by itself.</p></div>
  const monthly = (d: Dir) => rows.filter(r => r.dir === d).reduce((s, r) => s + (toUsd(r.amount, r.currency, rate) ?? 0) / (r.every === 'year' ? 12 : 1), 0), i = monthly('in'), o = monthly('out')
  return (
    <div className="v4-card mny-list">
      <p className="mny-hint mny-list__top">{o > 0 && <span>{usd(o)} out a month</span>}{i > 0 && <span>{o > 0 && ', '}{usd(i)} in</span>}{rows.some(r => r.every === 'year') && <span>, yearly ones spread over the year</span>}</p>
      <ul>{rows.map(r => {
        const inside = <><span className="mny-row__what"><b translate="no">{r.what}</b><small><span>{catLabel(r.category)}</span><span>{' · '}{r.every === 'year' ? 'Every year' : 'Every month'}</span>{r.until && <span>{' · '}</span>}{r.until && <span>until {fmtDate(r.until, 'day', { yearIfOther: true })}</span>}</small></span><span className="mny-row__sum"><b>{r.dir === 'in' ? '+' : '−'}{cash(r.amount, r.currency)}</b></span></>
        return <li key={r.kind + r.id}>{r.kind === 'entry' ? <button type="button" className="mny-row is-two" onClick={() => onEntry(r.id)}>{inside}</button> : <Link className="mny-row is-two" prefetch={false} href="/admin/accounts">{inside}</Link>}</li>
      })}</ul>
    </div>
  )
}

const WHY: Record<Exclude<StayState, 'agreed'>, [string, string]> = {
  no_price: ['No agreed total', 'Nobody has said what was agreed. Set the total on the stay and the rest to pay shows here.'],
  unsure: ['Total to confirm', 'There is a total, but nobody has confirmed it or the dates changed since.'],
  elsewhere: ['Money in the team’s sheet', 'Booked before the portal: their payments are only here if someone recorded them.'],
  no_dates: ['No dates yet', 'The total is agreed, but not when they come.'],
  mixed: ['Paid in another currency', 'Part was paid in a different currency than the total, so what’s left can’t be worked out here.'],
}

function Missing({ m, every, onRate }: { m: Money; every: Item[]; onRate: () => void }) {
  const left = m.stays.filter(s => s.state === 'agreed' && s.stage === 'left'), noRate = every.some(x => x.usd === null && x.currency === 'CRC'), other = [...new Set(every.filter(x => x.usd === null && x.currency !== 'CRC').map(x => x.currency))]
  const monthAgo = new Date(Date.parse(`${m.today}T12:00:00Z`) - 30 * 86_400_000).toISOString().slice(0, 10)
  const unsure = every.filter(x => x.kind === 'stay' && x.dayUnsure).length
  return (
    <section aria-labelledby="mny-missing">
      <div className="mny-head"><h2 id="mny-missing">What isn’t in these numbers</h2></div>
      <ul className="v4-card mny-missing">
        {(Object.keys(WHY) as (keyof typeof WHY)[]).map(k => { const xs = m.stays.filter(s => s.state === k); return xs.length > 0 && <Gap key={k} title={WHY[k][0]} n={plural(xs.length, 'stay')} text={WHY[k][1]} stays={xs} /> })}
        {left.length > 0 && <Gap title="Left without paying it all" n={plural(left.length, 'stay')} text="By what was agreed and recorded. It isn’t in what’s expected." stays={left} owed />}
        {m.to_check.claimed > 0 && <Gap title="Said to be paid" n={plural(m.to_check.claimed, 'payment')} text="A guest said they paid and nobody has checked it. It counts once an admin does." href="/admin/people" go="Check them" />}
        {m.to_check.unmatched > 0 && <Gap title="Money with no stay found" n={plural(m.to_check.unmatched, 'payment')} text="It came in through Wise and waits for someone to say whose it is." href="/admin/people" go="Match them" />}
        {m.shopping.bought === 0 && !every.some(x => x.kind === 'shopping' && x.on >= monthAgo) ? <Gap title="Shopping" text="Nothing was marked as bought in the last 30 days. Put the price or the receipt there and it counts here by itself." href="/shopping" go="Open Shopping" />
          : m.shopping.unpriced > 0 && <Gap title="Shopping without a price" n={plural(m.shopping.unpriced, 'thing')} text="Bought in the last 30 days." href="/shopping" go="Open Shopping" />}
        {m.accounts_unpriced > 0 && <Gap title="Accounts without a cost" n={plural(m.accounts_unpriced, 'account')} text="Websites and services nobody has said the price of." href="/admin/accounts" go="Open Accounts" />}
        {unsure > 0 && <Gap title="Payments with only the day they were written down" n={plural(unsure, 'payment')} text="They’re counted, but may belong in an earlier month. Press one in its month’s list to say when it came in." />}
        {other.length > 0 && <Gap title={`Other currencies: ${other.join(', ')}`} text="Shown in the lists, not added up." />}
        <li><Icon name="help" size={20} /><div><b>Colones</b><p>{m.rate ? `Counted at ₡${m.rate.toLocaleString('en')} for a dollar, the same for every month.` : noRate ? 'They’re shown apart until someone says how many colones a dollar is.' : 'No rate is set yet. It’s needed as soon as something is paid in colones.'} <button type="button" className="mny-turn" onClick={onRate}>{m.rate ? 'Change' : 'Set the rate'}</button></p></div></li>
      </ul>
    </section>
  )
}

function Gap({ title, n, text, stays, owed, href, go }: { title: string; n?: string; text: string; stays?: Stay[]; owed?: boolean; href?: string; go?: string }) {
  return (
    <li><Icon name="help" size={20} /><div><b>{title}</b><p>{n && <span>{n}. </span>}{text} {href && <Link href={href} prefetch={false}>{go}</Link>}</p>
      {stays && <details><summary>Show them</summary><ul>{stays.map(s => <li key={s.id}><Link prefetch={false} href={`/admin/stays/${s.id}`} translate="no">{s.who}</Link> <small>{s.check_in ? fmtDate(s.check_in, 'day', { yearIfOther: true }) : ''}{owed && s.owed ? ` · ${cash(s.owed, s.currency)}` : ''}</small></li>)}</ul></details>}</div></li>
  )
}
