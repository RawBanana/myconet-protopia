'use client'

/**
 * Change your dates (Sonia, 8 Dec 2026): the booker of a booked stay, from Deposit paid to On site, asks to stay longer
 * or leave earlier, on their private link. The calendar is the booking's own for their kind of place (a night is
 * booked when every bed of the kind is), without their own nights; on site, only the day they leave changes. It says
 * what the new dates change in the price (lib/asked-dates.ts › priceChange: the whole stay priced again) and whether
 * their own bed is free, then sends it to the team, who approve or decline. Nothing is held meanwhile.
 */
import { useMemo, useState } from 'react'
import { Icon } from '@/core/components/v4'
import { StayCalendar } from '@/modules/m15-bookings/StayCalendar'
import { askError, priceChange } from '../lib/asked-dates'
import { closedHeld, closedHit, closedSay } from '../lib/closed-days'
import { MIN_STAY } from '../lib/config'
import { nights } from '../lib/deal'
import { isShort, minWords } from '../lib/min-stay'
import { dates, day, money } from '../lib/show'
import type { BookData, BookRoom } from './book-server'
import { cardOf, freeFor, fullNights, kindInfos, nightsOf } from './kinds'
import type { PrivateView } from './private-server'

export function AskDates({ v, book, token, onDone }: { v: PrivateView; book: BookData; token: string; onDone: (sent: boolean) => void }) {
  const s = v.stay
  const onSite = s.stage === 'on_site'
  const [checkIn, setIn] = useState(s.check_in ?? '')
  const [checkOut, setOut] = useState(onSite ? '' : s.check_out ?? '')
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  // The rooms as everyone else holds them: their own booking's nights are theirs to move
  const rooms = useMemo<BookRoom[]>(() => book.rooms.map(r => (r.id !== s.item_id || !v.booking ? r
    : { ...r, taken: r.taken.filter(t => !(Date.parse(t.starts_at) === Date.parse(v.booking!.starts_at) && Date.parse(t.ends_at) === Date.parse(v.booking!.ends_at))) })),
  [book.rooms, s.item_id, v.booking])
  const room = rooms.find(r => r.id === s.item_id) ?? null
  const kind = room ? cardOf(kindInfos(rooms), room.id) : undefined
  // Booked: every place of their kind is taken that night (the booking's own calendar)
  // Nights closed for a private event can't be added; the ones they have already are theirs
  const calendarStays = useMemo(() => [...(kind ? fullNights(kind.rooms) : room ? room.taken : []), ...closedHeld(book.closed, { checkIn: s.check_in, checkOut: s.check_out })],
    [kind, room, book.closed, s.check_in, s.check_out])

  const picked = !!checkIn && !!checkOut
  const closedOn = picked ? closedHit(book.closed, { checkIn, checkOut }, { checkIn: s.check_in, checkOut: s.check_out }) : null
  const bad = picked ? askError(s, checkIn, checkOut, book.today) ?? (closedOn ? closedSay(closedOn, book.today) : null) : null
  // Their own bed on the new nights: when it's booked, another place of the kind is (the calendar allowed it)
  const bedTaken = picked && room && !freeFor(room, checkIn, checkOut)
  const takenFrom = bedTaken ? [...nightsOf(room!.taken)].filter(n => n >= checkIn && n < checkOut).sort()[0] : null
  const adults = v.people.filter(p => !p.is_child).length || 1
  const change = picked && !bad && room ? priceChange({ place: room, rooms, adults, hours: s.hours_per_week, opts: { guestType: v.guestType } }, { checkIn: s.check_in, checkOut: s.check_out }, { checkIn, checkOut }) : null
  const was = nights(s.check_in, s.check_out), now = picked ? nights(checkIn, checkOut) : null

  // Cutting a stay to under the shortest one (lib/min-stay.ts): they can ask, the team decides
  const cutShort = !!was && !!now && now < was && isShort(MIN_STAY, { checkIn, checkOut }, !!room?.tags?.includes('campsite'))

  // On site the arrival is fixed: whichever day they tap is the day they leave
  function pick(a: string, b: string) {
    setError('')
    if (!onSite) { setIn(a); setOut(b); return }
    const leave = b || a
    setIn(s.check_in ?? '')
    setOut(leave && leave > (s.check_in ?? '') ? leave : '')
  }

  async function send() {
    if (busy || !picked || bad) return
    setBusy(true); setError('')
    const res = await fetch(`/api/stays/link/${token}/dates`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ checkIn, checkOut, note }) }).catch(() => null)
    if (!res?.ok) { setBusy(false); return setError((res ? await res.json().catch(() => ({})) : {}).error ?? 'Could not send it. Please try again.') }
    onDone(true)
  }

  return (
    <div className="sb sb--flow sb--split rs">
      <div className="sb-body">
        <div className="sb-intro">
          <div className="sb-head">
            <span className="sb-badge sb-badge--blue"><Icon name="calendar" size={20} /></span>
            <span className="sb-step">Your stay · {dates(s.check_in, s.check_out)}</span>
          </div>
          <h1 className="sb-title">Change your dates</h1>
          <p className="sb-help">{onSite
            ? 'Tap the day you want to leave: later to stay longer, earlier to leave sooner. The team confirms it.'
            : 'Tap the day you arrive, then the day you leave. The team confirms it.'}</p>
        </div>
        <div className="sb-content">
          <StayCalendar stays={calendarStays} today={new Date(`${book.today}T00:00`)} checkIn={checkIn} checkOut={checkOut} onChange={pick} />
          {picked && (
            <div className="rs-extra ad-sum" aria-live="polite">
              <p><Icon name="calendar" size={16} /> <b>{dates(checkIn, checkOut)}</b>{now ? ` · ${now} ${now === 1 ? 'night' : 'nights'}` : ''}{was && now && now !== was ? ` instead of ${was}` : ''}</p>
              {bad ? <p className="ad-bad">{bad}</p> : <>
                {change !== null && !s.booked_before && <p><Icon name="check-circle" size={16} /> {change === 0 ? 'The same price, by our price list.' : `About ${money(Math.abs(change), s.currency)} ${change > 0 ? 'more' : 'less'}, by our price list.`} The team confirms the price.</p>}
                {cutShort && <p><Icon name="alert" size={16} /> This is under {minWords(MIN_STAY.nights)}, our shortest stay, so the team decides if it works.</p>}
                {takenFrom && <p><Icon name="alert" size={16} /> Your bed is booked from {day(takenFrom)}. Another one like it is available: the team will move you.</p>}
              </>}
            </div>
          )}
          <label className="sb-label" htmlFor="ad-note">Anything the team should know? <small>(optional)</small></label>
          <textarea id="ad-note" className="v4-input" rows={2} maxLength={500} value={note} onChange={e => setNote(e.target.value)} placeholder="For example: my flight changed" />
        </div>
      </div>
      {error && <p className="sb-error" role="alert">{error}</p>}
      <div className="sb-bar">
        <button type="button" className="sb-back" onClick={() => onDone(false)}>Back</button>
        <button type="button" className="sb-go" disabled={busy || !picked || !!bad} aria-busy={busy} onClick={send}>
          <span>{busy ? 'Sending…' : 'Send to the team'}</span>
        </button>
      </div>
    </div>
  )
}
