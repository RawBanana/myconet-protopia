'use client'

import { fmtDate, fmtDateRange } from '@/core/lib/format'
import { stageLabel } from '@/modules/m20-stays/lib/stages'
import type { InboxBooking } from './bookings'

/**
 * A portal booking request in Admin › Inbox: who, when, where, what they wrote, and the ways to answer them, in the
 * WhatsApp chat or by email, which open beside it in the same inbox. The booking itself is decided on its own page.
 */
export default function BookingView({ b, onWhatsApp, onEmail, hasWhatsApp, hasEmail, emailOn }: {
  b: InboxBooking
  onWhatsApp: (() => void) | null
  onEmail: (() => void) | null
  hasWhatsApp: boolean
  hasEmail: boolean
  emailOn: boolean
}) {
  const row = (label: string, value: React.ReactNode) => value ? (
    <div style={{ display: 'grid', gridTemplateColumns: '130px 1fr', gap: 10, padding: '6px 0', borderBottom: '1px solid var(--rule)', fontSize: 14 }}>
      <span style={{ color: 'var(--ink-3)' }}>{label}</span><span style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{value}</span>
    </div>
  ) : null
  const btn = (primary: boolean) => ({
    padding: '8px 14px', borderRadius: 999, fontSize: 13.5, fontWeight: 600, cursor: 'pointer', textDecoration: 'none',
    border: primary ? 0 : '1px solid var(--rule)', background: primary ? 'var(--ink)' : 'transparent', color: primary ? 'var(--surface)' : 'var(--ink)',
  }) as const
  return (
    <div style={{ flex: 1, overflowY: 'auto', padding: '16px 18px' }}>
      <p style={{ margin: '0 0 12px', fontSize: 13, color: 'var(--ink-3)' }}>
        Booking request {b.ref} · sent {fmtDate(b.created_at, 'day')}{b.entered_via === 'hand' ? ' (added by the team)' : ''}
      </p>
      {row('Stage', stageLabel(b.stage))}
      {row('Dates', b.check_in && b.check_out ? fmtDateRange(b.check_in, b.check_out) : b.check_in ? `From ${fmtDate(b.check_in, 'year')}` : 'Not chosen yet')}
      {row('Place', b.place ?? (b.wish ? null : 'Not chosen yet'))}
      {row('Wish', b.wish)}
      {row('People', b.people > 1 ? `${b.people} people` : null)}
      {row('About them', b.about)}
      {row('What brings them', b.what_brings_you)}
      {row('A normal week here', b.typical_week)}
      {row('Living with others', b.living_together)}
      {row('Email', b.email)}
      {row('WhatsApp', b.phone ? `+${b.phone}` : null)}
      {row('Came from', b.source_channel)}
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 16 }}>
        <a href={`/admin/stays/${b.id}`} style={btn(true)}>Open the booking</a>
        {onWhatsApp && <button onClick={onWhatsApp} style={btn(false)}>{hasWhatsApp ? 'Their WhatsApp chat' : 'Message on WhatsApp'}</button>}
        {onEmail && emailOn && <button onClick={onEmail} style={btn(false)}>{hasEmail ? 'Their emails' : 'Email them'}</button>}
      </div>
    </div>
  )
}
