'use client'

import { Button, Icon } from '@/core/components/v4'
import { useTieCall } from './call'
import { stillComingLine, type StillComing as Row } from './ties'
import './ties.css'

/** "Is Ada still coming?": lines for Today's "Needs the team". From 3 days before an arrival, the hosting team checks once
 *  that the guest really comes (Roux, 28 Dec 2026). Cancelled frees the bed. Nothing is sent to the guest either way */
export default function StillComing({ rows, today }: { rows: Row[]; today: string }) {
  const { call, busy, error } = useTieCall()
  return (
    <>
      {rows.map((c, i) => (
        <li key={c.stay} className="tie-ask">
          <Icon name="calendar" size={20} className="tie-icon" />
          <span className="tie-main">
            <b>{c.names.includes(' and ') ? 'Are' : 'Is'} {c.names} still coming?</b>
            <small>{stillComingLine(c, today)}{i === 0 && '. Ask them on WhatsApp or by phone'}</small>
            {error(c.stay) && <small className="tie-error" role="alert">{error(c.stay)}</small>}
          </span>
          <span className="tie-acts">
            <Button variant="secondary" size="sm" disabled={busy(c.stay)} aria-label={`Yes, ${c.names} is still coming`} onClick={() => call(c.stay, 'still_coming', { p_stay: c.stay, p_coming: true })}>Yes</Button>
            <Button variant="quiet" size="sm" disabled={busy(c.stay)} aria-label={`${c.names} cancelled`} onClick={() => {
              if (window.confirm(`Cancel ${c.names}'s stay? The bed goes back on the calendar. No email is sent.`)) void call(c.stay, 'still_coming', { p_stay: c.stay, p_coming: false })
            }}>Cancelled</Button>
          </span>
        </li>
      ))}
    </>
  )
}
