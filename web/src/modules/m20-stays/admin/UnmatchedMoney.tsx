import { List, ListRow, Result } from '@/core/components/v4'
import { day, money } from '../lib/show'

export interface Unmatched { id: string; received_at: string | null; created_at: string; amount: number | null; currency: string | null; sender: string | null; reference: string | null }

/** Money Wise says came in and nobody knows whose yet. Each opens the Money page, where an admin says it (only admins get these rows) */
export function UnmatchedMoney({ rows }: { rows: Unmatched[] }) {
  return (
    <List>
      {rows.map(r => (
        <ListRow key={r.id} href="/money#who" title={`${money(r.amount, r.currency ?? 'USD')}${r.sender ? ` from ${r.sender}` : ''}`}
          meta={<>{[day((r.received_at ?? r.created_at).slice(0, 10)), r.reference ? `“${r.reference}”` : 'no message'].join(' · ')}<span className="sty-flag"><Result tone="attention">Say whose it is</Result></span></>} />
      ))}
    </List>
  )
}
