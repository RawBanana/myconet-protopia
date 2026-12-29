'use client'

import { useEffect, useRef, useState } from 'react'
import { Button, List, ListRow, Result } from '@/core/components/v4'
import { createClient } from '@/core/lib/supabase/client'
import { useEach } from '@/core/lib/use-each'
import { day, money } from '../lib/show'

export interface Unmatched { id: string; received_at: string | null; created_at: string; amount: number | null; currency: string | null; sender: string | null; reference: string | null }

/**
 * Money Wise says came in that names no stay (step 7): admins match it to a stay by its reference, or set it aside
 * (not for a stay). The hospitality lead sees the list.
 */
export function UnmatchedMoney({ rows, admin }: { rows: Unmatched[]; admin: boolean }) {
  const { run, busy, error } = useEach()
  const [open, setOpen] = useState('')
  const [ref, setRef] = useState('')
  const now = useRef(open)
  useEffect(() => { now.current = open }, [open])
  async function act(id: string, how: 'match' | 'aside') {
    const ok = await run(id, async () => {
      if (how === 'aside') return createClient().from('stay_incoming_payments').update({ set_aside_at: new Date().toISOString() }).eq('id', id)
      const res = await fetch(`/api/stays/admin/incoming/${id}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ref }) })
      return { error: res.ok ? null : { message: (await res.json().catch(() => ({}))).error ?? 'Could not match it.' } }
    })
    // Unless another one was opened meanwhile
    if (ok && now.current === id) { setOpen(''); setRef('') }
  }
  return (
    <List>
      {rows.map(r => (
        <div key={r.id}>
          <ListRow title={`${money(r.amount, r.currency ?? 'USD')}${r.sender ? ` from ${r.sender}` : ''}`}
            meta={<>{[day((r.received_at ?? r.created_at).slice(0, 10)), r.reference ? `“${r.reference}”` : 'no reference'].join(' · ')}<span className="sty-flag"><Result tone="attention">No stay found</Result></span></>}
            onClick={admin ? () => { setOpen(open === r.id ? '' : r.id); setRef('') } : undefined} />
          {admin && open === r.id && (
            <div className="sty-row sty-match">
              <input className="v4-input sty-input" value={ref} onChange={e => setRef(e.target.value)} placeholder="The stay's reference, as on the stay's page" aria-label="The stay's reference" />
              <Button size="sm" disabled={busy(r.id) || !ref.trim()} onClick={() => act(r.id, 'match')}>Match</Button>
              <Button size="sm" variant="quiet" disabled={busy(r.id)} onClick={() => act(r.id, 'aside')}>Not for a stay</Button>
              {error(r.id) && <p className="sty-error" role="alert">{error(r.id)}</p>}
            </div>
          )}
        </div>
      ))}
    </List>
  )
}
