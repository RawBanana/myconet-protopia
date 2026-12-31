'use client'

import { fmtDate, fmtDateRange } from '@/core/lib/format'
import { stageLabel } from '@/modules/m20-stays/lib/stages'
import { fmtLeft, type Window } from '@/modules/whatsapp/rules'
import type { Contact } from '@/modules/whatsapp/contacts'
import type { InboxBooking } from './bookings'
import { stayStatus } from './person'

/**
 * The right-hand column of Admin › Inbox: who this person is, before anyone answers them (Roux, 21 Dec 2026: "the stage
 * that they're in the flow, whether they're staying, going, their assigned roles, their length of stay, the type of
 * stay"). From their stay (matched by phone or email), their portal account, and their WhatsApp contact. WhatsApp's
 * 24-hour window sits at the top for a chat.
 */
export default function PersonPanel({ name, stay, others, contact, window: w, today, who, profileId = null, timeline = null, children }: {
  name: string
  stay: InboxBooking | null
  /** Their other stays, newest first */
  others: InboxBooking[]
  contact: Contact | null
  window: Window | null
  today: string
  /** Who they are in a few words, as People says it ("Volunteer · D1-3 · Leaves 28 Dec") */
  who?: string
  /** Their portal account, when it's known without a stay (they wrote in the chat) */
  profileId?: string | null
  /** Opens the person with everything that happened so far */
  timeline?: string | null
  /** Their WhatsApp name, labels and team note, under the name */
  children?: React.ReactNode
}) {
  const row = (label: string, value: React.ReactNode) => value ? (
    <div style={{ display: 'grid', gridTemplateColumns: '96px 1fr', gap: 8, padding: '4px 0', fontSize: 13 }}>
      <span style={{ color: 'var(--ink-3)' }}>{label}</span>
      <span style={{ overflowWrap: 'anywhere', whiteSpace: 'pre-wrap' }}>{value}</span>
    </div>
  ) : null
  const head = { margin: '14px 0 4px', fontSize: 11.5, fontWeight: 700, textTransform: 'uppercase', letterSpacing: 0.4, color: 'var(--ink-3)' } as const
  const profile = stay?.profile ?? null
  return (
    <div style={{ padding: '12px 16px 16px' }}>
      {w && (
        <p style={{ margin: '0 0 6px', fontSize: 12.5, color: w.open ? '#15803d' : '#b45309', fontWeight: 600 }}>
          {w.open ? `WhatsApp: free reply open, ${fmtLeft(w.msLeft)} left` : 'WhatsApp: 24 hours passed, only a template can be sent'}
        </p>
      )}
      <div style={{ fontSize: 16, fontWeight: 700 }}>{name}</div>
      {(who || (stay && stay.stage !== 'not_coming')) && (
        <div style={{ fontSize: 13, color: 'var(--ink-3)', marginTop: 2 }}>{who || [stay!.guest_type, stayStatus(stay!, today)].join(' · ')}</div>
      )}
      {timeline && <a href={timeline} style={{ display: 'inline-flex', alignItems: 'center', minHeight: 32, marginTop: 4, fontSize: 13, fontWeight: 600, color: 'var(--ink)' }}>See their whole timeline</a>}
      {children}
      {stay ? (
        <>
          <div style={head}>Stay</div>
          {row('Stage', stageLabel(stay.stage))}
          {row('Dates', stay.check_in && stay.check_out ? `${fmtDateRange(stay.check_in, stay.check_out)}${stay.nights ? ` · ${stay.nights} nights` : ''}` : stay.check_in ? `From ${fmtDate(stay.check_in, 'year')}` : 'Not chosen yet')}
          {row('Place', stay.place ? `${stay.place}${stay.place_short ? ` (${stay.place_short})` : ''}` : stay.wish)}
          {row('Type', stay.guest_type)}
          {row('Role', stay.role)}
          {row('Work-trade', stay.hours_per_week ? `${stay.hours_per_week} hours a week` : null)}
          {row('People', stay.people > 1 ? String(stay.people) : null)}
          {row('Skills', stay.skills.length ? stay.skills.join(', ') : null)}
          {(stay.about || stay.what_brings_you || stay.typical_week || stay.living_together) && <div style={head}>In their words</div>}
          {row('About', stay.about)}
          {row('Why here', stay.what_brings_you)}
          {row('Their week', stay.typical_week)}
          {row('Living with others', stay.living_together)}
          {(profile?.diet || profile?.allergies || profile?.role) && <div style={head}>Portal account</div>}
          {row('Member', profile?.role ? profile.role.replace(/_/g, ' ') : null)}
          {row('Diet', profile?.diet)}
          {row('Allergies', profile?.allergies)}
          <a href={`/admin/stays/${stay.id}`} style={{ display: 'inline-block', marginTop: 10, fontSize: 13, fontWeight: 600, color: 'var(--ink)' }}>Open booking {stay.ref}</a>
          {profile && !timeline && <a href={`/people/${profile.id}`} style={{ display: 'block', marginTop: 6, fontSize: 13, fontWeight: 600, color: 'var(--ink)' }}>Everything about {name}</a>}
          {others.length > 0 && (
            <>
              <div style={head}>Other stays</div>
              {others.map(o => (
                <a key={o.id} href={`/admin/stays/${o.id}`} style={{ display: 'block', fontSize: 12.5, color: 'var(--ink)', padding: '2px 0' }}>
                  {o.ref} · {stageLabel(o.stage)}{o.check_in ? ` · ${fmtDate(o.check_in, 'day')}` : ''}
                </a>
              ))}
            </>
          )}
        </>
      ) : profileId ? (
        <>
          <p style={{ margin: '6px 0 0', fontSize: 13, color: 'var(--ink-3)', lineHeight: 1.5 }}>No booking is linked to their portal account.</p>
          <a href={`/people/${profileId}`} style={{ display: 'inline-block', marginTop: 10, fontSize: 13, fontWeight: 600, color: 'var(--ink)' }}>Everything about {name}</a>
        </>
      ) : (
        <p style={{ margin: '6px 0 0', fontSize: 13, color: 'var(--ink-3)', lineHeight: 1.5 }}>
          No booking matches this {contact ? 'number' : 'person'} yet. When they book in the portal with the same WhatsApp number or email, their stay shows here.
        </p>
      )}
      {contact?.note && !children && (<><div style={head}>Team note</div><p style={{ margin: 0, fontSize: 13, whiteSpace: 'pre-wrap' }}>{contact.note}</p></>)}
    </div>
  )
}
