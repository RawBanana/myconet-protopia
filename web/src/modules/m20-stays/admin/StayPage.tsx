'use client'

import { CAMP_SPOTS } from '../lib/camping'
import { VolunteerNote } from './VolunteerNote'
import { linkStatus } from './link-status'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { Fragment, useEffect, useRef, useState } from 'react'
import { Button, Icon, Result, Tag, type IconName } from '@/core/components/v4'
import { CircleSeal } from '@/core/components/v4/CircleSeal'
import { useCircles } from '@/core/components/CirclesProvider'
import { apprenticePerMonth, hoursOff, isApprentice, workTradeLength, workTradeOf } from '../lib/work-trade'
import { stayEstimate } from './estimate'
import { inclVat, moneyElsewhere, stayMoney, type StayMoney } from '../lib/money'
import { clashesOf } from '../lib/clash'
import { byRoomOn } from '../lib/rooms'
import { ClosedNote } from './ClosedNote'
import { MinStayNote } from './MinStayNote'
import { LIVING_QUESTIONS } from '../lib/living-questions'
import { isShort, minStayTeam, shortRequest } from '../lib/min-stay'
import { isCampsite } from '../lib/room-group'
import { StatusPill } from './StatusPill'
import { createClient } from '@/core/lib/supabase/client'
import { defaultDeposit, nights } from '../lib/deal'
import { MIN_STAY, paymentReady, STAY_SETTINGS, wisePayMe } from '../lib/config'
import { EVENT_LABEL } from '../lib/event-words'
import { arrivalToConfirm, BOOKED, EARLY, STAGE_LABEL, STATUS_LABEL, statusOf, type Stage } from '../lib/stages'
import { campSite } from '../lib/camping-sites'
import { COMMUNITY_TZ, dates, day, fullName, money, partyName, sourceLabel, smsLink, telLink, todayKey, waHello, whatsappLink, dayAt, when } from '../lib/show'
import { MoveButton } from './RoomPlan'
import { FindRoom } from './RoomMatching'
import { showPhone } from '../book/PhoneField'
import { PAY_METHOD_LABEL, PAY_METHODS, type PayMethod, type StayAccess, type StayChargeRow, type StayEventRow } from '../lib/types'
import type { StayDetail } from './admin-server'
import { askedOf } from '../lib/asked-dates'
import { datesOver } from './next-action'
import { askBeforeMove, stageChoices } from './stage-moves'
import GuestChecklist from '@/modules/guest-steps/GuestChecklist'
import { AboutEditor, Oops, PeopleEditor, WorkTradeEditor, type ActionError, type Run } from './StayEditors'
import { GUEST_TYPE_LABEL, type GuestType } from '../lib/guest-type'

const EVENT_WORDS = EVENT_LABEL
const DAILY: Record<string, string> = { no: 'No', part_time: 'Yes, part-time', full_time: 'Yes, full-time' }

function eventLine(e: StayEventRow): string {
  if (e.kind === 'stage') return `${STAGE_LABEL[e.data.from as Stage] ?? e.data.from} → ${STAGE_LABEL[e.data.to as Stage] ?? e.data.to}`
  if (e.kind === 'confirmed') return `Total ${money(Number(e.data.total))}, deposit ${money(Number(e.data.deposit))}, held until ${dayAt(String(e.data.hold_until ?? ''))}`
  if (e.kind === 'checked') return `${money(Number(e.data.amount))} · ${money(Number(e.data.paid))} paid in all`
  return e.body ?? ''
}

export function StayPage({ d: loaded, access, meetLink, holdDays }: { d: StayDetail; access: StayAccess; meetLink: string; holdDays: number }) {
  const router = useRouter()
  const supabase = createClient()
  // The stay as last read: the server's first, then read again after each action on the page (reload)
  const [d, setD] = useState(loaded)
  const [seen, setSeen] = useState(loaded)
  if (loaded !== seen) { setSeen(loaded); setD(loaded) }
  const { stay } = d
  const [busy, setBusy] = useState('')
  // An action's error shows beside the button that caused it (a live test: Confirm's "already booked"
  // showed at the top of the page while the admin was down at the button, so nothing seemed to happen)
  const [error, setError] = useState<ActionError | null>(null)
  // Confirm or decline sits folded in Deal and payment until it's asked for
  const [deciding, setDeciding] = useState(false)
  const [editingRoom, setEditingRoom] = useState(false)
  // The Finish booking / link email goes out after the response, so the events read right after don't show it yet:
  // remember it here, or the page offers to send it again (the review of 9 Dec)
  const [emailed, setEmailed] = useState(false)
  const circles = useCircles()
  const booker = d.people.find(p => p.is_booker) ?? d.people[0]
  const phone = booker ? d.contacts.find(c => c.person_id === booker.id)?.phone ?? null : null
  const room = d.rooms.find(r => r.id === stay.item_id)?.name
  const n = nights(stay.check_in, stay.check_out)
  // Same place and nights, not a room they share on purpose (lib/clash.ts: STAY-3535 and STAY-4752 share a room)
  const clash = clashesOf(d.myRooms, d.sameRoom)
  const closed = ['left', 'not_coming'].includes(stay.stage)

  async function run(label: string, fn: () => Promise<{ error: { message: string } | null } | Response>) {
    setBusy(label); setError(null)
    try {
      const res = await fn()
      if (res instanceof Response) {
        if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error ?? `Failed (${res.status})`)
      } else if (res.error) throw new Error(res.error.message)
      // Read the stay again so nothing stale stays on screen; the forms keep what's typed in them. router.refresh()
      // alone left the old status (seen after Confirm) and the old room's warning (after Save)
      // until a reload, and a reload emptied the forms and flashed "Member" in the top bar.
      const again = await fetch(`/api/stays/admin/${stay.id}`, { cache: 'no-store' })
      if (again.ok) setD(await again.json() as StayDetail)
      if (label === 'confirm' || label === 'decline') setDeciding(false)
      if (label === 'confirm' || label === 'link') setEmailed(true)
      if (label === 'room') setEditingRoom(false)
      router.refresh()
    } catch (e) {
      setError({ at: label, text: e instanceof Error ? e.message : String(e) })
    } finally {
      setBusy('')
    }
  }

  const { stages, backTo } = stageChoices(stay, d.events, access, today())
  const more = useRef<HTMLDetailsElement>(null)
  const [moreOpen, setMoreOpen] = useState(false)
  useEffect(() => {
    // The More menu closes on Escape, and on a click outside it
    if (!moreOpen) return
    const close = (e: KeyboardEvent | MouseEvent) => {
      const el = more.current
      if (e instanceof KeyboardEvent ? e.key === 'Escape' : !!el && !el.contains(e.target as Node)) {
        setMoreOpen(false)
        if (e instanceof KeyboardEvent) el?.querySelector('summary')?.focus()
      }
    }
    document.addEventListener('keydown', close); document.addEventListener('mousedown', close)
    return () => { document.removeEventListener('keydown', close); document.removeEventListener('mousedown', close) }
  }, [moreOpen])
  const changeStage = (to: string) => {
    if (to === stay.stage) return
    const ok = askBeforeMove(stay, to as Stage, booker, today())
    if (!ok) return
    setMoreOpen(false)
    void run('stage', async () => {
      const r = await supabase.from('stays').update({ stage: to }).eq('id', stay.id)
      if (r.error || !ok.tell) return r
      return await fetch(`/api/stays/admin/${stay.id}/tell-cancelled`, { method: 'POST' })
    })
  }

  // The one next action, as on People (Sonia: "the one next action as the main button, plus WhatsApp and More")
  // "I don't have WhatsApp": Call and Text instead of wa.me
  const noWa = stay.answers?.no_whatsapp === true
  const wa = noWa ? null : whatsappLink(phone, waHello({ guest: booker?.first_name, me: access.me, stage: stay.stage }))
  const toCheck = d.payments.find(p => !p.checked_at && (p.claimed_at || p.wise_seen))
  const canDecide = access.admin && ['lead', 'new', 'talking', 'call_booked', 'waiting_list', 'confirmed'].includes(stay.stage)
  // Approve emails the Finish booking link: after it, sending it again isn't the next step (unless that email failed)
  const sinceYes = stay.decided_at ? d.events.filter(e => e.at >= stay.decided_at!) : []
  const finishSent = emailed || sinceYes.some(e => e.kind === 'email' || e.kind === 'link_sent')
  const finishFailed = !finishSent && sinceYes.some(e => e.kind === 'email_not_sent')
  const go = (id: string) => document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  const logWa = () => void supabase.from('stay_events').insert({ stay_id: stay.id, kind: 'whatsapp', body: 'Opened WhatsApp' })
  const logCall = () => void supabase.from('stay_events').insert({ stay_id: stay.id, kind: 'call', body: 'Called' })
  const [link, setLink] = useState('')
  const copyLink = () => run('copy', async () => {
    setMoreOpen(false)
    const r = await fetch(`/api/stays/admin/${stay.id}/link`, { method: 'POST' })
    if (r.ok) {
      const url = String((await r.clone().json()).link ?? '')
      setLink(url)
      try { await navigator.clipboard?.writeText(url) } catch { /* shown in the box to copy by hand */ }
    }
    return r
  })
  // Booked, never marked arrived, last night passed (the click-test of 9 Dec): no Finish booking email; the team says
  // whether they came
  const over = datesOver({ stage: stay.stage, checkOut: stay.check_out }, today())
  type Primary = { label: string; icon: 'check-circle' | 'chat' | 'check' | 'mail' | 'clock' | 'phone' | 'link'; href?: string; onClick?: () => void }
  const primary: Primary | null =
    toCheck && access.admin ? { label: 'Check payment', icon: 'check-circle', onClick: () => go('sty-pay') }
    // Postponed: the next thing is their new dates
    : stay.dates_pending_since && access.admin ? { label: 'Pick their new dates', icon: 'clock', onClick: () => go('sty-postponed') }
    // Arrived?: the daily job moved them On site on their arrival day; the team confirms (public.stay_arrived, logged)
    // Approved and their arrival day came without the deposit (the daily job leaves it; the morning summary says "you
    // decide"): an admin can still say they're here (stay_arrived takes Approved; the review of 9 Dec)
    : (arrivalToConfirm(stay) || over || (stay.stage === 'confirmed' && !!stay.check_in && stay.check_in <= today())) && access.admin ? { label: 'Confirm arrival', icon: 'check', onClick: () => void run('arrived', async () => await supabase.rpc('stay_arrived', { p_stay: stay.id })) }
    // They asked for other dates on their private link (Change your dates): answer it
    : askedOf(stay) && access.admin ? { label: 'Answer their dates', icon: 'clock', onClick: () => go('sty-asked') }
    : stay.stage === 'new' && wa ? { label: 'Reply on WhatsApp', icon: 'chat', href: wa, onClick: logWa }
    : stay.stage === 'new' && noWa && phone ? { label: 'Call them (no WhatsApp)', icon: 'phone', href: telLink(phone)!, onClick: logCall }
    : [...EARLY, 'waiting_list'].includes(stay.stage) && access.admin && stay.item_id && stay.check_in && stay.check_out ? { label: 'Approve', icon: 'check', onClick: () => { setDeciding(true); setTimeout(() => go('sty-deal'), 50) } }
    : stay.stage === 'confirmed' && finishFailed ? { label: 'Copy their private link', icon: 'link', onClick: () => void copyLink() }
    : stay.stage === 'confirmed' && booker?.email && !finishSent ? { label: 'Email the Finish booking link', icon: 'mail', onClick: () => void run('link', () => fetch(`/api/stays/admin/${stay.id}/send-link`, { method: 'POST' })) }
    : closed ? null
    : { label: 'Set a next step', icon: 'clock', onClick: () => go('sty-next') }
  const roomRow = d.rooms.find(r => r.id === stay.item_id)
  const est = estimateOf(d)
  // One breakdown of the money for the whole page (lib/money.ts): the deal beats the estimate, Booked before has none
  const m = stayMoney(stay, d.payments, d.charges, est, x => money(x, stay.currency))
  // The private link by email, named by what goes out (as the send-link route chooses it; as on People): while there's
  // still something for them to do on it (not on site, not over, not a lead who never asked)
  const claim = d.payments.some(p => p.claimed_at && !p.checked_at)
  const linkEmail = !booker?.email || closed || stay.stage === 'on_site' || over || (stay.stage === 'lead' && !stay.answers?.apprentice) ? null
    : stay.stage === 'confirmed' ? (claim ? 'Email “Almost booked”' : 'Email the Finish booking link')
    : ['deposit_paid', 'fully_paid', 'arriving'].includes(stay.stage) ? ('due' in m && (m.due ?? 0) > 0 && !claim ? 'Email what’s still to pay' : 'Email “You’re coming!”')
    : stay.answers?.apprentice && !stay.check_in ? 'Email their application link' : 'Email their request link'
  const a = stay.answers ?? {}
  const prof = booker ? d.profiles.find(x => x.id === booker.profile_id) : undefined

  return (
    <div className="v4-page sty sty-stay">
      {/* A way back (the review of 9 Dec: only the side menu got you out) */}
      <p className="sty-sub"><Link href="/admin/people">← People</Link></p>
      <header className="sty-head">
        <h1 className="v4-ph__title">{booker ? fullName(booker) : 'A stay'}{d.people.length > 1 ? ` + ${d.people.length - 1}` : ''}</h1>
        <p className="sty-sub">
          <StatusPill status={statusOf(stay.stage, stay.closed_as, stay.booked_before, stay.arrived_at)} /> <span>{stay.dates_pending_since ? 'Postponed, new dates to pick' : <>{dates(stay.check_in, stay.check_out)}{n ? ` · ${n} nights` : ''}</>}</span> <span className="sty-ref">{stay.ref}</span>
        </p>
        {shortRequest(MIN_STAY, stay, isCampsite(d.rooms.find(r => r.id === stay.item_id) ?? {})) && <div className="sty-taken"><MinStayNote /></div>}
        {over && access.admin && <p className="sty-sub">Their last night has passed and nobody marked them arrived. If they came, press Confirm arrival (they move to Departed the next morning). If not, choose Cancelled under More (no email is sent).</p>}
        <div className="sty-actions">
          {primary && <Button size="sm" icon={primary.icon} href={primary.href} onClick={primary.onClick} disabled={!!busy}>{primary.label}</Button>}
          {wa && primary?.href !== wa && <Button size="sm" variant={primary ? 'secondary' : 'primary'} icon="chat" href={wa} onClick={logWa}>WhatsApp</Button>}
          {noWa && phone && <>{primary?.href !== telLink(phone) && <Button size="sm" variant="secondary" icon="phone" href={telLink(phone)!} onClick={logCall}>Call</Button>}<Button size="sm" variant="secondary" icon="chat" href={smsLink(phone)!}>Text</Button></>}
          <details className="sty-more" ref={more} open={moreOpen} onToggle={e => setMoreOpen(e.currentTarget.open)}>
            <summary className="v4-btn v4-btn--secondary v4-btn--sm"><span>More</span></summary>
            <div className="sty-more__menu">
              {linkEmail && primary?.label !== linkEmail && <Button size="sm" variant="secondary" icon="mail" disabled={!!busy} onClick={() => run('link', () => fetch(`/api/stays/admin/${stay.id}/send-link`, { method: 'POST' }))}>{linkEmail}</Button>}
              {booker && !booker.is_child && !closed && primary?.icon !== 'link' && <Button size="sm" variant="secondary" icon="link" disabled={!!busy} onClick={() => void copyLink()}>Copy their private link</Button>}
              {/* Into the portal without the payment step: a walk-in, cash, WhatsApp only (Roux, 21 Dec 2026). Booked before,
                  a bed booked, and their link asks only for their answers and the agreements (public.stay_skip_payment) */}
              {access.admin && !closed && !stay.booked_before && stay.check_in && stay.check_out && (stay.item_id || stay.booking_id) && (
                <Button size="sm" variant="secondary" icon="check" disabled={!!busy} onClick={() => {
                  if (!window.confirm('Skip the payment for this stay? It is booked now and their link only asks for their answers and the agreements. Record any money they paid in Deal and payment.')) return
                  setMoreOpen(false); void run('skip', async () => await supabase.rpc('stay_skip_payment', { p_stay: stay.id }))
                }}>Skip payment</Button>
              )}
              {/* Postponed or cancelled with the deposit kept: the room goes, the money stays, new dates later (Alban, 26 Dec) */}
              {access.admin && POSTPONABLE.includes(stay.stage) && !stay.dates_pending_since && (
                <Button size="sm" variant="secondary" icon="clock" disabled={!!busy} onClick={() => {
                  if (!window.confirm('Postpone this stay? Its room is let go and its dates are cleared. What they paid stays with the stay, and you pick new dates later. No email is sent.')) return
                  setMoreOpen(false); void run('postpone', async () => await supabase.rpc('stay_postpone', { p_stay: stay.id }))
                }}>Postpone (dates to pick later)</Button>
              )}
              {meetLink && [...EARLY, 'waiting_list'].includes(stay.stage) && <Button size="sm" variant="secondary" icon="calendar" onClick={() => { void navigator.clipboard?.writeText(meetLink); void supabase.from('stay_events').insert({ stay_id: stay.id, kind: 'call', body: 'Copied the Meet booking link' }) }}>Copy the Meet link</Button>}
              {stages.length > 1 && (
                <label className="sty-stage">
                  <span className="sr-only">Change the status</span>
                  <select className="v4-select" value={stay.stage} disabled={!!busy} onChange={e => changeStage(e.target.value)}>
                    {stages.map(s => <option key={s} value={s}>{s === stay.stage ? `Status: ${STATUS_LABEL[statusOf(stay.stage, stay.closed_as, stay.booked_before, stay.arrived_at)]}` : s === backTo ? `Not arrived yet (back to ${STAGE_LABEL[s]})` : `Change to ${STAGE_LABEL[s]}`}</option>)}
                  </select>
                </label>
              )}
            </div>
          </details>
        </div>
        {emailed && <p className="sty-sub" role="status">Email sent, with a fresh private link.</p>}
        {link && <LinkBox link={link} wa={wa} onClose={() => setLink('')} />}
        <Oops error={error} at={['link', 'stage', 'copy', 'arrived', 'skip', 'postpone']} />
      </header>

      {/* Sections in Sonia's order: About them · Contact · Accommodation · Work-trade · Deal and payment · Next step · Log */}
      <div className="sty-grid">
        <div className="sty-main">
          {stay.dates_pending_since && <PostponedCard d={d} admin={access.admin} busy={busy} run={run} error={error} />}
          {askedOf(stay) && <AskedDatesCard d={d} admin={access.admin} busy={busy} run={run} error={error}
            changeFirst={() => { setEditingRoom(true); setTimeout(() => go('sty-room'), 50) }} />}
          <Section icon="user" title="About them">
            {booker && d.photos?.[booker.id] && (
              // The photo sent with the booking (private: the team sees it by a signed link)
              <img className="sty-photo" src={d.photos[booker.id]} alt={`Photo of ${fullName(booker)}`} />
            )}
            <dl className="sty-dl">
              <dt>What they&apos;re doing in life</dt><dd>{a.about || <span className="sty-quiet">Not said</span>}</dd>
              <dt>What brings them</dt><dd>{a.what_brings_you || <span className="sty-quiet">Not said</span>}</dd>
              {LIVING_QUESTIONS.map(q => a[q.key] ? <Fragment key={q.key}><dt>{q.short}</dt><dd>{a[q.key]}</dd></Fragment> : null)}
              <dt>How they heard</dt><dd>{sourceLabel(stay.source_channel, stay.source_note, null, a.heard_from)}{stay.source_channel && stay.source_note && !campSite(stay.source_note) ? ` · ${stay.source_note}` : ''}{stay.entered_via === 'hand' ? ' (added by hand)' : stay.entered_via === 'portal' && stay.source_channel !== 'portal' ? ' (Stay with us, from the portal)' : ''}</dd>
              <dt>Shown to members</dt><dd>{a.show_profile === true ? 'Yes' : a.show_profile === false ? 'No' : prof ? (prof.approved ? 'In Members' : 'Not yet') : 'No profile yet'}</dd>
              {/* A row like the others (the coordinator's phone check: it was a bigger full-width line) */}
              {d.otherStays.length > 0 && <><dt>Stayed before</dt><dd>{d.otherStays.map(o => <Link key={o.id} href={`/admin/stays/${o.id}`}>{dates(o.check_in, o.check_out)} ({STAGE_LABEL[o.stage]})</Link>).reduce<React.ReactNode[]>((acc, x, i) => (i ? [...acc, ', ', x] : [x]), [])}</dd></>}
            </dl>
            {access.admin && <AboutEditor d={d} busy={busy} run={run} error={error} />}
          </Section>

          <Section icon="chat" title="Contact">
            <dl className="sty-dl">
              <dt>Email</dt><dd>{booker?.email ? <a href={`mailto:${booker.email}`}>{booker.email}</a> : <span className="sty-quiet">No email</span>}</dd>
              {noWa
                ? <><dt>Phone</dt><dd>{phone ? <><a href={telLink(phone)!} onClick={logCall}>{showPhone(phone)}</a> <span className="sty-quiet">· No WhatsApp: call or text</span></> : <span className="sty-quiet">No number</span>}</dd></>
                : <><dt>WhatsApp</dt><dd>{phone && wa ? <a href={wa} target="_blank" rel="noopener" onClick={logWa}>{showPhone(phone)}</a> : <span className="sty-quiet">No number</span>}</dd></>}
              {phone && countryOf(phone) && <><dt>Country</dt><dd>{countryOf(phone)} <span className="sty-quiet">(from the number)</span></dd></>}
              <dt>Account</dt><dd>{prof ? (prof.account ? 'Has an account' : 'Placeholder profile') : 'No account yet'}{prof?.username && <> · <Link href={`/u/${prof.username}`}>Profile</Link></>}</dd>
              {booker && !booker.is_child && <><dt>Private link</dt><dd>{linkStatus(booker, d.events)}</dd></>}
              {a.keep_posted !== undefined && <><dt>News by email</dt><dd>{a.keep_posted ? 'Yes' : 'No'}</dd></>}
            </dl>
            {d.emergency.length > 0 && <p className="sty-quiet">Emergency: {d.emergency.map(em => [em.name, em.relation, em.phone && showPhone(em.phone)].filter(Boolean).join(' · ')).join('; ')}</p>}
          </Section>

          <Section id="sty-room" icon="bed" title="Accommodation">
            <div className="sty-place">
              {roomRow?.photo_url ? <img src={roomRow.photo_url} alt="" /> : <span className="sty-place__ph"><Icon name="bed" size={22} /></span>}
              <span>
                <b>{roomRow?.code ? `${roomRow.code} · ` : ''}{room ?? (stay.nothing_free ? 'Nothing they wanted was available' : 'No room yet')}</b>
                {/* The money is in Deal and payment, once (lib/money.ts): no second figure here */}
                <small>{dates(stay.check_in, stay.check_out)}{n ? ` · ${n} nights` : ''}</small>
                {stay.wish && <small>They&apos;d like: {stay.wish}</small>}
              </span>
            </div>
            {/* Several rooms, one after the other; moving asks first and can start on any day of the stay */}
            {d.legs.length > 1 && <ul className="pp-legs">{d.legs.map(l => { const x = d.rooms.find(q => q.id === l.item); return <li key={l.from}>{x ? `${x.code ? `${x.code} · ` : ''}${x.name}` : 'No room'} <span className="sty-quiet">{dates(l.from, l.to)}</span></li> })}</ul>}
            {access.admin && BOOKED.includes(stay.stage) && <div className="sty-row"><MoveButton who={{ stayId: stay.id, name: partyName(d.people) || stay.ref, stage: stay.stage, legs: d.legs }} today={todayKey(COMMUNITY_TZ)} /> <MoveButton split who={{ stayId: stay.id, name: partyName(d.people) || stay.ref, stage: stay.stage, legs: d.legs }} today={todayKey(COMMUNITY_TZ)} /> <FindRoom stayId={stay.id} /></div>}
            {clash.length > 0 && !closed && (
              <p className="sty-clash"><Result tone="attention">{clash.some(c => c.holds) ? 'Already booked' : 'Also wanted'}</Result>{' '}
                {'on some of these nights by '}
                {clash.map((c, i) => <span key={`${c.id}${c.check_in}`}>{i ? ', ' : ''}<Link href={`/admin/stays/${c.id}`}>{c.ref}</Link> ({STAGE_LABEL[c.stage]}, {dates(c.check_in, c.check_out)})</span>)}
              </p>
            )}
            {stay.booking_id && BOOKED.includes(stay.stage)
              ? <p className="sty-quiet">Booked in the calendar{stay.stage === 'confirmed' && stay.hold_until ? `, held until ${dayAt(stay.hold_until)}` : ''}. <Link href="/admin/bookings">Open in Bookings</Link></p>
              : stay.stage === 'not_coming' ? <p className="sty-quiet">Not booked: {stay.closed_as === 'declined' ? 'declined' : 'cancelled'}, so the bed is back on the calendar.</p>
              // Booked or here with no bed (added by hand, imported, its bed cancelled): book the one they asked for, or the
              // first free one of its kind (public.stay_assign_bed; Roux, 21 Dec 2026)
              : [...BOOKED, 'on_site'].includes(stay.stage) && access.admin && (
                <p className="sty-quiet">No bed booked yet.{' '}
                  <Button size="sm" variant="secondary" icon="bed" disabled={!!busy || !stay.item_id || !stay.check_in || !stay.check_out}
                    onClick={() => void run('bed', async () => await supabase.rpc('stay_assign_bed', { p_stay: stay.id }))}>Book a bed</Button>
                  {!stay.item_id && ' Pick a room or dorm below first.'}
                </p>
              )}
            <Oops error={error} at={['bed']} />
            <h3 className="sty-h3">Who&apos;s coming</h3>
            <ul className="sty-people">
              {d.people.map(p => {
                const c = d.contacts.find(x => x.person_id === p.id)
                return (
                  <li key={p.id}>
                    <b>{fullName(p)}{p.is_child ? `, ${p.age} (child)` : ''}</b>{p.is_booker && <Tag>Booker</Tag>}
                    {!p.is_booker && <small>{[p.email, c?.phone && showPhone(c.phone)].filter(Boolean).join(' · ')}</small>}
                  </li>
                )
              })}
            </ul>
            {a.camp_spot && <p className="sty-quiet">Where they’d camp: {CAMP_SPOTS[a.camp_spot]}</p>}
            {access.admin && <PeopleEditor d={d} busy={busy} run={run} error={error} />}
            {access.admin && <RoomEditor d={d} busy={busy} run={run} open={editingRoom} setOpen={setEditingRoom} />}
            <Oops error={error} at={['room']} />
          </Section>

          <Section icon="handshake" title="Work-trade">
            {stay.hours_per_week ? (
              <dl className="sty-dl">
                <dt>Hours a week</dt><dd>{stay.hours_per_week}</dd>
                {/* The rule in words; what it comes to is in Deal and payment, once */}
                <dt>Bed and food</dt><dd>{(() => {
                  const wt = workTradeOf(stay.hours_per_week, n)
                  // A deal the team made beats the price list's rule: don't restate the rule against it
                  if (m.kind === 'deal' || m.kind === 'note') return <>As agreed with the team</>
                  if (m.kind === 'elsewhere') return <>{m.label}</>
                  // An apprentice the team approved (Type: Apprentice) pays the apprentice price, food included
                  if (isApprentice(d.staff?.guest_type)) return <>An apprentice: {money(apprenticePerMonth(), stay.currency)} a month, food included</>
                  return wt.covered
                    ? <>Their hours pay for a dorm bed{wt.perDay ? `; food is ${money(wt.perDay, stay.currency)} a day` : ''}{roomRow && !(roomRow.tags ?? []).includes('dorm-bed') ? '. This place costs the difference from a dorm bed' : ''}</>
                    : (() => {
                      // Under 20 hours: every `everyHours` a week take `offPerMonth` off a month (lib/work-trade.ts › hoursOff)
                      // A stay too short for the dorm bed counts full hours as `fromHours` (wt.short)
                      const off = hoursOff(stay.hours_per_week, n || 30)
                      return off
                        ? <>They pay for the place, {money(off.perMonth, stay.currency)} off a month for {off.hours} hours a week ({wt.fromHours}+ hours{workTradeLength()} cover a dorm bed)</>
                        : <>They pay for the place ({wt.fromHours}+ hours a week{workTradeLength()} cover a dorm bed)</>
                    })()
                })()}{m.kind !== 'none' && m.kind !== 'elsewhere' && <> · <a href="#sty-deal" onClick={e => { e.preventDefault(); go('sty-deal') }}>see Deal and payment</a></>}</dd>
                <dt>Would help with</dt><dd>{stay.skills.length ? <span className="sty-seals">{stay.skills.map(sk => <span key={sk}><CircleSeal slug={circles.list.find(c => c.name === sk)?.slug} size={18} />{sk}</span>)}</span> : <span className="sty-quiet">Not said</span>}</dd>
                {d.staff?.guest_type && <><dt>Type</dt><dd>{GUEST_TYPE_LABEL[d.staff.guest_type as GuestType] ?? d.staff.guest_type}</dd></>}
                {d.staff?.role && <><dt>Role</dt><dd>{d.staff.role}</dd></>}
                <dt>Own job or projects</dt><dd>{a.daily_work ? DAILY[String(a.daily_work)] ?? String(a.daily_work) : <span className="sty-quiet">Not said</span>}</dd>
                <dt>Work exchange before</dt><dd>{a.exchange_experience || <span className="sty-quiet">Not said</span>}</dd>
              </dl>
            ) : <p className="sty-quiet">{stay.entered_via === 'hand' ? 'No hours a week recorded.' : 'No work-trade this stay.'}</p>}
            {access.admin && <WorkTradeEditor d={d} busy={busy} run={run} error={error} />}
          </Section>
        </div>

        <aside className="sty-side">
          <section id="sty-deal" className="v4-card sty-block">
            <h2 className="sty-h2 sty-sec-h"><Icon name="briefcase" size={18} /> Deal and payment</h2>
            <MoneyView m={m} stay={stay} payments={d.payments} />
            {stay.stage !== 'not_coming' && !stay.booked_before && <dl className="sty-dl sty-agreed"><dt>Agreements</dt><dd>{stay.agreed_at ? `Agreed ${dayAt(stay.agreed_at)} (version ${stay.agreements_version})` : 'Not yet'}</dd>{stay.agreed_at && <><dt>Signed</dt><dd><SignatureView name={stay.signed_name} path={stay.signature_path} /></dd></>}</dl>}
            {access.admin && !canDecide && !EARLY.includes(stay.stage) && stay.stage !== 'waiting_list' && (
              <MoneyForm d={d} m={m} busy={busy} run={run} error={error} />
            )}
            {canDecide && (deciding
              ? <Decide d={d} holdDays={holdDays} busy={busy} run={run} error={error}
                  changeRoom={() => { setEditingRoom(true); setTimeout(() => go('sty-room'), 50) }} />
              : stay.stage === 'confirmed'
                ? <><MoneyForm d={d} m={m} busy={busy} run={run} error={error} /><Button size="sm" variant="quiet" icon="check" onClick={() => setDeciding(true)}>Approve again (a new room or dates; emails them)</Button></>
                : <Button size="sm" variant="secondary" icon="check" onClick={() => setDeciding(true)}>Approve or decline</Button>)}
            {!stay.booked_before && <Charges d={d} admin={access.admin && !closed} busy={busy} run={run} error={error} />}
          </section>
          <div id="sty-pay"><Payments d={d} access={access} busy={busy} run={run} error={error} /></div>
          {[...BOOKED, 'left'].includes(stay.stage) ? <Section icon="tasks" title="Checklist"><GuestChecklist stayId={stay.id} today={todayKey(COMMUNITY_TZ)} fresh={d} /></Section> : null}
          <div id="sty-next"><NextStep d={d} busy={busy} run={run} error={error} /></div>
          <Log d={d} busy={busy} run={run} error={error} />
        </aside>
      </div>
    </div>
  )
}

/** A section card with an icon and a title (the stay page's order: Sonia, 28 Nov) */
function Section({ id, icon, title, children }: { id?: string; icon: IconName; title: string; children: React.ReactNode }) {
  return (
    <section id={id} className="v4-card sty-block">
      <h2 className="sty-h2 sty-sec-h"><Icon name={icon} size={18} /> {title}</h2>
      {children}
    </section>
  )
}

/** The country a WhatsApp number's code belongs to, for the commonest codes (shown as a hint) */
function countryOf(phone: string): string | null {
  const codes: [string, string][] = [
    ['+506', 'Costa Rica'], ['+507', 'Panama'], ['+505', 'Nicaragua'], ['+351', 'Portugal'], ['+353', 'Ireland'], ['+972', 'Israel'],
    ['+44', 'United Kingdom'], ['+49', 'Germany'], ['+33', 'France'], ['+34', 'Spain'], ['+39', 'Italy'], ['+31', 'Netherlands'],
    ['+41', 'Switzerland'], ['+43', 'Austria'], ['+45', 'Denmark'], ['+46', 'Sweden'], ['+47', 'Norway'], ['+32', 'Belgium'],
    ['+61', 'Australia'], ['+64', 'New Zealand'], ['+52', 'Mexico'], ['+54', 'Argentina'], ['+55', 'Brazil'], ['+56', 'Chile'],
    ['+57', 'Colombia'], ['+51', 'Peru'], ['+91', 'India'], ['+1', 'United States or Canada'],
  ]
  return codes.find(([c]) => phone.startsWith(c))?.[1] ?? null
}


/* Admins only: say yes (with the total, the deposit and how long the room is held) or no */
function Decide({ d, holdDays, busy, run, error, changeRoom }: { d: StayDetail; holdDays: number; busy: string; run: Run; error: ActionError | null; changeRoom: () => void }) {
  const s = d.stay
  const [total, setTotal] = useState(s.total_amount?.toString() ?? '')
  const [deposit, setDeposit] = useState(s.deposit_amount?.toString() ?? '')
  const [hold, setHold] = useState(String(holdDays))
  const [note, setNote] = useState(s.deal_note ?? '')
  const [payLink, setPayLink] = useState(s.pay_link ?? '')
  const [balanceLink, setBalanceLink] = useState(s.balance_link ?? '')
  const payMe = wisePayMe()
  const [reason, setReason] = useState('')
  const [declining, setDeclining] = useState(false)
  const ready = !!s.item_id && !!s.check_in && !!s.check_out
  const t = Number(total)
  // The estimate for every stay (Sonia's QA pass: "Use $X" showed only with work-trade): the place's price for these
  // dates, work-trade's part (lib/work-trade.ts, #128) and food, the same breakdown as Deal and payment (lib/money.ts)
  const est = estimateOf(d)
  const wt = est?.workTrade ?? null
  const suggest = est ? Math.round(est.total) : null
  const plan = est ? stayMoney({ ...s, total_amount: null, deal_note: null, booked_before: false }, [], [], est, x => money(x, s.currency)) : null
  const confirm = () => run('confirm', () => fetch(`/api/stays/admin/${s.id}/confirm`, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ total: t, deposit: deposit === '' ? defaultDeposit(t) : Number(deposit), holdDays: Number(hold) || holdDays, note: note || null, payLink, balanceLink }),
  }))
  return (
    <section className="v4-card sty-block sty-decide">
      <h2 className="sty-h2">{s.stage === 'confirmed' ? 'Approve again' : 'Approve or decline'}</h2>
      {!ready && <p className="sty-quiet">Pick a room and dates below first.</p>}
      <VolunteerNote key={`${s.check_in}${s.check_out}${s.hours_per_week}${d.staff?.guest_type}`} stayId={s.id} />
      {ready && d.bedTaken && (
        // The calendar would refuse Confirm: say so here, with the way out (a live test)
        <p className="sty-taken">
          <Result tone="attention">{d.bedTaken.refs.length
            ? `This room is already booked on some of these nights, by ${d.bedTaken.refs.join(', ')}.`
            : 'This room is already booked on some of these nights (in Bookings).'}</Result>
          <Button size="sm" variant="secondary" icon="bed" onClick={changeRoom}>Change room or dates</Button>
        </p>
      )}
      {d.closedOn && <div className="sty-taken"><ClosedNote on={d.closedOn} /></div>}
      {plan?.kind === 'estimate' && suggest !== null && (
        <div className="sty-suggest">
          <p className="sty-quiet">The estimate{wt || est?.hoursOff ? `, with ${s.hours_per_week} hours a week of work-trade` : ''}: {plan.lines.map(l => `${l.minus ? '− ' : ''}${money(Math.round(l.amount), s.currency)} ${l.label.charAt(0).toLowerCase()}${l.label.slice(1)}`).join(', ')} = <b>{money(suggest, s.currency)}</b>{plan.vat ? `, ${plan.vat}` : ''}.</p>
          {total !== String(suggest) && <Button size="sm" variant="quiet" onClick={() => { setTotal(String(suggest)); setDeposit(''); if (!note && wt) setNote(`${s.hours_per_week} hours a week of work-trade pay for a dorm bed; food ${money(wt.perDay, s.currency)} a day`); else if (!note && est?.hoursOff) setNote(`${est.hoursOff.hours} hours a week of work-trade: ${money(est.hoursOff.perMonth, s.currency)} off a month`) }}>Use {money(suggest, s.currency)}</Button>}
        </div>
      )}
      <div className="sty-form">
        <label>{totalLabel()}<input className="v4-input" inputMode="decimal" value={total} onChange={e => { setTotal(e.target.value); setDeposit('') }} placeholder="e.g. 1400" /></label>
        <label>Deposit<input className="v4-input" inputMode="decimal" value={deposit} onChange={e => setDeposit(e.target.value)} placeholder={t > 0 ? String(defaultDeposit(t)) : ''} /></label>
        <label>Hold, days<input className="v4-input" inputMode="numeric" value={hold} onChange={e => setHold(e.target.value)} /></label>
        <label className="sty-wide">Note on the deal (the guest sees it)<input className="v4-input" value={note} onChange={e => setNote(e.target.value)} placeholder="e.g. 25 hours a week of work-trade; food $20 a day" /></label>
        <label className="sty-wide">Wise payment link for the deposit{payMe ? ' (optional)' : ''}<input className="v4-input" type="url" value={payLink} onChange={e => setPayLink(e.target.value)} placeholder={payMe ? 'Made for you: leave empty' : 'https://wise.com/pay/…'} /></label>
        <label className="sty-wide">Wise link for the rest (optional)<input className="v4-input" type="url" value={balanceLink} onChange={e => setBalanceLink(e.target.value)} placeholder={payMe ? 'Made for you: leave empty' : 'https://wise.com/pay/…'} /></label>
        {/* Sonia, 1 Dec: each payment gets the community's Wise link with its amount filled in (lib/wise-link.ts) */}
        <p className="sty-quiet sty-wide">{payMe
          ? <>Leave these empty: the guest&apos;s Pay with Wise opens <b>{payMe.replace('https://', '')}</b> with the amount and <b>{s.ref}</b> filled in, for the deposit, the rest or the whole stay. Paste a link only to use a different one.</>
          : <>In Wise, put <b>{s.ref}</b> in each link&apos;s name, so the payment is easy to find. {paymentReady()
            ? 'Without a link the guest sees the account details.'
            : 'Not set up yet: the config has no Wise account details, so without a link the guest is told you\'ll send them on WhatsApp.'}</>}</p>
      </div>
      <div className="sty-row">
        <Button disabled={!ready || !!d.bedTaken || !(t >= 0) || total === '' || !!busy} onClick={confirm}>{busy === 'confirm' ? 'Approving…' : d.bedTaken ? 'Change the room first' : s.stage === 'confirmed' ? 'Approve again and email them' : 'Approve and email them'}</Button>
        {s.stage !== 'confirmed' && !declining && <Button variant="secondary" onClick={() => setDeclining(true)}>Decline</Button>}
      </div>
      <Oops error={error} at={['confirm']} />
      {declining && (
        <div className="sty-form">
          <p className="sty-quiet sty-wide">They get an email saying we can&apos;t host this stay. The reason stays with the team.</p>
          <label className="sty-wide">Why (for the team only)<input className="v4-input" value={reason} onChange={e => setReason(e.target.value)} /></label>
          <div className="sty-row">
            <Button variant="danger" disabled={!!busy} onClick={() => run('decline', () => fetch(`/api/stays/admin/${s.id}/decline`, {
              method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ reason }),
            }))}>Decline and email them</Button>
            <Button variant="quiet" onClick={() => setDeclining(false)}>Cancel</Button>
          </div>
          <Oops error={error} at={['decline']} />
        </div>
      )}
    </section>
  )
}

/* Admins: the room and dates (before the guest pays; confirming again moves the booking) */
function RoomEditor({ d, busy, run, open, setOpen }: { d: StayDetail; busy: string; run: Run; open: boolean; setOpen: (v: boolean) => void }) {
  const s = d.stay
  const supabase = createClient()
  const [item, setItem] = useState(s.item_id ?? '')
  const [inD, setIn] = useState(s.check_in ?? '')
  const [outD, setOut] = useState(s.check_out ?? '')
  // Approved with dates too: its room is booked, so both move together (the room has its own button)
  if (PAID_ON.includes(s.stage) || (s.stage === 'confirmed' && s.check_in)) return <DatesEditor d={d} busy={busy} run={run} open={open} setOpen={setOpen} />
  // A lead too: Approve asks for a room and dates first (the review of 9 Dec: the form pointed here and nothing showed)
  if (!['lead', 'new', 'talking', 'call_booked', 'waiting_list', 'confirmed'].includes(s.stage)) return null
  if (!open) return <Button size="sm" variant="quiet" onClick={() => setOpen(true)}>Change room or dates</Button>
  return (
    <div className="sty-form">
      <label className="sty-wide">Room<select className="v4-select" value={item} onChange={e => setItem(e.target.value)}><option value="">No room yet</option>{d.rooms.map(r => <option key={r.id} value={r.id}>{r.name}</option>)}</select></label>
      <label>Arrives<input className="v4-input" type="date" value={inD} onChange={e => setIn(e.target.value)} /></label>
      <label>Leaves<input className="v4-input" type="date" value={outD} onChange={e => setOut(e.target.value)} /></label>
      <div className="sty-row">
        <Button size="sm" disabled={!!busy || (!!inD && !!outD && inD >= outD)} onClick={() => run('room', async () => {
          const r = await supabase.from('stays').update({ item_id: item || null, check_in: inD || null, check_out: outD || null, nothing_free: item ? false : s.nothing_free }).eq('id', s.id)
          if (!r.error) await supabase.from('stay_events').insert({ stay_id: s.id, kind: 'note', body: `Room and dates changed${s.stage === 'confirmed' ? ': approve again to move the booking' : ''}` })
          return r
        })}>Save</Button>
        <Button size="sm" variant="quiet" onClick={() => setOpen(false)}>Cancel</Button>
      </div>
    </div>
  )
}

/* The guest asked for other dates on their private link (Change your dates; Sonia, 8 Dec): what it changes, and the
   answer. Approve moves the stay and its room (stay_change_dates) and, ticked by default, puts the price-list difference
   for the whole stay on the total; Change first opens Change dates with their dates; Decline keeps the dates. The guest
   gets an email either way. Admins answer; the hospitality lead sees it */
function AskedDatesCard({ d, admin, busy, run, error, changeFirst }: { d: StayDetail; admin: boolean; busy: string; run: Run; error: ActionError | null; changeFirst: () => void }) {
  const s = d.stay
  const asked = askedOf(s)!
  const [add, setAdd] = useState(true)
  const [declining, setDeclining] = useState(false)
  const [line, setLine] = useState('')
  const was = nights(s.check_in, s.check_out), now = nights(asked.checkIn, asked.checkOut)
  // The whole stay priced again with the new dates, minus as it is (lib/asked-dates.ts › priceChange)
  const before = estimateOf(d), after = stayEstimate({ ...d, stay: { ...s, check_in: asked.checkIn, check_out: asked.checkOut } })
  const change = before && after ? Math.round(after.total - before.total) : null
  const total = s.total_amount === null ? null : Number(s.total_amount)
  const canAdd = !!change && total !== null && !s.booked_before
  const next = canAdd ? Math.max(0, total! + change!) : null
  // Someone else's stay in the same bed on the new nights (the database refuses Approve then; Bookings made by hand
  // aren't stays, so Approve can still say so)
  const clash = clashesOf(byRoomOn(d.myRooms, asked.checkIn, asked.checkOut), d.sameRoom).filter(c => c.holds)
  const answer = (body: object) => run('asked', () => fetch(`/api/stays/admin/${s.id}/asked-dates`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }))
  return (
    <section id="sty-asked" className="v4-card sty-block sty-asked">
      <h2 className="sty-h2 sty-sec-h"><Icon name="calendar" size={18} /> They ask for other dates</h2>
      <dl className="sty-dl">
        <dt>Now</dt><dd>{dates(s.check_in, s.check_out)}{was ? ` · ${was} nights` : ''}</dd>
        <dt>Asked</dt><dd><b>{dates(asked.checkIn, asked.checkOut)}{now ? ` · ${now} nights` : ''}</b>{asked.at ? <span className="sty-quiet"> · {dayAt(asked.at)}</span> : null}</dd>
        {was && now && now < was && isShort(MIN_STAY, asked, isCampsite(d.rooms.find(r => r.id === s.item_id) ?? {})) && <><dt>Length</dt><dd>{minStayTeam(MIN_STAY)}</dd></>}
        {asked.note && <><dt>They wrote</dt><dd>“{asked.note}”</dd></>}
        <dt>Price</dt><dd>{change === null ? <span className="sty-quiet">No price list for this place: set the total in Deal and payment</span>
          : change === 0 ? 'The same, by the price list' : `About ${money(Math.abs(change), s.currency)} ${change > 0 ? 'more' : 'less'}, by the price list (the whole stay priced again)`}</dd>
      </dl>
      {clash.length > 0 && (
        <p className="sty-taken"><Result tone="attention">The bed is booked on some of those nights by {clash.map(c => c.ref).join(', ')}.</Result>
          {admin && <Button size="sm" variant="secondary" icon="bed" onClick={changeFirst}>Change their dates first</Button>}</p>
      )}
      <p className="sty-quiet">The nights aren&apos;t held until you approve.</p>
      {admin && <>
        {canAdd && (
          <label className="sty-tick">
            <input type="checkbox" checked={add} onChange={e => setAdd(e.target.checked)} />
            {change! > 0 ? `Add ${money(change!, s.currency)} to the total` : `Take ${money(-change!, s.currency)} off the total`} ({money(total!, s.currency)} → {money(next!, s.currency)})
          </label>
        )}
        <div className="sty-row">
          <Button size="sm" icon="check" disabled={!!busy} onClick={() => answer({ answer: 'approve', addToTotal: canAdd && add })}>{busy === 'asked' ? 'Saving…' : 'Approve'}</Button>
          <Button size="sm" variant="secondary" icon="calendar" disabled={!!busy} onClick={changeFirst}>Change their dates first</Button>
          {!declining && <Button size="sm" variant="quiet" disabled={!!busy} onClick={() => setDeclining(true)}>Decline</Button>}
        </div>
        {declining && (
          <div className="sty-form">
            <label className="sty-wide">A line to them (optional, in the email)<input className="v4-input" value={line} maxLength={500} onChange={e => setLine(e.target.value)} placeholder="e.g. The house is full from the 12th, sorry" /></label>
            <div className="sty-row">
              <Button size="sm" variant="danger" disabled={!!busy} onClick={() => answer({ answer: 'decline', line })}>Decline and tell them</Button>
              <Button size="sm" variant="quiet" onClick={() => setDeclining(false)}>Cancel</Button>
            </div>
          </div>
        )}
        <p className="sty-quiet">They get an email either way. {change && change < 0 && s.total_amount !== null ? 'Anything they paid over the new total is settled by hand.' : ''}</p>
        <Oops error={error} at={['asked']} />
      </>}
    </section>
  )
}

/* Postponed (public.stay_postpone; Alban, 26 Dec: "move their stay into pending dates, with deposit received"): it keeps
   its status and what they paid; admins pick new dates and a room (the old one first), which books it again
   (public.stay_pick_dates). The total stays: change it in Deal and payment if it should */
const POSTPONABLE: string[] = ['confirmed', 'deposit_paid', 'fully_paid']

function PostponedCard({ d, admin, busy, run, error }: { d: StayDetail; admin: boolean; busy: string; run: Run; error: ActionError | null }) {
  const s = d.stay
  const was = s.postponed_from
  const [inD, setIn] = useState('')
  const [outD, setOut] = useState('')
  const [room, setRoom] = useState(s.item_id ?? was?.item_id ?? '')
  const rooms = d.rooms.filter(r => r.is_active !== false || r.id === room)
  const roomName = (id: string | null | undefined) => { const r = d.rooms.find(x => x.id === id); return r ? (r.code ? `${r.code} · ${r.name}` : r.name) : null }
  const n = inD && outD && inD < outD ? nights(inD, outD) : null
  return (
    <section id="sty-postponed" className="v4-card sty-block">
      <h2 className="sty-h2">Postponed: new dates to pick</h2>
      <p className="sty-quiet">
        Since {dayAt(s.dates_pending_since!)}.{was?.check_in ? ` It was ${dates(was.check_in, was.check_out ?? null)}${roomName(was.item_id) ? ` in ${roomName(was.item_id)}` : ''}.` : ''} What they paid stays with the stay; the room was let go.
      </p>
      {admin && (
        <div className="sty-form">
          <label>Arrives<input className="v4-input" type="date" value={inD} onChange={e => setIn(e.target.value)} /></label>
          <label>Leaves<input className="v4-input" type="date" value={outD} min={inD || undefined} onChange={e => setOut(e.target.value)} /></label>
          <label className="sty-wide">Room
            <select className="v4-select" value={room} onChange={e => setRoom(e.target.value)}>
              <option value="">Pick a room</option>
              {rooms.map(r => <option key={r.id} value={r.id}>{roomName(r.id)}</option>)}
            </select>
          </label>
          <p className="sty-quiet sty-wide">{n ? `${n} nights. ` : ''}This books the room. If someone already has it on those nights, it says so. The total stays {s.total_amount != null ? money(s.total_amount, s.currency) : 'as it is'}: change it in Deal and payment if it should. No email is sent.</p>
          <div className="sty-row">
            <Button size="sm" disabled={!!busy || !inD || !outD || inD >= outD || !room} onClick={() => void run('pick', async () => await createClient().rpc('stay_pick_dates', { p_stay: s.id, p_check_in: inD, p_check_out: outD, p_item: room }))}>{busy === 'pick' ? 'Booking…' : 'Book these dates'}</Button>
          </div>
        </div>
      )}
      <Oops error={error} at={['pick']} />
    </section>
  )
}

/* Admins, once the stay is paid for (through On site): new dates, the room booking moving with them (stay_change_dates).
   Someone left early or stays longer (Protopia, 7 Dec). The room stays the same; the total too, until it's changed in
   Deal and payment */
const PAID_ON: string[] = ['deposit_paid', 'fully_paid', 'arriving', 'on_site']

function DatesEditor({ d, busy, run, open, setOpen }: { d: StayDetail; busy: string; run: Run; open: boolean; setOpen: (v: boolean) => void }) {
  const s = d.stay
  // Change first (they asked for other dates): starts from what they asked for
  const asked = askedOf(s)
  const [inD, setIn] = useState(asked?.checkIn ?? s.check_in ?? '')
  const [outD, setOut] = useState(asked?.checkOut ?? s.check_out ?? '')
  const booker = d.people.find(p => p.is_booker) ?? d.people[0]
  // Email the booker the new dates: on for a stay still to come, off once they're here (Sonia, 11 Dec)
  const [tell, setTell] = useState(s.stage !== 'on_site')
  if (!open) return <Button size="sm" variant="quiet" icon="calendar" onClick={() => setOpen(true)}>Change dates</Button>
  const onSite = s.stage === 'on_site'
  const same = inD === (s.check_in ?? '') && outD === (s.check_out ?? '')
  const n = inD && outD && inD < outD ? nights(inD, outD) : null
  const before = nights(s.check_in, s.check_out)
  return (
    <div className="sty-form">
      <label>Arrives<input className="v4-input" type="date" value={inD} max={onSite ? today() : undefined} onChange={e => setIn(e.target.value)} /></label>
      <label>Leaves<input className="v4-input" type="date" value={outD} min={inD || undefined} onChange={e => setOut(e.target.value)} /></label>
      <p className="sty-quiet sty-wide">
        {n && before && n !== before ? `${n} nights instead of ${before}. ` : ''}
        The room booking moves with the dates. The total stays {s.total_amount != null ? money(s.total_amount, s.currency) : 'as it is'}: change it in Deal and payment if it should.
        {onSite && outD && outD < today() ? ' They left already, so the stay moves to Departed.' : ''}
      </p>
      {booker?.email && <label className="sty-tick sty-wide"><input type="checkbox" checked={tell} onChange={e => setTell(e.target.checked)} /> Email {booker.first_name || 'the guest'} the new dates</label>}
      <div className="sty-row">
        <Button size="sm" disabled={!!busy || !inD || !outD || inD >= outD || same} onClick={() => run('room', () => fetch(`/api/stays/admin/${s.id}/dates`, {
          method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ checkIn: inD, checkOut: outD, tell: tell && !!booker?.email }),
        }))}>{busy === 'room' ? 'Saving…' : 'Save the dates'}</Button>
        <Button size="sm" variant="quiet" onClick={() => { setIn(s.check_in ?? ''); setOut(s.check_out ?? ''); setOpen(false) }}>Cancel</Button>
      </div>
    </div>
  )
}

function Payments({ d, access, busy, run, error }: { d: StayDetail; access: StayAccess; busy: string; run: Run; error: ActionError | null }) {
  const supabase = createClient()
  const [amount, setAmount] = useState('')
  // How it was paid: asked every time, so People's Payment method column says it (Sonia, 8 Dec)
  const [method, setMethod] = useState<PayMethod | ''>('')
  const open = async (path: string) => {
    const { data } = await supabase.storage.from('stay-payments').createSignedUrl(path, 300)
    if (data?.signedUrl) window.open(data.signedUrl, '_blank', 'noopener')
  }
  // Cancelled or declined with nothing paid: Deal and payment already says so, once
  if (d.stay.stage === 'not_coming' && d.payments.length === 0) return null
  return (
    <section className="v4-card sty-block">
      <h2 className="sty-h2">Payments</h2>
      {d.payments.length === 0 && <p className="sty-quiet">{d.stay.booked_before ? `None recorded here: ${moneyElsewhere().replace(/^Money/, 'the money is')}.` : 'Nothing paid yet.'}</p>}
      <ul className="sty-pays">
        {d.payments.map(p => (
          <li key={p.id}>
            <b>{money(p.amount, p.currency)} {p.kind === 'balance' ? 'the rest' : p.kind === 'full' ? 'whole stay' : 'deposit'}</b>
            <small>{[p.source === 'manual' ? `recorded by the team${p.method ? `, paid by ${PAY_METHOD_LABEL[p.method].toLowerCase()}` : ''}` : p.source === 'wise-email' ? 'from a Wise email' : p.source === 'wise' ? 'from Wise' : null, p.claimed_at && `says paid ${dayAt(p.claimed_at)}`, p.wise_seen ? `Wise: ${money(Number(p.wise_seen.amount), String(p.wise_seen.currency ?? p.currency))} ${p.wise_seen.reference ?? ''}` : null].filter(Boolean).join(' · ')}</small>
            {p.screenshot_path && <Button size="sm" variant="quiet" onClick={() => open(p.screenshot_path!)}>Screenshot</Button>}
            {p.checked_at ? <Result tone="good">{p.wise_seen && !p.checked_by ? 'Paid, seen in Wise' : 'Checked'} {dayAt(p.checked_at)}</Result>
              : access.admin ? <Button size="sm" disabled={!!busy} onClick={() => run('check', () => fetch(`/api/stays/admin/${d.stay.id}/check`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ payment: p.id }) }))}>Mark as checked</Button>
              : <Result tone="attention">To check</Result>}
          </li>
        ))}
      </ul>
      {/* Any stay past Approve, imported or on site too; not Booked before (its money is in the team's sheet) */}
      {access.admin && !d.stay.booked_before && !EARLY.includes(d.stay.stage) && !['waiting_list', 'not_coming'].includes(d.stay.stage) && (
        <div className="sty-row">
          <input className="v4-input sty-input" inputMode="decimal" value={amount} onChange={e => setAmount(e.target.value)} placeholder="Amount received" aria-label="Amount received" />
          <select className="v4-select sty-input sty-input--kind" value={method} onChange={e => setMethod(e.target.value as PayMethod | '')} aria-label="How it was paid">
            <option value="">Paid how?</option>
            {PAY_METHODS.map(m => <option key={m} value={m}>{PAY_METHOD_LABEL[m]}</option>)}
          </select>
          <Button size="sm" variant="secondary" disabled={!!busy || !(Number(amount) > 0) || !method} onClick={() => run('pay', async () => {
            const r = await fetch(`/api/stays/admin/${d.stay.id}/check`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ record: Number(amount), method }) })
            if (r.ok) { setAmount(''); setMethod('') }
            return r
          })}>Record and check</Button>
        </div>
      )}
      <Oops error={error} at={['check', 'pay']} />
    </section>
  )
}

const CHARGE_KIND: Record<StayChargeRow['kind'], string> = { food: 'Food', laundry: 'Laundry', other: 'Other' }

/**
 * Extra charges in Deal and payment (Sonia, 29 Nov: "we need a way to track food payments if they are not included in
 * price"): food, laundry or other, each an amount and a note, counted in Still to pay. Money for them comes in as a
 * payment like any other (Record and check, or the guest's "I paid"). Food has one-tap presets from the community's
 * rate (instance config stays.food.perDay: a day, a week, the whole stay). Admins add and remove; each is logged.
 * Where food is in every place's price (stays.food.inPrice; Protopia, Sonia 8 Dec: "food is included in the price of
 * accommodations except volunteers that are doing 20 hours a week", whose food is in their deal), food isn't offered:
 * a food charge would count it twice. One made before still shows and can be removed.
 */
function Charges({ d, admin, busy, run, error }: { d: StayDetail; admin: boolean; busy: string; run: Run; error: ActionError | null }) {
  const supabase = createClient()
  const { stay } = d
  const [open, setOpen] = useState(false)
  const foodInPrice = !!STAY_SETTINGS?.food.inPrice
  const [kind, setKind] = useState<StayChargeRow['kind']>(foodInPrice ? 'laundry' : 'food')
  const [amount, setAmount] = useState('')
  const [note, setNote] = useState('')
  const perDay = STAY_SETTINGS?.food.perDay ?? 0
  const n = nights(stay.check_in, stay.check_out)
  const presets = perDay > 0 && !foodInPrice ? [
    { label: `A day · ${money(perDay, stay.currency)}`, amount: perDay, note: 'a day' },
    { label: `A week · ${money(perDay * 7, stay.currency)}`, amount: perDay * 7, note: 'a week' },
    ...(n && n !== 1 && n !== 7 ? [{ label: `The whole stay, ${n} days · ${money(perDay * n, stay.currency)}`, amount: perDay * n, note: `${n} days` }] : []),
  ] : []
  if (!d.charges.length && !admin) return null
  const add = (c: { kind: StayChargeRow['kind']; amount: number; note: string }) => run('charge', async () => {
    const r = await supabase.from('stay_charges').insert({ stay_id: stay.id, kind: c.kind, amount: c.amount, currency: stay.currency, note: c.note.trim() || null })
    if (!r.error) { setAmount(''); setNote(''); setOpen(false) }
    return r
  })
  return (
    <div className="sty-charges">
      <h3 className="sty-h3">Extra charges</h3>
      {d.charges.length === 0 ? <p className="sty-quiet">{foodInPrice ? 'None. Laundry or anything else not in the total goes here. Food is in the price (for work-trade, in the deal).' : 'None. Food, laundry or anything else not in the total goes here.'}</p> : (
        <ul className="sty-pays">
          {d.charges.map(c => (
            <li key={c.id}>
              <b>{money(Number(c.amount), c.currency)} {CHARGE_KIND[c.kind].toLowerCase()}</b>
              {admin && <Button size="sm" variant="quiet" disabled={!!busy} onClick={() => { if (window.confirm(`Remove the ${CHARGE_KIND[c.kind].toLowerCase()} charge of ${money(Number(c.amount), c.currency)}?`)) void run('charge', async () => await supabase.from('stay_charges').delete().eq('id', c.id)) }}>Remove</Button>}
              {c.note && <small>{c.note}</small>}
            </li>
          ))}
        </ul>
      )}
      {admin && (open ? (
        <div className="sty-charge-form">
          {presets.length > 0 && <>
            <p className="sty-quiet">Food at {money(perDay, stay.currency)} a day, in one tap:</p>
            <div className="sty-row" role="group" aria-label="Food at the community's rate">
              {presets.map(p => <Button key={p.note} size="sm" variant="secondary" icon="bowl" disabled={!!busy} onClick={() => void add({ kind: 'food', amount: p.amount, note: p.note })}>{p.label}</Button>)}
            </div>
          </>}
          <div className="sty-form">
            <label>What<select className="v4-select" value={kind} onChange={e => setKind(e.target.value as StayChargeRow['kind'])}>
              {!foodInPrice && <option value="food">Food</option>}<option value="laundry">Laundry</option><option value="other">Other</option>
            </select></label>
            <label>Amount ({stay.currency})<input className="v4-input" inputMode="decimal" value={amount} onChange={e => setAmount(e.target.value)} placeholder="0" /></label>
            <label className="sty-wide">Note<input className="v4-input" value={note} maxLength={300} onChange={e => setNote(e.target.value)} placeholder="e.g. lunches, 12–18 Dec" /></label>
          </div>
          <div className="sty-row">
            <Button size="sm" disabled={!!busy || !(Number(amount) > 0)} onClick={() => void add({ kind, amount: Number(amount), note })}>Add the charge</Button>
            <Button size="sm" variant="quiet" onClick={() => setOpen(false)}>Cancel</Button>
          </div>
        </div>
      ) : <Button size="sm" variant="secondary" icon="plus" onClick={() => setOpen(true)}>Add a charge</Button>)}
      <Oops error={error} at={['charge']} />
    </div>
  )
}

function NextStep({ d, busy, run, error }: { d: StayDetail; busy: string; run: Run; error: ActionError | null }) {
  const supabase = createClient()
  const [text, setText] = useState(d.staff?.next_step ?? '')
  const [on, setOn] = useState(d.staff?.next_step_on ?? '')
  const changed = text !== (d.staff?.next_step ?? '') || on !== (d.staff?.next_step_on ?? '')
  return (
    <section className="v4-card sty-block">
      <h2 className="sty-h2">Next step</h2>
      <div className="sty-form">
        <label className="sty-wide">What<input className="v4-input" value={text} onChange={e => setText(e.target.value)} placeholder="e.g. Send the Meet link" /></label>
        <label>By<input className="v4-input" type="date" value={on} onChange={e => setOn(e.target.value)} /></label>
      </div>
      {changed && <Button size="sm" disabled={!!busy} onClick={() => run('next', async () => {
        const r = await supabase.from('stay_staff').upsert({ stay_id: d.stay.id, next_step: text || null, next_step_on: on || null })
        if (!r.error && text) await supabase.from('stay_events').insert({ stay_id: d.stay.id, kind: 'next_step', body: `${text}${on ? ` · by ${day(on)}` : ''}` })
        return r
      })}>Save</Button>}
      <Oops error={error} at={['next']} />
    </section>
  )
}

function Log({ d, busy, run, error }: { d: StayDetail; busy: string; run: Run; error: ActionError | null }) {
  const supabase = createClient()
  const [note, setNote] = useState('')
  const [kind, setKind] = useState<'note' | 'whatsapp' | 'call'>('note')
  // The newest lines, then Show all: no scroll box inside the page, which traps the thumb on a phone
  const [all, setAll] = useState(false)
  const shown = all ? d.events : d.events.slice(0, LOG_FIRST)
  return (
    <section className="v4-card sty-block">
      <h2 className="sty-h2">Log</h2>
      <div className="sty-row">
        <select className="v4-select sty-input sty-input--kind" value={kind} onChange={e => setKind(e.target.value as typeof kind)} aria-label="Kind">
          <option value="note">Note</option><option value="whatsapp">WhatsApp</option><option value="call">Call</option>
        </select>
        <input className="v4-input sty-input" value={note} onChange={e => setNote(e.target.value)} placeholder="What happened (the team only)" aria-label="Note" />
        <Button size="sm" disabled={!!busy || !note.trim()} onClick={() => run('note', async () => {
          const r = await supabase.from('stay_events').insert({ stay_id: d.stay.id, kind, body: note.trim() })
          if (!r.error) setNote('')
          return r
        })}>Add</Button>
      </div>
      <Oops error={error} at={['note']} />
      <ol className="sty-log">
        {shown.map(e => (
          <li key={e.id}>
            <small>{when(e.at)}{e.by ? ` · ${d.authors[e.by] ?? ''}` : ''}</small>
            <span><b>{EVENT_WORDS[e.kind] ?? e.kind}</b> {eventLine(e)}</span>
          </li>
        ))}
      </ol>
      {d.events.length > LOG_FIRST && (
        <Button size="sm" variant="quiet" onClick={() => setAll(!all)}>{all ? 'Show fewer' : `Show all ${d.events.length}`}</Button>
      )}
    </section>
  )
}
const LOG_FIRST = 5

/** The booker's signature on the agreements (Finish booking): the name they typed and their drawing, read by a signed
 *  link from the private stay-signatures bucket. Stays agreed before signatures came in say so. */
function SignatureView({ name, path }: { name: string | null; path: string | null }) {
  const [url, setUrl] = useState('')
  useEffect(() => {
    if (!path) return
    let live = true
    void createClient().storage.from('stay-signatures').createSignedUrl(path, 3600).then(({ data }) => { if (live && data?.signedUrl) setUrl(data.signedUrl) })
    return () => { live = false }
  }, [path])
  if (!path) return <span className="sty-quiet">{name ?? 'Agreed before signatures'}</span>
  return (
    <span className="sty-sig">
      {url ? <img src={url} alt={`Signature of ${name ?? 'the booker'}`} /> : <span className="sty-quiet">Loading…</span>}
      {name && <small>{name}</small>}
    </span>
  )
}

/** What a stay would cost by the price list: shared with the People side panel (estimate.ts) */
const estimateOf = (d: StayDetail) => stayEstimate(d)

/** Today in the community's zone, YYYY-MM-DD (On site is offered only once they can have arrived) */
/** "Total, incl. 10% VAT": a total the team types is what they pay in all (the estimate's "Use $X" is too) */
const totalLabel = (currency?: string) => `Total${currency ? ` (${currency})` : ''}${inclVat() ? `, ${inclVat()}` : ''}`

const today = () => {
  try { return new Intl.DateTimeFormat('en-CA', { timeZone: process.env.NEXT_PUBLIC_COMMUNITY_TIME_ZONE || 'UTC' }).format(new Date()) } catch { return new Date().toISOString().slice(0, 10) }
}

/** The money in Deal and payment: one breakdown (lib/money.ts). Cancelled: what was paid and what happens to it */
function MoneyView({ m, stay, payments }: { m: StayMoney; stay: StayDetail['stay']; payments: StayDetail['payments'] }) {
  const $ = (n: number) => money(n, stay.currency)
  const cancelled = stay.stage === 'not_coming'
  if (m.kind === 'elsewhere') return (
    <div className="sty-money">
      <p className="sty-money__big">{m.label}</p>
      <p className="sty-quiet">Booked before the portal kept stays: what they pay and have paid is in the sheet, not here. No reminders are sent.</p>
    </div>
  )
  const paidLine = m.paid > 0 && <><dt>Paid</dt><dd>{$(m.paid)}</dd></>
  if (cancelled) {
    const kinds = payments.filter(p => p.checked_at).map(p => (p.kind === 'deposit' ? 'deposit' : p.kind === 'balance' ? 'the rest' : 'whole stay'))
    return (
      <div className="sty-money">
        {m.paid > 0
          ? <><p className="sty-money__big">{$(m.paid)} paid{kinds.length ? ` (${[...new Set(kinds)].join(' and ')})` : ''}</p>
              <p className="sty-quiet">{stay.closed_as === 'declined' ? 'Declined' : 'Cancelled'}: nothing is refunded by the portal. Settle it with them (refund, or keep it for other dates) and write what you agreed in the log.</p></>
          : <p className="sty-quiet">{stay.closed_as === 'declined' ? 'Declined' : 'Cancelled'}: nothing was paid, nothing to settle.</p>}
        {m.kind === 'deal' && <p className="sty-quiet">The deal was {$(m.total)}{m.note ? ` (${m.note})` : ''}.</p>}
      </div>
    )
  }
  if (m.kind === 'deal') return (
    <dl className="sty-dl sty-money">
      <dt>Total</dt><dd><b>{$(m.total)}</b>{inclVat() && <span className="sty-quiet"> {inclVat()}</span>}{m.note && <span className="sty-quiet"> · {m.note}</span>}</dd>
      {m.deposit !== null && <><dt>Deposit</dt><dd>{$(m.deposit)}</dd></>}
      {m.extras > 0 && <><dt>Extras</dt><dd>{$(m.extras)}</dd></>}
      {paidLine}
      <dt>Still to pay</dt><dd>{m.due > 0 ? <b>{$(m.due)}</b> : <Result tone="good">Paid</Result>}</dd>
    </dl>
  )
  if (m.kind === 'note') return (
    <dl className="sty-dl sty-money">
      <dt>Deal</dt><dd>{m.note}</dd>
      <dt>Total</dt><dd><span className="sty-quiet">Not set yet: set it so what they pay shows everywhere.</span></dd>
      {m.extras > 0 && <><dt>Extras</dt><dd>{$(m.extras)}</dd></>}
      {paidLine}
      {m.due !== null && m.due > 0 && <><dt>Still to pay</dt><dd><b>{$(m.due)}</b> <span className="sty-quiet">(the extras)</span></dd></>}
    </dl>
  )
  if (m.kind === 'estimate') return (
    <div className="sty-money">
      <p className="sty-quiet">No deal yet. By the price list:</p>
      <dl className="sty-dl">
        {m.lines.map(l => <Fragment key={l.label}><dt>{l.label}</dt><dd>{l.minus ? '− ' : ''}{$(Math.round(l.amount))}</dd></Fragment>)}
        <dt>About</dt><dd><b>{$(Math.round(m.total))}</b>{m.vat && <span className="sty-quiet"> · {m.vat}</span>}</dd>
        {m.extras > 0 && <><dt>Extras</dt><dd>{$(m.extras)}</dd></>}
        {paidLine}
      </dl>
    </div>
  )
  return (
    <div className="sty-money">
      <p className="sty-quiet">No total yet{stay.item_id ? '' : ': pick a place and dates for an estimate'}.</p>
      {(m.extras > 0 || m.paid > 0) && <dl className="sty-dl">{m.extras > 0 && <><dt>Extras</dt><dd>{$(m.extras)}</dd></>}{paidLine}</dl>}
    </div>
  )
}

/**
 * Admins set or correct the money on any stay past Approve, without approving again (no email, the room stays): an
 * imported stay, someone on site, a deal agreed on WhatsApp. On a Booked before stay it moves the money into the portal.
 */
function MoneyForm({ d, m, busy, run, error }: { d: StayDetail; m: StayMoney; busy: string; run: Run; error: ActionError | null }) {
  const s = d.stay
  const [open, setOpen] = useState(false)
  const [total, setTotal] = useState(s.total_amount?.toString() ?? (m.kind === 'estimate' ? String(Math.round(m.total)) : ''))
  const [deposit, setDeposit] = useState(s.deposit_amount?.toString() ?? '')
  const [note, setNote] = useState(s.deal_note ?? '')
  if (s.stage === 'not_coming') return null
  const label = s.booked_before ? 'Keep the money here instead' : s.total_amount === null ? 'Set the money' : 'Change the money'
  if (!open) return <Button size="sm" variant={s.booked_before ? 'quiet' : 'secondary'} icon="pencil" onClick={() => setOpen(true)}>{label}</Button>
  const t = Number(total)
  return (
    <div className="sty-form sty-money-form">
      {s.booked_before && <p className="sty-quiet sty-wide">From now on the portal keeps this stay&apos;s money: Booked before the portal ends, and Still to pay shows everywhere. Record what they&apos;ve already paid in Payments.</p>}
      <label>{totalLabel(s.currency)}<input className="v4-input" inputMode="decimal" value={total} onChange={e => setTotal(e.target.value)} placeholder="e.g. 600" /></label>
      <label>Deposit<input className="v4-input" inputMode="decimal" value={deposit} onChange={e => setDeposit(e.target.value)} placeholder="None" /></label>
      <label className="sty-wide">Note on the deal (the guest sees it)<input className="v4-input" value={note} maxLength={500} onChange={e => setNote(e.target.value)} placeholder="e.g. 25 hours a week of work-trade; food $20 a day" /></label>
      <p className="sty-quiet sty-wide">No email is sent and the room stays as it is.</p>
      <div className="sty-row sty-wide">
        <Button size="sm" disabled={!!busy || total === '' || !(t >= 0) || (deposit !== '' && !(Number(deposit) >= 0 && Number(deposit) <= t))} onClick={() => void run('money', async () => {
          const r = await fetch(`/api/stays/admin/${s.id}/money`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ total: t, deposit: deposit === '' ? null : Number(deposit), note }) })
          if (r.ok) setOpen(false)
          return r
        })}>{busy === 'money' ? 'Saving…' : 'Save'}</Button>
        <Button size="sm" variant="quiet" onClick={() => setOpen(false)}>Cancel</Button>
      </div>
      <div className="sty-wide"><Oops error={error} at={['money']} /></div>
    </div>
  )
}

/** A fresh private link, to send by hand (WhatsApp when email fails). Copied already when the browser allows it */
function LinkBox({ link, wa, onClose }: { link: string; wa: string | null; onClose: () => void }) {
  const [copied, setCopied] = useState(false)
  const text = `Here is your private link to your stay: ${link}`
  return (
    <div className="sty-linkbox" role="status">
      <p className="sty-quiet">A new private link (it opens their stay: send it only to them). The log notes that you made one, never the link.</p>
      <div className="sty-row">
        <input className="v4-input sty-input" readOnly value={link} aria-label="Their private link" onFocus={e => e.target.select()} />
        <Button size="sm" variant="secondary" icon="link" onClick={() => { void navigator.clipboard?.writeText(link).then(() => setCopied(true)).catch(() => {}) }}>{copied ? 'Copied' : 'Copy'}</Button>
        {wa && <Button size="sm" variant="secondary" icon="chat" href={`${wa}${wa.includes('?') ? '&' : '?'}text=${encodeURIComponent(text)}`}>Send on WhatsApp</Button>}
        <Button size="sm" variant="quiet" onClick={onClose}>Done</Button>
      </div>
    </div>
  )
}
