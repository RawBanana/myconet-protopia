'use client'

/**
 * One person in a side panel, without leaving the table (Sonia, 28 Nov: "the database should also look much nicer like
 * airtable"). **Open stay page** first, then the stay's answers "intuitively divided by the sections", in the stay
 * page's names (Status · Accommodation · About them · Contact · Work-trade · Deal and payment · Next step, with
 * every action there, so an application is decided without leaving People), compact, each field changed where it stands
 * (StayFields.tsx); its left edge drags to make it wider (Roux, 21 Dec 2026); then where they are (the team's word
 * over the bookings) and the log. A room clash (another request on the same nights) shows on top. The stay is read from
 * `/api/stays/admin/<id>` when the panel opens; until then (or if that fails) the row's short facts show. Opened from
 * a Contacts row, an Applications to review card or a Calendar bar. On a phone it fills the screen.
 */
import BackLayer from '@/core/components/BackLayer'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useCallback, useEffect, useState } from 'react'
import { Icon, Result } from '@/core/components/v4'
import { createClient } from '@/core/lib/supabase/client'
import { COMMUNITY_TZ, dates, dayY, money, todayKey } from '../lib/show'
import GuestChecklist from '@/modules/guest-steps/GuestChecklist'
import { BOOKED } from '../lib/stages'
import { showPhone } from '../book/PhoneField'
import { moneyElsewhere } from '../lib/money'
import { MIN_STAY } from '../lib/config'
import { shortRequest } from '../lib/min-stay'
import { isCampsite } from '../lib/room-group'
import { MinStayNote } from './MinStayNote'
import { clashLine, clashesOf, type Clash } from '../lib/clash'
import type { StayDetail } from './admin-server'
import type { ContactRow } from './contacts-server'
import { Row, type Ctx } from './ContactsTable'
import { StatusPill } from './StatusPill'
import { statusOf } from '../lib/stages'
import { Sec } from './panel-parts'
import { StayFields } from './StayFields'
import { useKept } from './use-kept'
import '../panel.css'

import { PRESENCE, PresenceBadge } from './PresenceBadge'
import { EVENT_LABEL, eventBody } from '../lib/event-words'
import { foodPerDay } from '../lib/work-trade'
import { COL_LABEL, cell, type Col } from './SheetTable'
import { NO_WORK_TRADE, rowStatus } from './status-ui'
import { fmtDate } from '@/core/lib/format'

const EVENT = EVENT_LABEL

/** How wide the panel is: dragged from its left edge, remembered by this browser */
const WIDTH = { start: 460, min: 340, step: 40 }
const fitWidth = (w: number) => Math.round(Math.max(WIDTH.min, Math.min(w, Math.max(WIDTH.min, window.innerWidth * 0.75))))

/** `docked` (Bookings): on a computer the panel sits beside the page instead of over it, so another bar can be clicked */
export function PersonPanel({ r, ctx, stayId, decide = false, docked = false, onClose }: { r: ContactRow; ctx: Ctx; stayId?: string; decide?: boolean; docked?: boolean; onClose: () => void }) {
  const s = r.stay
  const openId = stayId ?? s?.id
  // The whole stay, as its page reads it; null while loading, false if it couldn't be read (the row's facts show)
  const [d, setD] = useState<StayDetail | null | false>(null)
  // Bumped after an action here (Check payment, Approve…), so the panel reads the stay again: the money and the log
  // followed only a reload before (re-test 29 Nov: "Deposit paid" but "Still to pay $390 · 1 to check")
  const [seen, setSeen] = useState(0)
  const [kept, setKept] = useKept('stay-panel-width', String(WIDTH.start))
  const [pulled, setPulled] = useState<number | null>(null)
  const width = pulled ?? (Number(kept) || WIDTH.start)
  useEffect(() => {
    if (!docked) return
    const root = document.documentElement
    root.style.setProperty('--pp-dock', `min(${width}px, 75vw)`)
    return () => { root.style.removeProperty('--pp-dock') }
  }, [docked, width])
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])
  useEffect(() => {
    if (!openId) return
    let live = true
    fetch(`/api/stays/admin/${openId}`, { cache: 'no-store' })
      .then(async (res): Promise<StayDetail | false> => (res.ok ? await res.json() as StayDetail : false))
      .then(x => { if (live) setD(x) }, () => { if (live) setD(false) })
    return () => { live = false }
  }, [openId, seen])
  // After a change to a field: read the stay again before the field says it's saved
  const reload = useCallback(async () => {
    if (!openId) return
    const res = await fetch(`/api/stays/admin/${openId}`, { cache: 'no-store' })
    if (res.ok) setD(await res.json() as StayDetail)
  }, [openId])
  // Opened to decide: once the stay has loaded (the sections move), bring Approve and Decline into view
  const loaded = d !== null
  useEffect(() => {
    if (!decide || !loaded) return
    const el = document.querySelector('.pp-sheet .ct-decide')
    el?.scrollIntoView({ block: 'center', behavior: 'smooth' })
  }, [decide, loaded, openId])
  const log = d ? d.events.slice(0, 10) : null
  // The stay's own status once it's read (a change here shows at once), unless the team's word says they're On site
  const status = d && r.presence?.kind !== 'on_site' ? statusOf(d.stay.stage, d.stay.closed_as, d.stay.booked_before, d.stay.arrived_at) : rowStatus(r)
  const actions = s ? <Row r={r} ctx={ctx} actionsOnly onDone={() => setSeen(n => n + 1)} /> : null

  return (
    <div className={`pp${docked ? ' pp--dock' : ''}`} role="dialog" aria-modal={docked ? undefined : true} aria-label={r.name}>
      {!docked && <BackLayer onBack={onClose} />}
      <button type="button" className="pp-scrim" aria-label="Close" onClick={onClose} />
      <aside className="pp-sheet" style={{ ['--pp-w' as string]: `${width}px` }}>
        <span className={`pp-pull${pulled !== null ? ' on' : ''}`} role="separator" aria-orientation="vertical" aria-label="Panel width" aria-valuenow={width} aria-valuemin={WIDTH.min} tabIndex={0}
          title="Drag to make the panel wider or narrower"
          onPointerDown={e => { if (e.button !== 0) return; e.preventDefault(); e.currentTarget.setPointerCapture(e.pointerId); setPulled(fitWidth(width)) }}
          onPointerMove={e => { if (pulled !== null) setPulled(fitWidth(window.innerWidth - e.clientX)) }}
          onPointerUp={() => { if (pulled !== null) setKept(String(pulled)); setPulled(null) }}
          onPointerCancel={() => setPulled(null)}
          onDoubleClick={() => setKept(String(WIDTH.start))}
          onKeyDown={e => {
            const by = e.key === 'ArrowLeft' ? WIDTH.step : e.key === 'ArrowRight' ? -WIDTH.step : 0
            if (by) { e.preventDefault(); setKept(String(fitWidth(width + by))) }
          }} />
        <header className="pp-head">
          {r.avatar ? <img src={r.avatar} alt="" /> : <i aria-hidden="true">{(r.name[0] ?? '?').toUpperCase()}</i>}
          <span className="pp-who"><b>{r.name}</b><span className="pp-tags"><StatusPill status={status} missing={s?.missing} /><PresenceBadge p={r.presence} /></span></span>
          <button type="button" className="pp-x" onClick={onClose} aria-label="Close"><Icon name="x" size={18} /></button>
        </header>
        {openId && (
          <div className="pp-open">
            <Link className="v4-btn v4-btn--primary v4-btn--sm" href={`/admin/stays/${openId}`}><span>Open stay page</span><Icon name="right" size={14} /></Link>
            {(r.profileId || r.personId) && <Link className="v4-btn v4-btn--secondary v4-btn--sm" href={`/people/${r.profileId ?? `s-${r.personId}`}`}><Icon name="user" size={14} /><span>Everything about them</span></Link>}
          </div>
        )}
        <div className="pp-body">
          {/* A room another request or stay wants on the same nights: before anything is decided */}
          {s && <PanelClash d={d || null} rowClash={s.clash} />}
          {(d ? shortRequest(MIN_STAY, d.stay, isCampsite(d.rooms.find(x => x.id === d.stay.item_id) ?? {})) : s?.short) && <MinStayNote />}
          {/* Status, Accommodation, then the stay page's other sections: About them · Contact · Work-trade · Deal and
              payment · Next step (with the actions) · then Where they are and the Log */}
          {s && d ? <StayFields d={d} ctx={ctx} actions={actions} reload={reload} /> : s ? <Facts r={r} loading={d === null} actions={actions} /> : (
            <Sec icon="chat" title="Contact">
              <dt>Email</dt><dd>{r.email ?? <span className="sty-quiet">No email</span>}</dd>
              <dt>Phone</dt><dd>{(r.phone && showPhone(r.phone)) || <span className="sty-quiet">No number</span>}</dd>
              <dt>Stay</dt><dd><span className="sty-quiet">No stay yet</span></dd>
            </Sec>
          )}
          {d && [...BOOKED, 'left'].includes(d.stay.stage) && (
            <section className="pp-sec">
              <h3><Icon name="tasks" size={14} /> Checklist</h3>
              <GuestChecklist stayId={d.stay.id} today={todayKey(COMMUNITY_TZ)} fresh={d} />
            </section>
          )}
          {r.profileId && (ctx.access.admin || ctx.access.host) && <Presence r={r} />}

          {openId && (
            <section className="pp-sec">
              <h3><Icon name="list" size={14} /> Log</h3>
              {log === null ? <p className="sty-quiet">{d === false ? 'Open the stay page for the log.' : 'Loading…'}</p> : log.length === 0 ? <p className="sty-quiet">Nothing logged yet.</p> : (
                <ol className="pp-log">
                  {log.map(e => (
                    <li key={e.id}><small>{logWhen(e.at)} · {EVENT[e.kind] ?? e.kind}</small>{e.body && <span>{eventBody(e.body)}</span>}</li>
                  ))}
                </ol>
              )}
              {d && log && d.events.length > log.length && <Link className="pp-more" href={`/admin/stays/${openId}`}>All {d.events.length} on the stay page</Link>}
            </section>
          )}
        </div>
      </aside>
    </div>
  )
}

/** "8 Mar, 14:05", with the year when it isn't this year ("8 Mar 2025, 14:05"), in the community's time zone like the
 *  stay page's Log (the browser's own zone showed 13:00 here for what the stay page showed as 06:00: live check, 4 Dec) */
function logWhen(iso: string): string {
  return fmtDate(iso, 'dayTime', { timeZone: COMMUNITY_TZ, yearIfOther: true })
}

/** Another stay wants this place on some of the same nights (lib/clash.ts, the stay page's rule): "Already booked 30 Nov –
 *  4 Dec by STAY-1007" / "Also wanted by …"; with `taken`, a room booking holds it too (admin-server.ts › bedTaken:
 *  bookings made in Bookings, which the stays don't cover), so Approve would be refused */
export function ClashLine({ clash, taken }: { clash: Clash[]; taken?: string[] | null }) {
  const line = clashLine(clash, dates)
  return (
    <p className="pp-clash" role="note"><Icon name="alert" size={14} />
      <span>{line ? <>{line}{clash.some(c => c.holds) ? ': Approve would be refused.' : ': only one can be approved.'} </> : null}
        {taken && !clash.some(c => c.holds) ? <>Room already booked on some of these nights{taken.length ? ` (${taken.join(', ')})` : ' (in Bookings)'}: Approve would be refused.</> : null}</span>
    </p>
  )
}

/** The panel's clash line: the stay page's check once the stay has loaded, the row's until then; not on a closed stay */
function PanelClash({ d, rowClash }: { d: StayDetail | null; rowClash?: Clash[] }) {
  const closed = d && ['left', 'not_coming'].includes(d.stay.stage)
  const clash = d ? clashesOf(d.myRooms, d.sameRoom) : rowClash ?? []
  const taken = d && !closed && ['lead', 'new', 'talking', 'call_booked', 'waiting_list'].includes(d.stay.stage) ? d.bedTaken?.refs ?? null : null
  if (closed || (!clash.length && !taken)) return null
  return <ClashLine clash={clash} taken={taken} />
}

/**
 * The row's facts in the same sections, while the stay loads (or if it couldn't be read): every field of the row
 * (Sonia, 28 Nov: "the table view doesn't show all fields when the side panel opens up"). A value nobody recorded says so.
 */
function Facts({ r, loading, actions }: { r: ContactRow; loading: boolean; actions: React.ReactNode }) {
  const s = r.stay!, x = r.sheet
  const v = (c: Col) => cell(r, c) || null
  const unknown = <span className="pp-unknown">not recorded</span>
  const quiet = (t: string) => <span className="sty-quiet">{t}</span>
  const row = (label: string, value: React.ReactNode) => <><dt>{label}</dt><dd>{value ?? quiet('–')}</dd></>
  const usd = (n: number | null | undefined) => (n === null || n === undefined ? null : money(n, s.currency))
  return (
    <>
      <Sec icon="user" title="About them">
        {row(COL_LABEL.source, r.cameFrom)}
        {loading && <><dt>Their answers</dt><dd>{quiet('Loading…')}</dd></>}
      </Sec>
      <Sec icon="chat" title="Contact">
        {row(COL_LABEL.email, r.email)}
        {row(COL_LABEL.phone, r.phone ? <>{showPhone(r.phone)}{r.noWhatsapp ? quiet(' · no WhatsApp') : null}</> : null)}
        {r.lastTouch && row('Last touch', `${r.lastTouch.what} · ${dayY(r.lastTouch.at.slice(0, 10))}`)}
      </Sec>
      <Sec icon="bed" title="Accommodation">
        {row('Code', s.ref)}
        {row('Dates', s.checkIn ? <>{dates(s.checkIn, s.checkOut)}{x?.nights ? ` · ${x.nights} nights` : ''}</> : 'No dates yet')}
        {row('Room', <>{s.room ?? (s.application ? `Apprentice application: ${s.application}` : s.nothingFree ? 'Nothing available (Waitlist)' : 'No room yet')}{x?.roomType && s.room !== x.roomType ? quiet(` · ${x.roomType}`) : null}{s.people > 1 ? ` · ${s.people} people` : ''}</>)}
        {x?.gender && row('Gender', x.gender)}
      </Sec>
      <Sec icon="handshake" title="Work-trade">
        {row(COL_LABEL.type, x ? <>{x.guestTypeLabel}{x.guestTypeSet ? '' : quiet(' · worked out from nights and hours')}</> : null)}
        {row(COL_LABEL.hours, x?.hours ? `${x.hours}` : x?.noWorkTrade ? quiet(NO_WORK_TRADE) : x?.guestType === 'volunteer' ? unknown : null)}
        {row('Bed and food', x?.elsewhere ? moneyElsewhere() : s.total !== null || x?.agreed ? 'As agreed with the team' : x?.apprentice ? `An apprentice: ${usd(x.apprentice)} a month, food included` : x?.covered ? `Their hours pay for a dorm bed · food ${usd(foodPerDay())} a day${x.owedNote === 'difference + food' ? ' · this place costs the difference' : ''}` : x?.hoursOff ? `Pays for the place, ${usd(x.hoursOff.perMonth)} off a month for ${x.hoursOff.hours} hours a week` : x?.hours ? 'Pays for the place' : null)}
      </Sec>
      <Sec icon="briefcase" title="Deal and payment">
        {x?.elsewhere ? row('Money', moneyElsewhere()) : <>
          {/* The same words as the stay page (lib/money.ts): a total, else "About" the price list's estimate */}
          {s.total !== null ? row(COL_LABEL.total, usd(s.total))
            : x?.estimate && x.toBePaid !== null ? row('About', <>{usd(x.toBePaid)}{x.vat ? quiet(` · ${x.vat}`) : null}</>)
            : row(COL_LABEL.total, x?.noAmount ? unknown : quiet('No total yet'))}
          {row(COL_LABEL.paid, x?.noAmount ? unknown : usd(x?.paid))}
          {s.total !== null && row('Still to pay', x?.noAmount ? unknown : usd(x?.toBePaid))}
          {r.money && row('Money', <Result tone={r.money.tone} icon={r.money.tone === 'neutral' ? null : undefined}>{r.money.label}</Result>)}
          {row(COL_LABEL.payMethod, v('payMethod'))}
        </>}
      </Sec>
      <NextStep text={r.nextStep} on={r.nextStepOn} actions={actions} />
    </>
  )
}

/** Next step, then the actions you can take now: the place to decide without leaving People */
function NextStep({ text, on, actions }: { text: string | null; on: string | null; actions: React.ReactNode }) {
  return (
    <section className="pp-sec pp-sec--facts">
      <h3><Icon name="clock" size={14} /> Next step</h3>
      <dl className="pp-dl"><dt>What</dt><dd>{text ? <>{text}{on ? ` · by ${dayY(on)}` : ''}</> : <span className="sty-quiet">None set</span>}</dd></dl>
      {actions}
    </section>
  )
}

/** Where they are, by the team's word: from the bookings (no override), on site, away, or a test account; with a note */
function Presence({ r }: { r: ContactRow }) {
  const router = useRouter()
  const [pick, setPick] = useState<'' | 'on_site' | 'away' | 'test'>(r.presence?.kind ?? '')
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState('')
  const changed = pick !== (r.presence?.kind ?? '')
  async function save() {
    setBusy(true); setMsg('')
    const { error } = await createClient().rpc('set_presence', { p_profile: r.profileId, p_presence: pick || null, p_note: note.trim() || null })
    setBusy(false)
    if (error) return setMsg(error.message)
    setNote(''); setMsg('Saved'); router.refresh()
  }
  return (
    <section className="pp-sec">
      <h3><Icon name="pin" size={14} /> Where they are</h3>
      {r.presence && <p className="sty-quiet">{PRESENCE[r.presence.kind]}: {r.presence.note}</p>}
      <div className="ct-choices" role="radiogroup" aria-label="Where they are">
        {([['', 'From bookings'], ['on_site', 'On site'], ['away', 'Away'], ['test', 'Test account']] as const).map(([k, label]) => (
          <button key={k} type="button" role="radio" aria-checked={pick === k} className={`ct-chip${pick === k ? ' on' : ''}`} onClick={() => setPick(k)}>{label}</button>
        ))}
      </div>
      {changed && (
        <div className="ct-line">
          <input className="v4-input" value={note} onChange={e => setNote(e.target.value)} maxLength={300} placeholder={pick ? 'Why, in a few words (required)' : 'Why (optional)'} aria-label="Why" />
          <button type="button" className="ct-chip ct-chip--go" disabled={busy || (!!pick && !note.trim())} onClick={() => void save()}>Save</button>
        </div>
      )}
      {msg && <p className={msg === 'Saved' ? 'sty-quiet' : 'ct-error'} role="status">{msg}</p>}
      <p className="sty-quiet">Test accounts are left out of every list and count; the change is logged.</p>
    </section>
  )
}
