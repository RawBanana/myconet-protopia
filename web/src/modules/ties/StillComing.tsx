'use client'

import { Button, Icon, SectionHead } from '@/core/components/v4'
import { useTieCall } from './call'
import { stillComingLine, type StillComing as Row } from './ties'
import './ties.css'

/** "Still coming?": from 3 days before an arrival, the hosting team checks once that the guest really comes (Roux,
 *  28 Dec 2026). Cancelled frees the bed. Nothing is sent to the guest either way */
export default function StillComing({ rows, today }: { rows: Row[]; today: string }) {
  const { call, busy, error } = useTieCall()
  if (!rows.length) return null
  return (
    <section aria-label="Still coming?">
      <SectionHead title="Still coming?" />
      <ul className="tie-list">
        {rows.map(c => (
          <li key={c.stay}>
            <Icon name="calendar" size={20} className="tie-icon" />
            <span className="tie-main">
              <b>{c.names}</b>
              <small>{stillComingLine(c, today)}</small>
            </span>
            <Button variant="secondary" size="sm" disabled={busy} aria-label={`Yes, ${c.names} is still coming`} onClick={() => call('still_coming', { p_stay: c.stay, p_coming: true })}>Yes</Button>
            <Button variant="quiet" size="sm" disabled={busy} aria-label={`${c.names} cancelled`} onClick={() => {
              if (window.confirm(`Cancel ${c.names}'s stay? The bed goes back on the calendar. No email is sent.`)) void call('still_coming', { p_stay: c.stay, p_coming: false })
            }}>Cancelled</Button>
          </li>
        ))}
      </ul>
      <p className="tie-hint">Check with them on WhatsApp or by phone, then answer here.</p>
      {error && <p className="tie-error" role="alert">{error}</p>}
    </section>
  )
}
