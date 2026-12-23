'use client'

/**
 * Admin › Stays › Log: the team's "Interactions Log" (Sonia, 28 Nov: "match the files the team is already using"). Every
 * touch across all stays in one list, newest first: date, channel, who, which stay, what happened, and that stay's
 * next step. Filter by channel, by who, or with a search. It's the stays' own log (stay_events); nothing new is kept.
 */
import Link from 'next/link'
import { useMemo, useState } from 'react'
import { EmptyState, Icon } from '@/core/components/v4'
import { when } from '../lib/show'
import '../sheets.css'

export interface LogRow { id: number; at: string; kind: string; by: string | null; stayId: string; ref: string; party: string; body: string | null; nextStep: string | null }

/** The channel, in the team's words */
const CHANNEL: Record<string, string> = {
  whatsapp: 'WhatsApp', call: 'Call', email: 'Email', email_not_sent: 'Email', link_sent: 'Email', link_opened: 'Link opened',
  note: 'Note', next_step: 'Next step', created: 'Request', stage: 'Status', confirmed: 'Status', declined: 'Status',
  cancelled: 'Status', changed: 'Change', agreed: 'Agreements', paid: 'Payment', wise: 'Payment', checked: 'Payment', deal: 'Deal', warning: 'Warning',
}
const channelOf = (k: string) => CHANNEL[k] ?? 'Other'

export function LogList({ rows }: { rows: LogRow[] }) {
  const [channel, setChannel] = useState('')
  const [who, setWho] = useState('')
  const [q, setQ] = useState('')
  const channels = useMemo(() => [...new Set(rows.map(r => channelOf(r.kind)))].sort(), [rows])
  const people = useMemo(() => [...new Set(rows.map(r => r.by ?? 'The portal'))].sort(), [rows])
  const shown = rows.filter(r => (!channel || channelOf(r.kind) === channel) && (!who || (r.by ?? 'The portal') === who)
    && (!q.trim() || [r.party, r.ref, r.body, r.by].some(v => v?.toLowerCase().includes(q.trim().toLowerCase()))))
  if (!rows.length) return <EmptyState icon="list" title="Nothing logged yet" text="Every message, call, note and change on a stay shows here." />
  return (
    <div className="lg">
      <div className="ct-tools">
        <label className="ct-search"><Icon name="search" size={16} /><input className="v4-input" value={q} onChange={e => setQ(e.target.value)} placeholder="Search person, reference, what happened" aria-label="Search the log" /></label>
        <label className="ct-sort">Who
          <select className="v4-select" value={who} onChange={e => setWho(e.target.value)}><option value="">Everyone</option>{people.map(p => <option key={p}>{p}</option>)}</select>
        </label>
      </div>
      <div className="ct-stages" role="group" aria-label="Channel">
        <button type="button" className={`ct-chip${!channel ? ' on' : ''}`} onClick={() => setChannel('')}>All <span>{rows.length}</span></button>
        {channels.map(c => (
          <button key={c} type="button" className={`ct-chip${channel === c ? ' on' : ''}`} aria-pressed={channel === c} onClick={() => setChannel(channel === c ? '' : c)}>
            {c} <span>{rows.filter(r => channelOf(r.kind) === c).length}</span>
          </button>
        ))}
      </div>
      <div className="sh-scroll">
        <table className="sh-table lg-table">
          <thead><tr><th>Date</th><th>Channel</th><th>Who</th><th>Stay</th><th>Summary</th><th>Next step</th></tr></thead>
          <tbody>
            {shown.map(r => (
              <tr key={r.id}>
                <td className="lg-when">{when(r.at)}</td>
                <td>{channelOf(r.kind)}</td>
                <td>{r.by ?? <span className="sh-none">The portal</span>}</td>
                <td><Link prefetch={false} href={`/admin/stays/${r.stayId}`}>{r.party}</Link> <small className="sh-none">{r.ref}</small></td>
                <td className="lg-body">{r.body ?? <span className="sh-none">–</span>}</td>
                <td>{r.nextStep ?? <span className="sh-none">–</span>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {shown.length === 0 && <p className="ct-empty">Nothing matches. <button type="button" onClick={() => { setChannel(''); setWho(''); setQ('') }}>Clear the filters</button></p>}
    </div>
  )
}
