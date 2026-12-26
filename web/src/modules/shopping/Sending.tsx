'use client'
import { useCallback, useEffect, useState } from 'react'
import { Button, Result } from '@/core/components/v4'
import { fmtDate, plural } from '@/core/lib/format'
import type { Board } from './ops'
import type { Act } from './ShoppingPage'

/** public.supply_sending(): what would go out, to whom and when */
interface Preview {
  on: boolean; buyers: number; buyer: string | null; buyer_id: string | null; trip: string | null; on_date: string | null; at: string | null; things: number
  message: { sample: boolean; text: string } | null
  failed: { name: string; on_date: string }[]
}

/**
 * The one switch for the list on WhatsApp (admins). Turning it on also sets the shopper on the runs. It shows the next
 * message before anyone turns it on; while it's off nothing goes out, not even by hand.
 */
export default function Sending({ board, act, busy }: { board: Board; act: Act; busy: boolean }) {
  const on = board.settings?.send_lists ?? false
  const [open, setOpen] = useState(false)
  const [buyer, setBuyer] = useState('')
  const [next, setNext] = useState<Preview | null>(null)
  const [error, setError] = useState('')
  const load = useCallback(async (who: string) => {
    const res = await fetch('/api/shopping', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'sending', buyer_id: who }) }).catch(() => null)
    const data = await res?.json().catch(() => null) as (Preview & { error?: string }) | null
    if (!res?.ok || !data) { setError(data?.error ?? 'No connection. Try again.'); return }
    setError(''); setNext(data)
  }, [])
  useEffect(() => { if (open || on) void load(buyer) }, [open, on, buyer, board, load]) // eslint-disable-line react-hooks/set-state-in-effect -- reads from the server, again after every change
  const callable = (board.buyers ?? []).filter(b => b.phone)

  return (
    <article className="shop-card shop-sending">
      <h3>Shopping list on WhatsApp <Result tone={on ? 'good' : 'neutral'} icon={null}>{on ? 'On' : 'Off'}</Result></h3>
      <p>{on ? 'Whoever shops gets the list when it closes, before each run.' : 'When it’s on, whoever shops gets the list when it closes, before each run. While it’s off, no list is sent.'}</p>
      {error && <p className="shop-error" role="alert">{error}</p>}
      {(open || on) && next && (
        <>
          {callable.length > 1 && !on && <label>Who shops <select value={buyer} onChange={e => setBuyer(e.target.value)}><option value="">Choose</option>{callable.map(b => <option key={b.id} value={b.id}>{b.name}</option>)}</select></label>}
          {!next.buyers && <p>Add who shops, with their WhatsApp number, first.</p>}
          {next.buyer && !next.trip && <p>No run is planned.</p>}
          {next.message && next.at && next.on_date && (
            <>
              <p><b>{next.buyer}</b> would get this {fmtDate(next.at, 'weekdayTime', { timeZone: 'America/Costa_Rica' })}, for {next.trip} on {fmtDate(next.on_date, 'weekday')}. {next.things ? `${plural(next.things, 'thing')} on the list now.` : 'The list is empty now, so nothing goes out until something is added.'}</p>
              <blockquote className="shop-message">{next.message.text}</blockquote>
              {next.message.sample && <small>The two things are examples.</small>}
            </>
          )}
          {next.failed.map(f => <p key={f.on_date + f.name} className="shop-error">The list for {f.name} on {fmtDate(f.on_date, 'weekday')} didn’t arrive.</p>)}
        </>
      )}
      <div className="shop-acts">
        {on && <Button size="sm" variant="secondary" disabled={busy} onClick={() => act({ action: 'switch', on: false })}>Turn off</Button>}
        {!on && !open && <Button size="sm" variant="secondary" onClick={() => setOpen(true)}>See the first message</Button>}
        {!on && open && <Button size="sm" disabled={busy || !next?.buyer} onClick={async () => { if (await act({ action: 'switch', on: true, buyer_id: next?.buyer_id })) setOpen(false) }}>Turn on</Button>}
        {!on && open && <Button size="sm" variant="quiet" onClick={() => setOpen(false)}>Close</Button>}
      </div>
    </article>
  )
}
