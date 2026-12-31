'use client'
import { useState } from 'react'
import { Button, EmptyState, Result } from '@/core/components/v4'
import { fmtDate } from '@/core/lib/format'
import { readAmount, type Board, type Currency } from './ops'
import { findPrices, byWhat, KINDS, PER, perLabel, priceWords, savesWords, type DriverPrice, type Kind, type Per, type Trip } from './driver.ts'
import { MoneyInput, useAct } from './ShoppingPage'

/** What the driver charges: look it up, ask for one that's missing; the team fills in and changes prices */
export default function Driver({ board, prices }: { board: Board; prices: DriverPrice[] }) {
  const team = board.role === 'team'
  const [text, setText] = useState('')
  const [kind, setKind] = useState<Kind>('trip')
  const [edit, setEdit] = useState<string | null>(null)
  const { act, busy, error } = useAct()
  const found = findPrices(prices, text)
  const what = text.trim()
  const usual = prices.find(p => p.driver)?.driver ?? ''
  const known = prices.some(p => p.what.toLowerCase() === what.toLowerCase())

  return (
    <>
      <p className="shop-intro">What our driver charges for trips, going to the shop and fetching things. If something isn’t here, ask for its price and the team finds out.</p>
      <form className="shop-add" onSubmit={async e => { e.preventDefault(); if (what && !known && await act({ action: 'driver_ask', what, kind })) setText('') }}>
        <div className="shop-add__row"><input type="search" aria-label="Where to, or what to fetch?" placeholder="Where to, or what to fetch?" value={text} maxLength={120} onChange={e => setText(e.target.value)} /></div>
        {what && !known && (
          <div className="shop-add__more">
            <label>Kind <select value={kind} onChange={e => setKind(e.target.value as Kind)}>{KINDS.map(k => <option key={k.key} value={k.key}>{k.one}</option>)}</select></label>
            <Button size="sm" type="submit" disabled={busy}>Ask for this price</Button>
            {team && <Button size="sm" variant="secondary" onClick={() => setEdit('new')}>I know the price</Button>}
          </div>
        )}
        {error && <p className="shop-error" role="alert">{error}</p>}
      </form>
      {edit === 'new' && <div className="shop-rows"><PriceForm board={board} what={what} kind={kind} driver={usual} onClose={saved => { setEdit(null); if (saved) setText('') }} /></div>}
      {!found.length && <EmptyState icon="cart" title={prices.length ? 'Nothing like that yet' : 'No prices yet'} text="Write the trip or errand above and ask for its price." />}
      {KINDS.map(k => {
        const rows = byWhat(prices.filter(p => p.kind === k.key && found.some(f => f.what === p.what)))
        return rows.length > 0 && (
          <section key={k.key} className="shop-group">
            <header><h2>{k.label}</h2></header>
            <ul>{rows.map(t => <li key={t.key}><TripRow t={t} board={board} usual={usual} edit={edit} setEdit={setEdit} /></li>)}</ul>
          </section>
        )
      })}
    </>
  )
}

function TripRow({ t, board, usual, edit, setEdit }: { t: Trip; board: Board; usual: string; edit: string | null; setEdit: (id: string | null) => void }) {
  const { act, busy, error } = useAct()
  const team = board.role === 'team'
  const first = t.prices[0], open = t.prices.length === 1 && first.amount === null, add = `add ${t.key}`
  return (
    <div className="driver-trip">
      <b translate="no">{t.what}</b>
      <small>{t.driver && <span translate="no">{t.driver}</span>}{open && first.asked_name && <>{t.driver && ' · '}asked by {first.asked_name}</>}</small>
      {t.prices.map(p => edit === p.id ? <PriceForm key={p.id} board={board} row={p} driver={usual} onClose={() => setEdit(null)} /> : (
        <div key={p.id} className="shop-row">
          <span>
            {p.amount === null ? <Result tone="attention" icon={null}>Price not known yet</Result> : <span className="shop-num"><b>{priceWords(p)}</b>{p.per && <> {perLabel(p.per)}</>}</span>}
            {p.option && <small translate="no">{p.option}</small>}
            {savesWords(p) && <small>{savesWords(p)} less than two single trips</small>}
            {p.note && <small translate="no">{p.note}</small>}
            {p.priced_on && <small>price from {fmtDate(p.priced_on, 'day')}</small>}
          </span>
          {team && <Button size="sm" variant="secondary" onClick={() => setEdit(p.id)}>{p.amount === null ? 'Fill in' : 'Change'}</Button>}
          {!team && p.mine && p.amount === null && <Button size="sm" variant="quiet" disabled={busy} onClick={() => act({ action: 'driver_remove', id: p.id })}>Not needed any more</Button>}
        </div>
      ))}
      {error && <small className="shop-bad" role="alert">{error}</small>}
      {edit === add ? <PriceForm board={board} what={t.what} kind={t.kind} driver={t.driver ?? ''} money={first.currency} fixed onClose={() => setEdit(null)} />
        : team && !open && <Button size="sm" variant="quiet" onClick={() => setEdit(add)}>Add another price</Button>}
    </div>
  )
}

function PriceForm({ board, row, what: firstWhat = '', kind: firstKind = 'trip', driver: firstDriver = '', money, fixed, onClose }: { board: Board; row?: DriverPrice; what?: string; kind?: Kind; driver?: string; money?: Currency | null; fixed?: boolean; onClose: (saved: boolean) => void }) {
  const { act, busy, error } = useAct()
  const [what, setWhat] = useState(row?.what ?? firstWhat)
  const [kind, setKind] = useState<Kind>(row?.kind ?? firstKind)
  const [driver, setDriver] = useState(row?.driver ?? firstDriver)
  const [amount, setAmount] = useState(row?.amount ? String(row.amount) : '')
  const [currency, setCurrency] = useState<Currency>(row?.currency ?? money ?? board.settings?.currency ?? 'CRC')
  const [per, setPer] = useState<Per | ''>(row?.per ?? '')
  const [option, setOption] = useState(row?.option ?? '')
  const [note, setNote] = useState(row?.note ?? '')
  const price = readAmount(amount)
  const wrong = !!amount.trim() && price === null
  return (
    <form className="shop-edit" onSubmit={async e => { e.preventDefault(); if (await act({ action: 'driver_save', id: row?.id, what, kind, driver, amount: price, currency, per, option, note })) onClose(true) }}>
      <div className="shop-form">
        {!fixed && <><label>Trip or errand <input required value={what} maxLength={120} onChange={e => setWhat(e.target.value)} /></label>
        <label>Kind <select value={kind} onChange={e => setKind(e.target.value as Kind)}>{KINDS.map(k => <option key={k.key} value={k.key}>{k.one}</option>)}</select></label></>}
        <MoneyInput amount={amount} currency={currency} onAmount={setAmount} onCurrency={setCurrency} label="Price" />
        <label>The price is <select value={per} onChange={e => setPer(e.target.value as Per | '')}><option value="">not said</option>{PER.map(p => <option key={p.key} value={p.key}>{p.label}</option>)}</select></label>
        <label>What’s different <input placeholder="For example, more than 4 people" value={option} maxLength={80} onChange={e => setOption(e.target.value)} /></label>
        {!fixed && <label>Driver <input value={driver} maxLength={60} onChange={e => setDriver(e.target.value)} /></label>}
        <label>Note <input placeholder="For example, waiting time" value={note} maxLength={500} onChange={e => setNote(e.target.value)} /></label>
        <div className="shop-acts">
          <Button size="sm" type="submit" disabled={busy || wrong || !what.trim()}>{wrong ? 'Check the price' : 'Save'}</Button>
          <Button size="sm" variant="secondary" onClick={() => onClose(false)}>Cancel</Button>
          {row && <Button size="sm" variant="quiet" disabled={busy} onClick={async () => { if (confirm('Take this off the list?') && await act({ action: 'driver_remove', id: row.id })) onClose(true) }}>Take off the list</Button>}
        </div>
      </div>
      {error && <p className="shop-error" role="alert">{error}</p>}
    </form>
  )
}
