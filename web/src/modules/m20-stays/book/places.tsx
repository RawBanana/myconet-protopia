'use client'

/**
 * The place first, then the dates (Sonia, 28 Nov: "people should be able to see all about the accommodation first -
 * popup with more info, photos etc. And maybe we should let them choose accommodation first and then dates - then if
 * it is not available - show me available in those dates - or choose again accommodation").
 * - PlaceCards: one card per kind (photo, one line, "from $X a night", More about it)
 * - PlacePop: the photos, description, what's included, prices, where it is, Choose this
 * - NotFree: the chosen kind is full on those dates: the kinds that are free, change dates, choose again, or none
 * A bed or room number is never asked: the team picks it at Confirm.
 */
import BackLayer from '@/core/components/BackLayer'
import { useEffect, useState } from 'react'
import { Icon } from '@/core/components/v4'
import { PhotoStrip } from '@/core/components/PhotoStrip'
import { STAY_RULES, estimateStay, fmtMoney, ratesFor } from '@/modules/m15-bookings/lib/pricing'
import { addMonth, freeFor, freeStretches, included, monthNights, shareOf, type KindInfo } from './kinds'
import { Thumb } from './Thumb'
import { fmtDate } from '@/core/lib/format'

/** What stands in for a place with no photo: a tree for a campsite, a bed for the rest */
const iconOf = (k: KindInfo) => (k.tags.includes('campsite') ? 'tree' as const : 'bed' as const)
const firstLine = (s: string | null) => (s ? s.split(/(?<=[.!?])\s|\n/)[0].trim() : '')
/**
 * Tax is added on top of the places' prices (stays.vatPercent), so the prices say so (the QA pass,
 * 29 Nov: "VAT is added silently"): the place step's line and the price table "plus 10% VAT", a total "incl. 10% VAT"
 */
const VAT = STAY_RULES.vatPercent
export const PLUS_VAT = VAT > 0 ? `plus ${VAT}% VAT` : ''
export const INCL_VAT = VAT > 0 ? `incl. ${VAT}% VAT` : ''
export const fromNight = (k: KindInfo, short = false) => {
  const p = k.prices
  const per = (unit: string) => (short ? `/${unit}` : ` a ${unit}`)
  if (!p) return 'Price on request'
  if (p.each && p.night !== undefined) return short ? `${fmtMoney(p.night)}/person/night` : `${fmtMoney(p.night)} a person a night`
  if (p.night !== undefined) return `from ${fmtMoney(p.night)}${per('night')}`
  if (p.week !== undefined) return `from ${fmtMoney(p.week)}${per('week')}`
  return p.month !== undefined ? `from ${fmtMoney(p.month)}${per('month')}` : 'Price on request'
}

export function PlaceCards({ kinds, chosen, onChoose, onMore }: {
  kinds: KindInfo[]; chosen: string; onChoose: (k: KindInfo) => void; onMore: (k: KindInfo) => void
}) {
  return (
    <div className="pl-cards">
      {kinds.map(k => {
        const on = k.name === chosen
        return (
          <div key={k.name} className={`pl-card${on ? ' on' : ''}`}>
            <button type="button" className="pl-card__pick" aria-pressed={on} aria-label={`${k.label}, ${fromNight(k)}${marksSay(k).length ? `, ${marksSay(k).join(', ').toLowerCase()}` : ''}`} onClick={() => onChoose(k)}>
              {/* From 640px the marks sit on the photo's corner, so the price keeps its whole line (the re-test, 29 Nov:
                  "from $100/nig…" at 1024 and 1280); on a phone's wide row they stay beside the price */}
              <span className="pl-card__pic">
                {k.photo ? <Thumb src={k.photo} sizes="(min-width: 1024px) 330px, (min-width: 640px) 46vw, 96px" /> : <span className="pl-card__ph"><Icon name={iconOf(k)} size={24} /></span>}
                <Marks k={k} />
              </span>
              <span className="pl-card__txt">
                <span className="pl-card__name"><b>{k.label}</b></span>
                {/* What tells one campsite from another is how many it takes */}
                {k.tags.includes('campsite') && k.capacity ? <small className="pl-card__line">Up to {k.capacity} people, own tents</small>
                  : k.description && <small className="pl-card__line">{firstLine(k.description)}</small>}
                <span className="pl-card__row"><small className="pl-card__price">{fromNight(k, true)}</small><Marks k={k} /></span>
              </span>
              {on && <span className="pl-card__on"><Icon name="check" size={16} /></span>}
            </button>
            <button type="button" className="pl-card__more" onClick={() => onMore(k)}>More about it <Icon name="right" size={14} /></button>
          </div>
        )
      })}
      <MarksKey kinds={kinds} />
    </div>
  )
}

export function PlacePop({ k, siteMapUrl, today, onChoose, onClose }: { k: KindInfo; siteMapUrl: string | null; today: string; onChoose: () => void; onClose: () => void }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', onKey)
    document.body.style.overflow = 'hidden'
    return () => { window.removeEventListener('keydown', onKey); document.body.style.overflow = '' }
  }, [onClose])
  const p = k.prices
  const row = (label: string, r: { night?: number; week?: number; month?: number } | undefined | null) => r && (r.night !== undefined || r.week !== undefined || r.month !== undefined) && (
    <tr><th scope="row">{label}</th><td>{r.night !== undefined ? fmtMoney(r.night) : '–'}</td><td>{r.week !== undefined ? fmtMoney(r.week) : '–'}</td><td>{r.month !== undefined ? fmtMoney(r.month) : '–'}</td></tr>
  )
  return (
    <div className="pl-pop" role="dialog" aria-modal="true" aria-label={k.label}>
      <BackLayer onBack={onClose} />
      <button type="button" className="pl-pop__scrim" aria-label="Close" onClick={onClose} />
      <div className="pl-pop__box">
        <button type="button" className="pl-pop__x" aria-label="Close" onClick={onClose}><Icon name="x" size={18} /></button>
        <div className="pl-pop__scroll">
          {k.photos.length > 0 ? <PhotoStrip className="pl-pop__photos" alt={k.label} photos={k.photos} /> : <span className="pl-pop__ph"><Icon name={iconOf(k)} size={32} /></span>}
          <div className="pl-pop__body">
            <h2>{k.label}</h2>
            {k.description && <p className="pl-pop__desc">{k.description}</p>}
            <h3>What&apos;s included</h3>
            <ul className="pl-pop__inc">{included(k).map(x => <li key={x}><Icon name="check" size={14} />{x}</li>)}</ul>
            {p && <>
              <h3>Prices</h3>
              <table className="pl-pop__prices">
                <thead><tr><th /><th>Night</th><th>Week</th><th>Month</th></tr></thead>
                <tbody>{row(p.each ? 'Each person' : p.two ? 'One person' : 'Price', p)}{p.two && !p.each && row('Two people', p.two)}</tbody>
              </table>
              {VAT > 0 && <p className="pl-pop__vat">Prices before {VAT}% VAT, which is added to the total.</p>}
            </>}
            {siteMapUrl && k.pin && <>
              <h3>Where it is</h3>
              <div className="pl-pop__map"><img src={siteMapUrl} alt={`Map of the land, with ${k.label} marked`} /><i style={{ left: `${k.pin.x}%`, top: `${k.pin.y}%` }} aria-hidden="true" /></div>
            </>}
            <h3>When it&apos;s available</h3>
            <Availability k={k} today={today} />
          </div>
        </div>
        <div className="pl-pop__foot"><button type="button" className="sb-go pl-pop__choose" onClick={onChoose}>Choose this</button></div>
      </div>
    </div>
  )
}

/** The chosen kind is full on some of those nights: what is free, change the dates, choose again, or none of these */
export function NotFree({ kind, kinds, checkIn, checkOut, adults, nothingFree, wish, onSwitch, onChangeDates, onChooseAgain, onNothingFree, onWish }: {
  kind: string; kinds: KindInfo[]; checkIn: string; checkOut: string; adults: number; nothingFree: boolean; wish: string
  onSwitch: (k: KindInfo, itemId: string) => void; onChangeDates: () => void; onChooseAgain: () => void
  onNothingFree: (on: boolean) => void; onWish: (w: string) => void
}) {
  const free = kinds.filter(k => k.name !== kind).map(k => ({ k, rooms: k.rooms.filter(r => freeFor(r, checkIn, checkOut)) })).filter(x => x.rooms.length)
  const est = (k: KindInfo) => estimateStay(ratesFor(k.prices, adults), new Date(`${checkIn}T00:00`), new Date(`${checkOut}T00:00`))
  return (
    <div className="pl-nf">
      <p className="pl-nf__say"><Icon name="alert" size={16} /> {kinds.find(k => k.name === kind)?.one ?? kind} isn&apos;t available on all those nights.</p>
      {free.length > 0 && <>
        <p className="sb-label">Available on these dates</p>
        <div className="pl-nf__list">
          {free.map(({ k, rooms }) => {
            const e = est(k)
            return (
              <button key={k.name} type="button" className="pl-nf__alt" onClick={() => onSwitch(k, rooms[0].id)}>
                {k.photo ? <Thumb src={k.photo} sizes="52px" /> : <span className="pl-card__ph"><Icon name={iconOf(k)} size={18} /></span>}
                <span><b>{k.label}</b><small>{e ? `About ${fmtMoney(Math.round(e.total))} in all${INCL_VAT ? `, ${INCL_VAT}` : ''}` : fromNight(k)}</small></span>
                <Icon name="right" size={16} />
              </button>
            )
          })}
        </div>
      </>}
      <div className="sb-row">
        <button type="button" className="sb-chip" onClick={onChangeDates}><Icon name="calendar" size={14} /> Change dates</button>
        <button type="button" className="sb-chip" onClick={onChooseAgain}><Icon name="left" size={14} /> Choose another place</button>
        <button type="button" className={`sb-chip${nothingFree ? ' on' : ''}`} aria-pressed={nothingFree} onClick={() => onNothingFree(!nothingFree)}>None of these work for me</button>
      </div>
      {nothingFree && <input className="v4-input" value={wish} onChange={e => onWish(e.target.value)} maxLength={500} placeholder="What would you like? Kind of room, budget, flexible dates" aria-label="What would you like?" />}
    </div>
  )
}

const dayMonth = (d: string) => fmtDate(d.slice(0, 10))

/** How far ahead the month arrows go: this month and the next eleven */
const AHEAD = 11

/**
 * A month of nights, with arrows to the months before and after (Sonia, 28 Nov: "i cannot see other months?"): available,
 * some available (how many, for a card of several places), booked; above it the available stretches in words. Says
 * "available", never "free", which reads as no charge next to prices (LEXICON).
 */
function Availability({ k, today }: { k: KindInfo; today: string }) {
  const now = today.slice(0, 7)
  // Open on the first month with an available night (the re-test, 29 Nov: "Available from 29 Nov" opened on December,
  // so those November nights weren't shown); fully booked all year, this month
  const [month, setMonth] = useState(() => {
    for (let n = 0; n <= AHEAD; n++) {
      const m = addMonth(now, n)
      if (monthNights(k.rooms, m, today).nights.some(x => !x.past && x.free > 0)) return m
    }
    return now
  })
  const { lead, nights } = monthNights(k.rooms, month, today)
  const many = k.rooms.length > 1
  // On next month, the words still count this month's last nights, so it never says "from 1 Dec" when 29 and 30 Nov are
  // open (the QA pass, 29 Nov)
  const before = month === addMonth(now, 1) ? monthNights(k.rooms, now, today).nights : []
  const stretches = freeStretches([...before, ...nights], dayMonth)
  const name = fmtDate(`${month.slice(0, 7)}-01`, month.slice(0, 4) === today.slice(0, 4) ? 'monthLong' : 'monthLongYear')
  return (
    <div className="pl-av">
      <div className="pl-av__head">
        <button type="button" className="pl-av__nav" aria-label="Month before" disabled={month <= now} onClick={() => setMonth(m => addMonth(m, -1))}><Icon name="left" size={16} /></button>
        <b aria-live="polite">{name}</b>
        <button type="button" className="pl-av__nav" aria-label="Month after" disabled={month >= addMonth(now, AHEAD)} onClick={() => setMonth(m => addMonth(m, 1))}><Icon name="right" size={16} /></button>
      </div>
      <p className="pl-av__say">{stretches.length ? <>Available {stretches.slice(0, 3).join(' · ')}{stretches.length > 3 ? ' · and more' : ''}</> : `Fully booked in ${name}: tell us your dates anyway.`}</p>
      <div className="pl-av__grid" role="img" aria-label={`Available nights in ${name}${stretches.length ? `: ${stretches.join(', ')}` : ': none'}`}>
        {['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'].map(d => <span key={d} className="pl-av__wd">{d}</span>)}
        {Array.from({ length: lead }, (_, i) => <span key={`b${i}`} aria-hidden="true" />)}
        {nights.map(n => {
          const cls = n.past ? 'past' : n.free === 0 ? 'taken' : many && n.free < k.rooms.length ? 'some' : 'free'
          return (
            <span key={n.day} className={`pl-av__d pl-av__d--${cls}`} title={n.past ? undefined : many ? `${n.free} of ${k.rooms.length} available` : n.free ? 'Available' : 'Booked'}>
              {Number(n.day.slice(8, 10))}
              {cls === 'some' && <small>{n.free}</small>}
            </span>
          )
        })}
      </div>
      <p className="pl-av__key"><i className="pl-av__d--free" /> Available{many && <><i className="pl-av__d--some" /> Some available (how many)</>}<i className="pl-av__d--taken" /> Booked</p>
    </div>
  )
}

const MARKS = [['desk', 'laptop', 'a desk', 'Desk'], ['private-bathroom', 'drop', 'a private bathroom', 'Own bathroom']] as const
const marksOf = (k: KindInfo) => MARKS.map(([tag, icon, what, word]) => {
  const share = shareOf(k, tag)
  return { tag, icon, word, share, say: share === 'all' ? (k.rooms.length > 1 ? `Each has ${what}` : `With ${what}`) : `Some have ${what}` }
}).filter(m => m.share !== 'none')
const marksSay = (k: KindInfo) => marksOf(k).map(m => m.say)

/** Small marks on a card: a desk, a private bathroom; faint when only some of its places have it. The key under the
 *  cards says what they mean (the QA pass, 29 Nov: they explained themselves only on hover); the card's name says it to
 *  a screen reader */
function Marks({ k }: { k: KindInfo }) {
  const marks = marksOf(k)
  if (!marks.length) return null
  return (
    <span className="pl-marks" aria-hidden="true">
      {marks.map(m => <span key={m.icon} className={`pl-mark${m.share === 'some' ? ' pl-mark--some' : ''}`} title={m.say}><Icon name={m.icon} size={14} /></span>)}
    </span>
  )
}

/** One line under the cards: what each mark means, only the marks some card has */
function MarksKey({ kinds }: { kinds: KindInfo[] }) {
  const used = MARKS.filter(([tag]) => kinds.some(k => shareOf(k, tag) !== 'none'))
  if (!used.length) return null
  return (
    <p className="pl-key" aria-hidden="true">
      {used.map(([tag, icon, , word]) => <span key={tag}><span className="pl-mark"><Icon name={icon} size={14} /></span>{word}</span>)}
      <span><span className="pl-mark pl-mark--some" />Faint: only some of them</span>
    </p>
  )
}