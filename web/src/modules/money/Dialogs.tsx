'use client'

import { useState } from 'react'
import type { SupabaseClient } from '@supabase/supabase-js'
import { ModalShell } from '@/core/components/ModalShell'
import { Button } from '@/core/components/v4'
import { fmtDate } from '@/core/lib/format'
import { createClient } from '@/core/lib/supabase/client'
import { readAmount } from '@/modules/shopping/ops'
import { addMonths, cash, monthOf, pickable, type Dir, type Item, type Repeat } from './lib'

/** What the page opens: a new amount, one that is there, the target, the rate, or the day a payment came in */
export type Open = { kind: 'entry'; dir: Dir; on: string; monthly?: boolean } | { kind: 'edit'; row: Edit } | { kind: 'target'; month: string; amount: number | null } | { kind: 'rate'; rate: number | null } | { kind: 'day'; item: Item }
export interface Edit { id: string; dir: Dir; what: string; category: string; amount: number; currency: string; on_date: string; monthly: boolean; until: string | null; note: string | null }
export const editOf = (r: Repeat): Edit => ({ ...r, monthly: true })

type Act = (p: Record<string, unknown>) => Promise<boolean>
/** Saves through the database's own rules; the words of an error are for people */
function useAct(): [Act, boolean, string, (e: string) => void] {
  const [busy, setBusy] = useState(false), [error, setError] = useState('')
  const act: Act = async p => {
    setBusy(true); setError('')
    const { error: e } = await (createClient() as unknown as SupabaseClient).rpc('money_act', { p })
    setBusy(false)
    if (e) setError(e.code === 'P0001' || e.code === '42501' ? e.message : 'Something in there isn’t right. Check it and try again.')
    return !e
  }
  return [act, busy, error, setError]
}
const Oops = ({ text }: { text: string }) => text ? <p className="v4-error-box" role="alert">{text}</p> : null
const shown = (n: number | null) => (n === null ? '' : String(n))

export default function Dialogs({ open, today, onClose }: { open: Open; today: string; onClose: (changed: boolean) => void }) {
  if (open.kind === 'target') return <TargetBox month={open.month} amount={open.amount} onClose={onClose} />
  if (open.kind === 'rate') return <RateBox rate={open.rate} onClose={onClose} />
  if (open.kind === 'day') return <DayBox item={open.item} today={today} onClose={onClose} />
  return <EntryBox open={open} today={today} onClose={onClose} />
}

function EntryBox({ open, today, onClose }: { open: Extract<Open, { kind: 'entry' | 'edit' }>; today: string; onClose: (changed: boolean) => void }) {
  const was = open.kind === 'edit' ? open.row : null
  const [v, setV] = useState(() => ({ dir: was?.dir ?? (open as { dir: Dir }).dir, what: was?.what ?? '', category: was?.category ?? '', amount: shown(was?.amount ?? null), currency: was?.currency ?? 'USD', on_date: was?.on_date ?? (open as { on: string }).on, monthly: was?.monthly ?? (open.kind === 'entry' && !!open.monthly), until: was?.until ?? '', note: was?.note ?? '' }))
  const [act, busy, error, setError] = useAct(), [sure, setSure] = useState(false)
  const set = (p: Partial<typeof v>) => setV({ ...v, ...p })
  const out = v.dir === 'out'
  const save = async (e: React.FormEvent) => {
    e.preventDefault()
    const amount = readAmount(v.amount)
    if (amount === null) { setError('Write the amount as a number, like 250.'); return }
    if (v.monthly && v.until && v.until < v.on_date) { setError('The last day is before the first one.'); return }
    if (await act({ action: 'save', id: was?.id, ...v, amount })) onClose(true)
  }
  return (
    <ModalShell title={was ? was.what : out ? 'Money out' : 'Money in'} onClose={() => onClose(false)} maxWidth={520}>
      <form className="v4-form v4-modal" onSubmit={save}>
        <label className="v4-field"><span>What it is</span><input className="v4-input" autoFocus={!was} required maxLength={120} value={v.what} onChange={e => set({ what: e.target.value })} placeholder={out ? 'Internet' : 'Deposit for a retreat'} /></label>
        <div className="mny-pair">
          <label className="v4-field"><span>Amount</span><input className="v4-input" required inputMode="decimal" value={v.amount} onChange={e => set({ amount: e.target.value })} placeholder="0" /></label>
          <label className="v4-field"><span>In</span><select className="v4-input" value={v.currency} onChange={e => set({ currency: e.target.value })}><option value="USD">Dollars ($)</option><option value="CRC">Colones (₡)</option></select></label>
        </div>
        <label className="v4-field"><span>Kind</span><select className="v4-input" required value={v.category} onChange={e => set({ category: e.target.value })}><option value="" disabled>Pick one</option>{pickable(v.dir).map(c => <option key={c.key} value={c.key}>{c.label}</option>)}</select></label>
        {out && v.category === 'food' && <p className="mny-hint">What has its price on the Shopping page is counted already. Put only the rest here.</p>}
        {!out && v.category === 'stays' && <p className="mny-hint">Payments recorded on someone’s stay are counted already. Put only the rest here.</p>}
        <label className="mny-check"><input type="checkbox" checked={v.monthly} onChange={e => set({ monthly: e.target.checked })} />Every month</label>
        <div className="mny-pair">
          <label className="v4-field"><span>{v.monthly ? 'First time' : v.on_date > today ? 'Expected on' : 'Day'}</span><input className="v4-input" type="date" required value={v.on_date} onChange={e => set({ on_date: e.target.value })} /></label>
          {v.monthly && <label className="v4-field"><span>Last day <small>optional</small></span><input className="v4-input" type="date" min={v.on_date} value={v.until} onChange={e => set({ until: e.target.value })} /></label>}
        </div>
        {was?.monthly && <p className="mny-hint">A new amount here changes the months before too. If the price changed, put a last day here and add the new price as its own.</p>}
        <label className="v4-field"><span>Note <small>optional</small></span><input className="v4-input" maxLength={500} value={v.note} onChange={e => set({ note: e.target.value })} /></label>
        <Oops text={error} />
        <div className="v4-modal__foot">
          {was && (sure
            ? <Button type="button" variant="danger" className="v4-modal__left" disabled={busy} onClick={async () => { if (await act({ action: 'remove', id: was.id })) onClose(true) }}>{was.monthly ? 'Yes, take out every month' : 'Yes, take it out'}</Button>
            : <Button type="button" variant="quiet" className="v4-modal__left" onClick={() => setSure(true)}>Take it out</Button>)}
          <Button type="submit" disabled={busy}>{busy ? 'Saving…' : 'Save'}</Button>
        </div>
      </form>
    </ModalShell>
  )
}

function TargetBox({ month, amount, onClose }: { month: string; amount: number | null; onClose: (changed: boolean) => void }) {
  const [from, setFrom] = useState(month), [value, setValue] = useState(shown(amount)), [act, busy, error, setError] = useAct()
  const save = async (e: React.FormEvent) => {
    e.preventDefault()
    const n = value.trim() ? readAmount(value) : null
    if (value.trim() && n === null) { setError('Write the amount as a number, like 5000.'); return }
    if (await act({ action: 'target', month: from, amount: n ?? '' })) onClose(true)
  }
  const first = addMonths(month, -3)
  return (
    <ModalShell title="Monthly target" onClose={() => onClose(false)} maxWidth={440}>
      <form className="v4-form v4-modal" onSubmit={save}>
        <label className="v4-field"><span>Money in each month, in dollars</span><input className="v4-input" autoFocus inputMode="decimal" value={value} onChange={e => setValue(e.target.value)} placeholder="Empty: no target" /></label>
        <label className="v4-field"><span>From</span><select className="v4-input" value={from} onChange={e => setFrom(e.target.value)}>{Array.from({ length: 15 }, (_, i) => addMonths(first, i)).map(m => <option key={m} value={m}>{fmtDate(m, 'monthLongYear')}</option>)}</select></label>
        <p className="mny-hint">It counts from that month until the next target. Set a few to build up step by step.</p>
        <Oops text={error} />
        <div className="v4-modal__foot"><Button type="submit" disabled={busy}>{busy ? 'Saving…' : 'Save'}</Button></div>
      </form>
    </ModalShell>
  )
}

function RateBox({ rate, onClose }: { rate: number | null; onClose: (changed: boolean) => void }) {
  const [value, setValue] = useState(shown(rate)), [act, busy, error, setError] = useAct()
  const save = async (e: React.FormEvent) => {
    e.preventDefault()
    const n = value.trim() ? readAmount(value) : null
    if (value.trim() && n === null) { setError('Write it as a number, like 500.'); return }
    if (await act({ action: 'rate', amount: n ?? '' })) onClose(true)
  }
  return (
    <ModalShell title="Colones for a dollar" onClose={() => onClose(false)} maxWidth={440}>
      <form className="v4-form v4-modal" onSubmit={save}>
        <label className="v4-field"><span>One dollar is how many colones</span><input className="v4-input" autoFocus inputMode="decimal" value={value} onChange={e => setValue(e.target.value)} placeholder="Empty: colones are shown apart" /></label>
        <p className="mny-hint">One rate for every month, so sums with colones in them are close, not exact. The Shopping page uses the same one.</p>
        <Oops text={error} />
        <div className="v4-modal__foot"><Button type="submit" disabled={busy}>{busy ? 'Saving…' : 'Save'}</Button></div>
      </form>
    </ModalShell>
  )
}

function DayBox({ item, today, onClose }: { item: Item; today: string; onClose: (changed: boolean) => void }) {
  const [on, setOn] = useState(item.on), [act, busy, error] = useAct()
  return (
    <ModalShell title="When did it come in?" onClose={() => onClose(false)} maxWidth={440}>
      <form className="v4-form v4-modal" onSubmit={async e => { e.preventDefault(); if (await act({ action: 'paid_on', id: item.id, on })) onClose(true) }}>
        <p className="mny-hint"><b translate="no">{item.what}</b> <span>paid {cash(item.amount, item.currency)}.</span>{item.dayUnsure && <span> Only the day it was written down is known, so it may belong in an earlier month.</span>}</p>
        <label className="v4-field"><span>The day the money came in</span><input className="v4-input" type="date" required max={today} min={addMonths(monthOf(today), -24)} value={on} onChange={e => setOn(e.target.value)} /></label>
        <Oops text={error} />
        <div className="v4-modal__foot">{item.stay && <Button variant="quiet" className="v4-modal__left" href={`/admin/stays/${item.stay}`}>Open the stay</Button>}<Button type="submit" disabled={busy}>{busy ? 'Saving…' : 'Save'}</Button></div>
      </form>
    </ModalShell>
  )
}
