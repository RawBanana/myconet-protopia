'use client'

import { useState } from 'react'
import Link from 'next/link'
import { ModalShell } from '@/core/components/ModalShell'
import { useCircles } from '@/core/components/CirclesProvider'
import { ROLE_LABELS } from '@/core/lib/roles'
import type { Booking, BookingItem } from './types'
import {
  CATEGORY_META, approverLabel, canBook, fmtBookingRange, isHolding,
  localDateInput, localDateTimeInput, overlaps, personName,
} from './lib/inventory'
import { tagLabel } from './lib/tag-labels'
import { Button, Icon, IconTile, StatusPill, Tag } from '@/core/components/v4'
import { CATEGORY_ICON } from './BookingsV4'
import { PhotoStrip } from '@/core/components/PhotoStrip'
import { StayCalendar } from './StayCalendar'
import { STAYS_ON } from '@/modules/m20-stays/lib/config'
import { STAY_RULES, estimateStay, fmtMoney, ratesFor } from './lib/pricing'
import { fmtDate, plural } from '@/core/lib/format'

export function ItemModal({
  item, bookings, now, userId, role, canManage, onClose, onBook, onEdit, onToggleActive,
}: {
  item: BookingItem
  /** All visible bookings for this item. */
  bookings: Booking[]
  now: Date
  userId: string | null
  role: string
  canManage: boolean
  onClose: () => void
  /** Resolves to an error message, or null on success. */
  onBook: (startsAt: Date, endsAt: Date, note: string, guests: number) => Promise<string | null>
  onEdit: () => void
  onToggleActive: () => Promise<void>
}) {
  const circles = useCircles()
  const meta = CATEGORY_META[item.category]
  const byNight = meta.unit === 'night'

  const tomorrow = new Date(now); tomorrow.setDate(tomorrow.getDate() + 1)
  const dayAfter = new Date(now); dayAfter.setDate(dayAfter.getDate() + 2)
  const startDefault = new Date(tomorrow); startDefault.setHours(10, 0, 0, 0)
  const endDefault = new Date(tomorrow); endDefault.setHours(12, 0, 0, 0)

  // A stay's dates are picked on the availability calendar (v4), so they start empty
  const onCalendar = byNight
  const [start, setStart] = useState(onCalendar ? '' : byNight ? localDateInput(tomorrow) : localDateTimeInput(startDefault))
  const [end, setEnd] = useState(onCalendar ? '' : byNight ? localDateInput(dayAfter) : localDateTimeInput(endDefault))
  const [guests, setGuests] = useState(1)
  const [note, setNote] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [done, setDone] = useState<string | null>(null)

  const upcoming = bookings
    .filter(b => isHolding(b) && new Date(b.ends_at) > now)
    .sort((a, b) => a.starts_at.localeCompare(b.starts_at))

  // Accommodation runs midnight to midnight, so back-to-back stays don't clash
  const startsAt = byNight ? new Date(`${start}T00:00`) : new Date(start)
  const endsAt = byNight ? new Date(`${end}T00:00`) : new Date(end)
  const valid = !Number.isNaN(startsAt.getTime()) && !Number.isNaN(endsAt.getTime()) && endsAt > startsAt
  const clash = valid ? upcoming.find(b => overlaps(startsAt, endsAt, new Date(b.starts_at), new Date(b.ends_at))) : undefined

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setError(null)
    if (onCalendar && (!start || !end)) return setError('Pick your check-in and check-out days on the calendar.')
    if (!valid) return setError(byNight ? 'Check-out must be after check-in.' : 'The booking must end after it starts.')
    if (startsAt < new Date(now.getTime() - 3600000) && !byNight) return setError('That time has already passed.')
    if (clash && onCalendar) return setError('Those dates include nights that are taken. Pick other dates.')
    if (clash) return setError(`That overlaps ${personName(clash.person)}’s booking (${fmtBookingRange(clash, item.category)}).`)
    setBusy(true)
    const err = await onBook(startsAt, endsAt, note.trim(), byNight ? guests : 1)
    setBusy(false)
    if (err) return setError(err)
    setDone(item.requires_approval
      ? 'Request sent. You’ll see it as confirmed under My bookings once a lead approves it.'
      : 'Booked! It’s in My bookings.')
  }

  // The v4 look: same rules, checks and messages, the shared building blocks
  const ci = CATEGORY_ICON[item.category]
  const prices = byNight ? item.stay_prices ?? null : null
  const one = ratesFor(prices, 1)
  // A price a person says so once, instead of a second line for two
  const two = prices?.two && !prices.each ? ratesFor(prices, 2) : null
  const rateLine = (r: NonNullable<typeof one>) => [
    r.night !== undefined && `${fmtMoney(r.night)} a night`, r.week !== undefined && `${fmtMoney(r.week)} a week`, r.month !== undefined && `${fmtMoney(r.month)} a month`,
  ].filter(Boolean).join(' · ')
  const estimate = onCalendar && valid ? estimateStay(ratesFor(prices, guests), startsAt, endsAt) : null
  const dayLabel = (v: string) => fmtDate(`${v}T00:00`, 'weekday')
  const canSee = !!userId && canBook(role)
  return (
    <ModalShell title={<span className="v4-modal-title"><IconTile name={ci.icon} tone={ci.tone} />{item.name}</span>} onClose={onClose} maxWidth={560}>
      <div className="v4-modal">
        <PhotoStrip className="v4-modal__photo" alt={item.name} photos={
          // Its own photos; without any, its place's
          (item.photo_url || item.photos?.length
            ? [item.photo_url, ...(item.photos ?? [])]
            : [item.place?.photo_url, ...(item.place?.photos ?? [])]).filter((p): p is string => !!p)
        } />
        <div className="v4-tags">
          <Tag>{meta.label}</Tag>
          {circles.has(item.circle) && <Tag><span className="v4-dot" style={{ background: circles.meta(item.circle).color }} />{circles.meta(item.circle).label}</Tag>}
          {item.tags.map(t => <Tag key={t}>{tagLabel(t)}</Tag>)}
          {!item.is_active && <StatusPill status="paused" label="Archived" />}
        </div>

        <ul className="v4-facts-list">
          {item.place
            ? <li><Icon name="pin" size={16} /><Link href={`/map?place=${encodeURIComponent(item.place.slug)}`}>{item.location ?? item.place.name} · see it on the map</Link></li>
            : item.location && <li><Icon name="pin" size={16} />{item.location}</li>}
          {item.capacity && <li><Icon name="users" size={16} />Up to {item.capacity} {item.capacity === 1 ? 'person' : 'people'}</li>}
          <li><Icon name={item.requires_approval ? 'hand' : 'check'} size={16} />{item.requires_approval ? `Bookings need ${approverLabel(item)} approval` : 'Bookings confirm instantly'}</li>
        </ul>

        {item.description && <p className="v4-prose">{item.description}</p>}

        {prices && (one || two) && (
          <div>
            <div className="v4-eyebrow">Prices{prices.each ? ' a person' : ''}{STAY_RULES.vatPercent ? ` · before ${STAY_RULES.vatPercent}% tax` : ''}</div>
            {one && (
              <div className="stay-rates">
                {one.night !== undefined && <div><b>{fmtMoney(one.night)}</b><small>a night</small></div>}
                {one.week !== undefined && <div><b>{fmtMoney(one.week)}</b><small>a week</small></div>}
                {one.month !== undefined && <div><b>{fmtMoney(one.month)}</b><small>a month</small></div>}
              </div>
            )}
            {(two || STAY_RULES.longStay.length > 0 || STAY_RULES.notes.length > 0 || STAY_RULES.monthProRata) && (
              <ul className="stay-notes">
                {two && <li>For two people sharing: {rateLine(two)}</li>}
                {STAY_RULES.longStay.length > 0 && <li>Longer stays: {STAY_RULES.longStay.map(t => `${t.percent}% off from ${plural(t.months, 'month')}`).join(' · ')}</li>}
                {STAY_RULES.monthProRata && <li>Past a month: each extra night is a 30th of the monthly price</li>}
                {STAY_RULES.notes.map(n => <li key={n}>{n}</li>)}
              </ul>
            )}
          </div>
        )}

        {onCalendar ? (
          <div>
            <div className="v4-eyebrow">Availability</div>
            {!userId ? (
              <p className="v4-hint"><Link href="/auth/login">Sign in</Link> to see when it’s available and book it.</p>
            ) : !canSee ? (
              <p className="v4-hint">You’ll see which nights are available once you’ve joined.</p>
            ) : (
              <StayCalendar today={now} checkIn={start} checkOut={end}
                stays={upcoming.map(b => ({ starts_at: b.starts_at, ends_at: b.ends_at, mine: b.user_id === userId }))}
                onChange={(a, b) => { setStart(a); setEnd(b); setError(null) }} />
            )}
            {canManage && upcoming.length > 0 && (
              <details className="v4-modal__section">
                <summary className="v4-hint" style={{ cursor: 'pointer' }}>Who’s staying · {upcoming.length} (only you and other managers see names)</summary>
                <ul className="v4-slots" style={{ marginTop: 8 }}>
                  {upcoming.map(b => (
                    <li key={b.id}>
                      <span>{fmtBookingRange(b, item.category)}</span>
                      <b>{personName(b.person)}{(b.guests ?? 1) > 1 ? ` + ${(b.guests ?? 1) - 1}` : ''}{b.status === 'pending' ? ' · waiting' : ''}</b>
                    </li>
                  ))}
                </ul>
              </details>
            )}
          </div>
        ) : (
        <div>
          <div className="v4-eyebrow">Booked times</div>
          {!userId ? (
            <p className="v4-hint"><Link href="/auth/login">Sign in</Link> to see when it’s available and book it.</p>
          ) : !canBook(role) && upcoming.length === 0 ? (
            <p className="v4-hint">The schedule is visible to joining members and above.</p>
          ) : upcoming.length === 0 ? (
            <p className="v4-hint">Nothing booked: it’s free.</p>
          ) : (
            <ul className="v4-slots">
              {upcoming.map(b => (
                <li key={b.id}>
                  <span>{fmtBookingRange(b, item.category)}</span>
                  <b className={b.user_id === userId ? 'v4-slots__you' : undefined}>{b.user_id === userId ? 'You' : personName(b.person)}{b.status === 'pending' ? ' · waiting' : ''}</b>
                </li>
              ))}
            </ul>
          )}
        </div>
        )}

        {/* Stays (M20): with the module on, a place to stay is asked for through Plan a stay (a stay record, the
            team's yes, Finish booking), with this room and the picked dates filled in; no booking straight from here */}
        {onCalendar && STAYS_ON && item.is_active && (
          <div className="stay-plan">
            <Button icon="bed" href={`/book?room=${item.id}${start && end ? `&from=${start}&to=${end}` : ''}`}>Plan a stay here</Button>
            <span className="v4-hint">{start && end ? 'Your dates come with you.' : 'Pick your dates on the next screen.'}</span>
          </div>
        )}
        {!(onCalendar && STAYS_ON) && userId && item.is_active && (
          canBook(role) ? (
            done ? (
              <div className="v4-done"><Icon name="check" size={18} /><span>{done}</span></div>
            ) : (
              <form onSubmit={submit} className="v4-form v4-modal__section">
                <div className="v4-eyebrow">{item.requires_approval ? 'Request a booking' : 'Book it'}</div>
                {onCalendar ? (
                  <>
                    <div className="stay-dates">
                      <div><small>Check-in</small><b className={start ? undefined : 'is-empty'}>{start ? dayLabel(start) : 'Pick on the calendar'}</b></div>
                      <div><small>Check-out</small><b className={end ? undefined : 'is-empty'}>{end ? dayLabel(end) : start ? 'Pick on the calendar' : '–'}</b></div>
                    </div>
                    {(item.capacity ?? 1) >= 2 && (
                      <div className="v4-field">
                        <span>How many people</span>
                        <div className="v4-chiprow">
                          {Array.from({ length: Math.min(item.capacity ?? 1, 8) }, (_, i) => (
                            <button key={i + 1} type="button" className={`v4-chip${guests === i + 1 ? ' v4-chip--on' : ''}`} aria-pressed={guests === i + 1} onClick={() => setGuests(i + 1)}>{i + 1}</button>
                          ))}
                        </div>
                      </div>
                    )}
                  </>
                ) : (
                <div className="v4-form__row">
                  <label className="v4-field">
                    <span>{byNight ? 'Check-in' : 'From'}</span>
                    <input className="v4-input" type={byNight ? 'date' : 'datetime-local'} value={start} onChange={e => setStart(e.target.value)} />
                  </label>
                  <label className="v4-field">
                    <span>{byNight ? 'Check-out' : 'Until'}</span>
                    <input className="v4-input" type={byNight ? 'date' : 'datetime-local'} value={end} min={start} onChange={e => setEnd(e.target.value)} />
                  </label>
                </div>
                )}
                <label className="v4-field">
                  <span>Note <small>optional</small></span>
                  <input className="v4-input" value={note} onChange={e => setNote(e.target.value)} placeholder={byNight ? 'Who’s staying?' : 'What’s it for?'} />
                </label>
                {estimate && (
                  <div className="stay-total">
                    {estimate.lines.map(l => <div key={l.label} className="stay-total__row"><span>{l.label}</span><span>{fmtMoney(l.amount)}</span></div>)}
                    {estimate.discount && <div className="stay-total__row stay-total__row--off"><span>{estimate.discount.percent}% off for {estimate.discount.months}+ months</span><span>−{fmtMoney(estimate.discount.amount)}</span></div>}
                    {estimate.vat && <div className="stay-total__row"><span>Tax {estimate.vat.percent}%</span><span>{fmtMoney(estimate.vat.amount)}</span></div>}
                    <div className="stay-total__row stay-total__row--sum"><span>Estimated total · {estimate.nights} night{estimate.nights === 1 ? '' : 's'}</span><span>{fmtMoney(estimate.total)}</span></div>
                    <small>An estimate. {item.requires_approval ? 'Whoever approves your stay confirms the price with you.' : 'The team confirms the price with you.'} Nothing is charged here.</small>
                  </div>
                )}
                {clash && !error && <p className="v4-warn"><Icon name="alert" size={16} />{onCalendar ? 'Those dates include nights that are taken.' : <>Overlaps {personName(clash.person)}’s booking ({fmtBookingRange(clash, item.category)}).</>}</p>}
                {error && <p className="v4-error-box">{error}</p>}
                <div><Button type="submit" disabled={busy || !!clash || (onCalendar && !valid)}>{busy ? 'Booking…' : item.requires_approval ? 'Send request' : 'Book'}</Button></div>
              </form>
            )
          ) : (
            <div className="v4-note v4-card"><Icon name="lock" /><span>Joining members and above can book. You’re {ROLE_LABELS[role] ? `a ${ROLE_LABELS[role].toLowerCase()}` : 'an explorer'}. <Link href="/join">Start joining →</Link></span></div>
          )
        )}

        {canManage && (
          <div className="v4-modal__foot">
            <Button variant={item.is_active ? 'danger' : 'secondary'} size="sm" onClick={() => { void onToggleActive() }}>{item.is_active ? 'Archive' : 'Restore'}</Button>
            <Button size="sm" icon="pencil" onClick={onEdit}>Edit item</Button>
          </div>
        )}
      </div>
    </ModalShell>
  )
}

