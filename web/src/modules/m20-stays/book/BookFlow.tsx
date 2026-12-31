'use client'

/**
 * Booking a stay (proposal module A): one question or one small group per phone screen, one line of help, one main
 * button. Two ways in, one flow: the public booking link (no account) and Plan a stay (signed in: what's known is
 * skipped). The same screens change a request from the private link (mode "edit").
 */
import BackLayer from '@/core/components/BackLayer'
import { Fragment, useEffect, useMemo, useRef, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { Icon, type IconName } from '@/core/components/v4'
import { Seal } from '@/core/components/v4/CircleSeal'
import { StayCalendar } from '@/modules/m15-bookings/StayCalendar'
import { fmtMoney } from '@/modules/m15-bookings/lib/pricing'
import { apprenticePerMonth, apprenticeProgram, apprenticeUrl, foodPerDay, hoursOff, hoursOffLine, lengthWords, longEnough, stayPrice, workTradeHours, workTradeLength, workTradeLine } from '../lib/work-trade'
import { COMMUNITY_NAME } from '@/core/lib/instance'
import { CAMP_SPOTS, campProblem, type CampSpot } from '../lib/camping'
import { closedHeld, closedHit, closedSay } from '../lib/closed-days'
import { MIN_STAY } from '../lib/config'
import { LIVING_QUESTIONS, livingMissing, type LivingAnswers } from '../lib/living-questions'
import { isShort, minStayAsk, minStayNote, minStayProblem } from '../lib/min-stay'
import { dates as showDates } from '../lib/show'
import type { BookData } from './book-server'
import { countRequest } from './VisitCount'
import { cardOf, chosenLabel, freeFor, fullNights, groupKinds, kindInfos, linkedFirst, oneIn, type KindInfo } from './kinds'
import { INCL_VAT, NotFree, PLUS_VAT, PlaceCards, PlacePop } from './places'
import { PhoneField, showPhone } from './PhoneField'
import { SummaryCard, type SummaryRow } from './SummaryCard'
import { PhotoPick } from './PhotoPick'
import '../book.css'
import { fmtDate } from '@/core/lib/format'

export interface Person { firstName: string; lastName: string; email: string; isChild: boolean; age: string }
export interface BookValues {
  checkIn: string; checkOut: string; itemId: string; nothingFree: boolean; wish: string
  /** They chose this bed or room themselves; otherwise any free one of its kind is fine */
  pickedUnit?: boolean
  /** The kind of place chosen first ("Glass house", "Female dorm"); the team picks the bed or room at Confirm */
  kind?: string
  booker: Person; others: Person[]; phone: string
  contribute: boolean | null; hoursPerWeek: number | null; skills: string[]; exchange: '' | 'yes' | 'no'; dailyWork: '' | 'no' | 'part_time' | 'full_time'
  /** With Yes to work exchange before: where and for how long (Sonia, 28 Nov: "if Yes, open a panel to explain it") */
  exchangeNote?: string
  /** Camping: where they'd like their tent */
  campSpot?: CampSpot
  /** "I don't have WhatsApp. This is my phone number" (Sonia, 28 Nov) */
  noWhatsapp?: boolean
  /** A photo of them (optional), squared and shrunk in the browser: a JPEG data URL, sent with a new request */
  photo?: string
  /** Shown to other members: on unless they make it private (Sonia, 28 Nov: "shared by default, click to make private") */
  about: string; whatBrings: string; living?: LivingAnswers; heardFrom: string; showProfile: boolean
  /** Your account: create it with the request (the default), or continue as a guest. The password is never kept here */
  account?: 'join' | 'guest'
  /** Reading about, or applying to, the apprentice program (Sonia, 6 Dec): its own short flow beside the booking. "Back
   *  to my booking" returns to `cameFrom`, the booking's step they left, with every answer kept */
  track?: 'apprentice'
  cameFrom?: number
  apprentice?: Application
}
/** The apprentice application's answers (sent as answers.apprentice): a month ("2027-03") or "flexible", up to 3 tracks */
export interface Application { start: string; tracks: string[]; scholarship: boolean; scholarshipNote: string }
type StepKey = 'dates' | 'room' | 'who' | 'time' | 'help' | 'contact' | 'about' | 'share' | 'check' | 'program' | 'apply'

const blankPerson = (isChild = false): Person => ({ firstName: '', lastName: '', email: '', isChild, age: '' })
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const PHONE = /^\+[1-9]\d{6,14}$/
/** As the server checks it (lib/account.ts): 8 to 72 characters */
const goodPassword = (p: string) => p.length >= 8 && p.length <= 72
/** "Yes: two months on a farm in Portugal", "Yes" or "No", in the field the profile uses (exchange_experience) */
export const experienceText = (x: BookValues['exchange'], note = '') => (x === 'yes' ? (note.trim() ? `Yes: ${note.trim()}` : 'Yes') : x === 'no' ? 'No' : '')
const cleanPhone = (v: string) => v.replace(/[\s().-]/g, '').replace(/^00/, '+')
/** Hours a week (Sonia, 28 Nov: "should be 25 hours instead of 30+"); a request that already says another number keeps it */
const HOURS = [5, 10, 15, 20, 25]
const blankApplication = (): Application => ({ start: '', tracks: [], scholarship: false, scholarshipNote: '' })
/** The next six months from today ("2027-01" …), for "When could you start?" */
/** A text's first sentence: the program's summary on its card ("Six months of …, then lead.") */
function firstSentence(text: string): string {
  return text.split(/(?<=[.!?])\s+/)[0] ?? text
}

function nextMonths(today: string): { key: string; label: string }[] {
  const [y, m] = today.split('-').map(Number)
  return Array.from({ length: 6 }, (_, k) => {
    const d = new Date(Date.UTC(y, m - 1 + k + 1, 1))
    const key = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`
    const label = fmtDate(d, d.getUTCFullYear() !== y ? 'monthYear' : 'month', { timeZone: 'UTC' })
    return { key, label }
  })
}

export function emptyValues(data: BookData, apprentice = false): BookValues {
  return {
    ...(apprentice && apprenticeProgram() ? { track: 'apprentice' as const, cameFrom: 0 } : {}),
    checkIn: data.prefill.checkIn ?? '', checkOut: data.prefill.checkOut ?? '', itemId: data.prefill.room ?? '', nothingFree: false, wish: '',
    booker: { ...blankPerson(), firstName: data.known?.firstName ?? '', lastName: data.known?.lastName ?? '', email: data.known?.email ?? '' },
    others: [], phone: data.known?.phone ?? '',
    contribute: null, hoursPerWeek: null, skills: [], exchange: '', exchangeNote: '', dailyWork: '',
    about: data.known?.about ?? '', whatBrings: data.known?.whatBrings ?? '', living: data.known?.living ?? {}, heardFrom: '', showProfile: true,
  }
}

export function BookFlow({ data, siteKey, mode = 'new', initial, token, onDone, apprentice: startApprentice = false }: {
  data: BookData
  siteKey: string
  mode?: 'new' | 'edit'
  /** Opened at the apprentice program (/book?apprentice=1, the website's link): its screen first, the booking a tap away */
  apprentice?: boolean
  initial?: BookValues
  /** The private link's token, to save changes (mode "edit") */
  token?: string
  onDone?: () => void
}) {
  const router = useRouter()
  const signedIn = !!data.known
  const [v, setV] = useState<BookValues>(() => initial ?? emptyValues(data, startApprentice))
  const set = <K extends keyof BookValues>(k: K, val: BookValues[K]) => setV(o => ({ ...o, [k]: val }))
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [sent, setSent] = useState<SentInfo | null>(null)
  const [turnstile, setTurnstile] = useState('')
  // The password lives only here: never in the answers kept for a reload (sessionStorage), so a reload asks for it again
  const [password, setPassword] = useState('')
  const [seePassword, setSeePassword] = useState(false)

  // What's known is skipped: signed in, the details screen asks only for a missing WhatsApp, or one saved without its
  // country code (an older contact: skipping the screen left no box, and Send request said the number was missing)
  const knownPhone = PHONE.test(cleanPhone(data.known?.phone ?? ''))
  // The apprentice program's own flow: about it, three questions, then the same details, about you and account screens
  const program = mode === 'new' ? apprenticeProgram() : null
  const applying = !!program && v.track === 'apprentice'
  const room = data.rooms.find(r => r.id === v.itemId) ?? null
  // One card per kind; the chosen kind (or the kind of a ?room= link) decides what the calendar shows
  const kinds = useMemo(() => linkedFirst(kindInfos(data.rooms), data.prefill.room), [data.rooms, data.prefill.room])
  // The card chosen; answers kept from before a card was split ("Glass house") fall back to the place's own card
  const chosen = (kinds.some(k => k.name === v.kind) ? v.kind : '') || (room ? cardOf(kinds, room.id)?.name ?? '' : '')
  const chosenKind = kinds.find(k => k.name === chosen) ?? null
  const isCamp = !!chosenKind?.tags.includes('campsite')
  // The two questions about daily life here: everyone but campers (lib/living-questions.ts)
  const asksLiving = applying || !isCamp
  const aboutKnown = signedIn && (data.known?.about ?? '').trim().length >= 3 && (data.known?.whatBrings ?? '').trim().length >= 3
    && !(asksLiving && livingMissing(data.known?.living ?? {}))
  const steps: StepKey[] = useMemo(() => {
    if (applying) {
      const a: StepKey[] = ['program', 'apply']
      if (!signedIn || !knownPhone) a.push('contact')
      if (!aboutKnown) a.push('about')
      if (!signedIn) a.push('share')
      a.push('check')
      return a
    }
    // The place first, then the dates (Sonia, 28 Nov)
    const s: StepKey[] = ['room', 'dates', 'who', 'time']
    if (v.contribute) s.push('help')
    if (!signedIn || !knownPhone || mode === 'edit') s.push('contact')
    if (!aboutKnown || mode === 'edit') s.push('about')
    // Your account, its own screen; signed in, they have one and chose who sees them when they joined
    if (!signedIn) s.push('share')
    s.push('check')
    return s
  }, [signedIn, aboutKnown, knownPhone, mode, v.contribute, applying])
  const [i, setI] = useState(mode === 'edit' ? steps.length - 1 : 0)
  const step = steps[Math.min(i, steps.length - 1)]
  // The bar and "Step 4 of 9" count the same screens, and the count never changes with an answer (the re-test, 29 Nov:
  // "Not this time" turned "of 9" into "of 8", and a phone's bar had 8 segments under "of 9"): Where to help keeps its
  // place after Time, marked skipped after "Not this time"
  const shownSteps = useMemo(() => {
    if (steps.includes('help') || !steps.includes('time')) return steps
    const t = steps.indexOf('time') + 1
    return [...steps.slice(0, t), 'help' as StepKey, ...steps.slice(t)]
  }, [steps])
  const at = shownSteps.indexOf(step)
  const total = shownSteps.length
  // Change from Check and send: Continue goes straight back to the summary, not through every step after it
  const [backToCheck, setBackToCheck] = useState(false)
  // A reload restores the answers from this tab; until then nothing shows, so Step 1 doesn't flash first
  const [restored, setRestored] = useState(mode !== 'new')
  const top = useRef<HTMLDivElement>(null)
  const content = useRef<HTMLDivElement>(null)
  // Opening the apprentice program from the first step keeps i at 0: the track changing scrolls up too
  useEffect(() => { top.current?.scrollTo({ top: 0 }); content.current?.scrollTo({ top: 0 }) }, [i, v.track])

  // A reload keeps the answers (the planning session's live test, 28 Nov): kept in this tab only, until sent
  const saveKey = useRef('')
  useEffect(() => {
    if (mode !== 'new') return
    saveKey.current = `stays-book:${window.location.pathname}`
    try {
      const saved = JSON.parse(sessionStorage.getItem(saveKey.current) ?? 'null') as { v?: Partial<BookValues>; i?: number } | null
      if (saved?.v) {
        const p = data.prefill
        const linked = p.room ? data.rooms.find(x => x.id === p.room) : null
        setV(o => ({ ...o, ...saved.v, ...(linked ? { itemId: linked.id, kind: cardOf(groupKinds(data.rooms), linked.id)?.name } : {}), ...(p.checkIn ? { checkIn: p.checkIn, checkOut: p.checkOut ?? '' } : {}) }))
        if (typeof saved.i === 'number' && saved.i > 0 && !startApprentice) setI(saved.i)
      }
    } catch { /* private browsing: nothing kept */ }
    setRestored(true)
  }, [mode, data.prefill, data.rooms, startApprentice])
  useEffect(() => {
    if (mode !== 'new' || !saveKey.current) return
    try { sessionStorage.setItem(saveKey.current, JSON.stringify({ v, i })) } catch { /* full or private */ }
  }, [mode, v, i])

  const adults = 1 + v.others.filter(p => !p.isChild).length
  // The calendar of a kind: a night is taken only when every bed or room of that kind is
  // Nights closed for a private event show as taken too; a request being changed keeps the nights it had
  const own = mode === 'edit' && initial ? { checkIn: initial.checkIn, checkOut: initial.checkOut } : undefined
  const calendarStays = useMemo(() => [...(chosenKind ? fullNights(chosenKind.rooms) : []), ...closedHeld(data.closed, own)],
    [chosenKind, data.closed, own?.checkIn, own?.checkOut]) // eslint-disable-line react-hooks/exhaustive-deps
  const closedOn = closedHit(data.closed, v, own)
  // Work-trade in words that fit the place: a dorm bed is paid by the hours; any other place costs the difference
  const isDorm = !!chosenKind?.tags.includes('dorm-bed')
  const tradeLine = isCamp
    ? `Work-trade: your hours pay for the campsite. Food is ${fmtMoney(foodPerDay())} a day.`
    : isDorm
    ? `Work-trade: your hours pay for the dorm bed. Food is ${fmtMoney(foodPerDay())} a day.`
    : `Work-trade: your hours pay for a dorm bed's price, so ${chosenKind ? oneIn(chosenKind) : 'your place'} costs only the difference. Food is ${fmtMoney(foodPerDay())} a day on top.`
  const [more, setMore] = useState<KindInfo | null>(null)
  /** A free place of the kind on those dates (the first), or none */
  const freeOf = (k: KindInfo | null, a: string, b: string) => (k ? k.rooms.find(x => freeFor(x, a, b))?.id ?? '' : '')
  // The place that will be asked for: the one already set if it's of the chosen kind and free on those dates, else any
  // free one of the kind (answers kept on a reload may have gone out of date); '' when the kind is full
  const placeId = (() => {
    if (v.nothingFree) return ''
    const ok = room && (!chosenKind || chosenKind.rooms.some(x => x.id === room.id)) && freeFor(room, v.checkIn, v.checkOut)
    return ok ? room.id : freeOf(chosenKind, v.checkIn, v.checkOut)
  })()
  const place = data.rooms.find(x => x.id === placeId) ?? null
  const choose = (k: KindInfo) => setV(o => ({ ...o, kind: k.name, itemId: freeOf(k, o.checkIn, o.checkOut) || (o.checkIn ? '' : k.rooms[0].id), pickedUnit: false, nothingFree: false }))

  function problem(k: StepKey): string {
    if (k === 'room' && !chosen && !v.nothingFree) return 'Choose a place, or tap "None of these work for me".'
    if (k === 'room' && v.nothingFree && !v.wish.trim()) return 'Tell us in one line what you would like.'
    if (k === 'dates' && !(v.checkIn && v.checkOut)) return 'Tap the day you arrive, then the day you leave.'
    if (k === 'dates' && closedOn) return 'Some of those nights are closed for a private event: pick other dates.'
    if (k === 'dates') { const p = minStayProblem(MIN_STAY, v, isCamp, own); if (p) return p }
    if (k === 'dates' && !v.nothingFree && !placeId) return `${chosenKind?.one ?? 'That place'} isn't free on all those nights: pick one that is, change the dates, or tell us what would work.`
    if (k === 'dates' && v.nothingFree && !v.wish.trim()) return 'Tell us in one line what you would like.'
    if (k === 'who') {
      // A campsite holds so many people, and the campground too (rooms leave this to the team)
      if (isCamp && chosenKind) {
        const p = campProblem(data.camp ?? { first: '', noticeDays: 0, room: [] }, 1 + v.others.length, chosenKind.capacity, v.checkIn, v.checkOut)
        if (p) return p
      }
      for (const p of v.others) {
        if (!p.firstName.trim()) return p.isChild ? 'Each child needs a first name.' : 'Each person needs a first name.'
        if (p.isChild && !(Number(p.age) >= 0 && Number(p.age) <= 17 && p.age !== '')) return `How old is ${p.firstName}?`
        if (!p.isChild && !p.email.trim()) return `${p.firstName} needs an email for their invite.`
        if (!p.isChild && !EMAIL.test(p.email.trim())) return `${p.firstName}'s email doesn't look complete: check it.`
      }
    }
    if (k === 'apply' && !v.apprentice?.start) return 'When could you start? Pick a month, or Flexible.'
    if (k === 'time' && v.contribute === null) return 'Choose yes or no.'
    if (k === 'time' && v.contribute && !v.hoursPerWeek) return 'How many hours a week?'
    if (k === 'contact') {
      if (!v.booker.firstName.trim()) return 'Tell us your first name.'
      if (!signedIn && !v.booker.email.trim()) return 'We need your email to send your private link.'
      if (!signedIn && !EMAIL.test(v.booker.email.trim())) return 'That email doesn\'t look complete (like name@example.com): check it.'
      if (!PHONE.test(cleanPhone(v.phone))) return v.noWhatsapp ? 'Your phone number, with its country.' : 'Your WhatsApp number, with its country.'
    }
    // Both questions about them are needed (Sonia, 28 Nov: "all these questions except photo should be required"); a request
    // made before keeps working when it's changed from the private link
    if (k === 'about' && mode === 'new' && v.about.trim().length < 3) return 'Tell us what you do and what you are working on: a line or two is plenty.'
    if (k === 'about' && mode === 'new' && v.whatBrings.trim().length < 3) return `Tell us what brings you to ${COMMUNITY_NAME}: a line or two is plenty.`
    if (k === 'about' && mode === 'new' && asksLiving) { const q = livingMissing(v.living ?? {}); if (q) return q.missing }
    const joining = mode === 'new' && !signedIn && v.account !== 'guest'
    if (k === 'share' && joining && !goodPassword(password)) return 'Choose a password of 8 characters or more, or continue as a guest.'
    if (k === 'check' && joining && !goodPassword(password)) return 'Choose your password again (the page forgot it), or continue as a guest.'
    if (k === 'check' && siteKey && mode === 'new' && !turnstile) return 'One moment: checking you are not a robot.'
    return ''
  }

  async function next() {
    const p = problem(step)
    if (p) {
      setError(p)
      // The field that needs an answer gets the focus
      if (step === 'about') document.getElementById(v.about.trim().length < 3 ? 'sb-about' : v.whatBrings.trim().length < 3 ? 'sb-brings' : `sb-${livingMissing(v.living ?? {})?.key}`)?.focus()
      if (step === 'share') document.getElementById('sb-acct-pass')?.focus()
      if (step === 'check' && steps.includes('share') && !p.startsWith('One moment')) setI(steps.indexOf('share'))
      return
    }
    setError('')
    // After a Change from the summary, straight back to it, unless a Yes on Time opened Where to help
    if (backToCheck && step !== 'check' && !(step === 'time' && v.contribute && !v.skills.length)) { setBackToCheck(false); return setI(steps.length - 1) }
    if (step !== 'check') return setI(i + 1)
    setBusy(true)
    const app = v.apprentice ?? blankApplication()
    const body = applying ? {
      apprentice: true,
      people: [{ ...v.booker, isChild: false, age: null }], phone: cleanPhone(v.phone),
      answers: {
        about: v.about, what_brings_you: v.whatBrings, ...v.living, heard_from: v.heardFrom, no_whatsapp: !!v.noWhatsapp,
        apprentice: { start: app.start, tracks: app.tracks, scholarship: app.scholarship, scholarship_note: app.scholarship ? app.scholarshipNote : '' },
        ...(signedIn ? {} : { show_profile: v.account === 'guest' ? false : v.showProfile, account: v.account === 'guest' ? 'guest' : 'join' }),
      },
      via: data.via.note, link: data.link, turnstile, ...(v.photo ? { photo: v.photo } : {}),
      ...(!signedIn && v.account !== 'guest' ? { password } : {}),
    } : {
      checkIn: v.checkIn, checkOut: v.checkOut, itemId: v.nothingFree ? null : placeId || null, nothingFree: v.nothingFree, wish: v.wish,
      people: [{ ...v.booker, isChild: false, age: null }, ...v.others.map(p => ({ ...p, age: p.isChild ? Number(p.age) : null, email: p.isChild ? '' : p.email }))],
      phone: cleanPhone(v.phone), contribute: !!v.contribute, hoursPerWeek: v.contribute ? v.hoursPerWeek : null, skills: v.contribute ? v.skills : [],
      answers: {
        about: v.about, what_brings_you: v.whatBrings, ...(asksLiving ? v.living : {}), daily_work: v.contribute ? v.dailyWork : '', exchange_experience: v.contribute ? experienceText(v.exchange, v.exchangeNote) : '',
        heard_from: v.heardFrom, no_whatsapp: !!v.noWhatsapp, ...(isCamp && v.campSpot ? { camp_spot: v.campSpot } : {}),
        // A guest's profile isn't shown to members; on site, people see their name and photo
        ...(signedIn ? {} : mode === 'new' ? { show_profile: v.account === 'guest' ? false : v.showProfile, account: v.account === 'guest' ? 'guest' : 'join' } : { show_profile: v.showProfile }),
      },
      via: data.via.note, link: data.link, turnstile, ...(mode === 'new' && v.photo ? { photo: v.photo } : {}),
      ...(mode === 'new' && !signedIn && v.account !== 'guest' ? { password } : {}),
    }
    const res = await fetch(mode === 'edit' ? `/api/stays/link/${token}/update` : '/api/stays/request', {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
    })
    const out = await res.json().catch(() => ({})) as { error?: string; link?: string | null; email?: string; waiting?: boolean; ref?: string; emailed?: boolean; application?: boolean }
    setBusy(false)
    if (!res.ok) {
      setError(out.error ?? 'Something went wrong. Please try again.')
      if (siteKey) (window as unknown as { turnstile?: { reset: () => void } }).turnstile?.reset()
      return
    }
    if (mode === 'edit') { onDone?.(); router.refresh(); return }
    if (!signedIn) countRequest(applying ? 'apprentice' : 'stay')
    try { sessionStorage.removeItem(saveKey.current) } catch { /* nothing kept */ }
    saveKey.current = ''
    setPassword('')
    setSent({ email: out.email ?? v.booker.email, link: out.link ?? null, waiting: !!out.waiting, noWhatsapp: !!v.noWhatsapp, ref: out.ref ?? null, guest: v.account === 'guest', emailed: out.emailed !== false, application: !!out.application })
  }

  if (sent) return <Sent sent={sent} />

  const title: Record<StepKey, string> = {
    dates: 'When would you like to come?',
    room: 'Where would you like to stay?',
    who: "Who's coming?",
    time: 'Would you like to contribute time to community operations?',
    help: 'Where would you like to help?',
    contact: signedIn ? (v.noWhatsapp ? 'Your phone' : 'Your WhatsApp') : 'Your details',
    // Sonia, 8 Dec: tell people this is how the community meets them (the first real guest wrote "pending" here)
    about: 'Introduce yourself',
    share: mode === 'edit' ? 'Who sees you' : 'Your account',
    check: mode === 'edit' ? 'Check your changes' : applying ? 'Check and send your application' : 'Check and send',
    program: 'The apprentice program',
    apply: 'Your application',
  }
  /** The short names on the desktop's progress bar (the coordinator's audit, 28 Nov: not only segments) */
  const stepName: Record<StepKey, string> = {
    // One or two short words each, so nine fit in one line on a laptop (the QA pass at 1280: "Who's c…")
    room: 'Place', dates: 'Dates', who: 'Who', time: 'Time', help: 'Help',
    contact: signedIn ? (v.noWhatsapp ? 'Phone' : 'WhatsApp') : 'Details', about: 'About', share: mode === 'edit' ? 'Sharing' : 'Account',
    check: mode === 'edit' ? 'Check' : 'Send',
    program: 'Program', apply: 'Apply',
  }
  const help: Record<StepKey, string> = {
    dates: chosen && !v.nothingFree ? `The calendar shows when ${chosenKind ? oneIn(chosenKind) : chosen} is available. Tap the day you arrive, then the day you leave.` : 'Tap the day you arrive, then the day you leave.',
    room: `Tap a place to choose it, or More about it for photos, prices and where it is.${PLUS_VAT ? ` Prices are ${PLUS_VAT}.` : ''}`,
    who: 'Someone with different dates books on their own.',
    // Sonia, 4 Dec: the dorm bed for the hours only from a month's stay; a shorter one keeps the every-5-hours discount
    time: [(isDorm ? workTradeLine(fmtMoney) : isCamp && workTradeHours() ? `From ${workTradeHours()} hours a week${workTradeLength()}, your hours pay for the campsite. Food is ${fmtMoney(foodPerDay())} a day.` : workTradeHours() ? `From ${workTradeHours()} hours a week${workTradeLength()}, your hours pay for a dorm bed: ${chosenKind ? oneIn(chosenKind) : 'another place'} costs the difference, plus ${fmtMoney(foodPerDay())} a day for food.` : null) ?? 'Discounts, or full work-trade for a dorm bed, depend on the hours.', hoursOffLine(fmtMoney) && `Under ${workTradeHours() ?? 20} hours${workTradeLength() ? ', or a shorter stay' : ''}: ${hoursOffLine(fmtMoney)}.`].filter(Boolean).join(' '),
    help: 'Pick any that fit. We\'ll talk it through.',
    contact: v.noWhatsapp ? "We'll call or text you within 48 hours." : "We'll write to you on WhatsApp within 48 hours.",
    about: `This is how ${COMMUNITY_NAME} meets you: the team reads it before writing to you. ${asksLiving ? 'The first two answers are on your profile if you share it, the last two never are' : "It's on your profile if you share it"}. A few lines are plenty.`,
    share: mode === 'edit' ? 'Choose whether other members see your profile. Your email, WhatsApp and stay details are only for the team.' : `Create your ${COMMUNITY_NAME} Portal account with this request, or continue as a guest.`,
    check: applying ? 'An application, not a booking: nothing to pay until the team says yes.' : "A request, not a commitment: you'll read and accept the agreements before paying.",
    program: program?.summary ?? '',
    apply: 'Three short questions. The team reads every application and gets back to you within a few days.',
  }
  const go = (k: StepKey) => { setError(''); if (step === 'check' && mode === 'new') setBackToCheck(true); setI(steps.indexOf(k)) }
  // The apprentice program, from the booking: its screen, and back to the very step they left, every answer kept
  // Their arrival day, when they picked one, is the first guess for "When could you start?"
  const openProgram = () => {
    setError(''); setBackToCheck(false)
    setV(o => {
      const month = o.checkIn?.slice(0, 7) ?? ''
      const guess = !o.apprentice?.start && nextMonths(data.today).some(m => m.key === month) ? { apprentice: { ...(o.apprentice ?? blankApplication()), start: month } } : {}
      return { ...o, ...guess, track: 'apprentice', cameFrom: i }
    })
    setI(0)
  }
  const backToBooking = () => { setError(''); setBackToCheck(false); setI(v.cameFrom ?? 0); setV(o => ({ ...o, track: undefined })) }
  const app = v.apprentice ?? blankApplication()
  const setApp = (a: Partial<Application>) => setV(o => ({ ...o, apprentice: { ...(o.apprentice ?? blankApplication()), ...a } }))
  // Opened from the website's link, there's no booking to go back to yet
  const leaveLabel = startApprentice && !v.cameFrom ? 'Book a stay instead' : 'Back to my booking'
  const months = nextMonths(data.today)
  const startLabel = (k: string) => (k === 'flexible' ? 'Flexible' : months.find(m => m.key === k)?.label ?? k)
  // The program in three short facts, for its card on the hours step: "6 months minimum · 3–5 people · scholarships"
  const programFacts = program ? [program.months > 0 && `${program.months} months minimum`, program.group, program.scholarships && 'scholarships'].filter((f): f is string => !!f) : []
  // With 20+ hours a week the hours pay for a dorm bed and food is $20 a day (lib/work-trade.ts)
  const price = chosenKind && placeId ? stayPrice(chosenKind, data.rooms, adults, v.checkIn, v.checkOut, v.contribute ? v.hoursPerWeek : 0) : null
  const estimate = price ? { total: price.total } : null
  /** What these hours a week take off the stay (0 when nothing, or the place and dates aren't known yet) */
  const offFor = (h: number) => {
    const p = chosenKind && placeId ? stayPrice(chosenKind, data.rooms, adults, v.checkIn, v.checkOut, h) : null
    if (!p || p.base.nights <= 0) return 0
    // A month, the rule's own unit (Sonia, 8 Dec: "−$420 for 10 hours: for what time range?"); the box gives the stay's total
    return Math.max(0, Math.round((p.base.total - p.total) * 30 / p.base.nights))
  }
  // What the hours do, in words that add up (the QA pass, 29 Nov: "food included" when food is on top): a dorm bed is
  // only the food; another place is its price less a dorm bed's, plus the food
  const tradeNote = price?.workTrade ? (price.workTrade.dorm
    ? `the dorm bed for your hours, food ${fmtMoney(price.workTrade.perDay)} a day`
    : `${fmtMoney(Math.round(price.workTrade.credit + price.workTrade.food))} off for your hours, plus ${fmtMoney(Math.round(price.workTrade.food))} for food`)
    : price?.hoursOff ? `${fmtMoney(Math.round(price.hoursOff.amount))} off for ${price.hoursOff.hours} hours a week` : null
  /** VAT is in the total unless it's only food (a dorm bed on work-trade) */
  const vatSay = price && INCL_VAT && !price.workTrade?.dorm ? `, ${INCL_VAT}` : ''
  // The line under the answers says what's still missing, and goes once it's answered (the QA pass, 29 Nov: it stayed
  // and covered the calendar's answer). Check and send keeps what the server said.
  const shown = !error ? '' : step === 'check' ? error : problem(step)
  const nights = v.checkIn && v.checkOut ? Math.round((Date.parse(`${v.checkOut}T00:00Z`) - Date.parse(`${v.checkIn}T00:00Z`)) / 86400000) : 0
  const fullName = [v.booker.firstName, v.booker.lastName].filter(Boolean).join(' ')
  /** Check and send's rows about them, the same for a stay request and an apprentice application */
  const youRows: SummaryRow[] = [
    ...(steps.includes('contact') ? [{ icon: 'phone' as const, label: v.noWhatsapp ? 'You · phone (no WhatsApp)' : 'You', value: [fullName, showPhone(cleanPhone(v.phone)), signedIn ? null : v.booker.email].filter(Boolean).join(' · '), onEdit: () => go('contact'), full: true }] : []),
    ...(steps.includes('about') ? [{ icon: 'chat' as const, label: 'About you', value: [v.about, v.whatBrings, ...(asksLiving ? LIVING_QUESTIONS.map(q => v.living?.[q.key]) : [])].filter(Boolean).join(' · ') || 'Nothing yet', onEdit: () => go('about'), full: true }] : []),
    ...(steps.includes('share') ? [mode === 'new'
      ? { icon: (v.account === 'guest' ? 'user' : 'key') as IconName, label: 'Your account', value: v.account === 'guest' ? 'Continue as a guest: your name and photo, on site only' : `Create account: ${v.booker.email} · ${v.showProfile ? 'profile shared with members' : 'profile private'}`, onEdit: () => go('share'), full: true }
      : { icon: (v.showProfile ? 'users' : 'lock') as IconName, label: 'Who sees you', value: v.showProfile ? 'Shared with members' : 'Private: your name, on site only', onEdit: () => go('share'), full: true }] : []),
  ]
  /** The photo from Tell us about yourself, or their profile photo when signed in */
  const myPhoto = v.photo || data.known?.avatar || ''

  return (
    // Phone: one column as before. Desktop (1024+): the place step is a gallery under its title; every other step puts
    // the question on the left and the answers, then Back and Continue, on the right (decision #118)
    <div className={`sb sb--flow ${step === 'room' ? 'sb--gallery' : 'sb--split'}`} style={restored ? undefined : { visibility: 'hidden' }}>
      {/* In the app, going back is one step back in the booking, not out of it */}
      {mode === 'new' && Array.from({ length: i }, (_, k) => <BackLayer key={k} onBack={() => { setError(''); setI(k) }} />)}
      {/* A segment per screen; on a desktop each with its name, the ones done a way back to them */}
      <nav className="sb-progress sb-progress--steps" aria-label="Steps">{shownSteps.map((s, j) => (
        // A step done is a way back to it, the bar and its name both (the QA pass, 29 Nov: tappable on a phone too)
        !steps.includes(s) && v.contribute === false
          ? <span key={s} className={`sb-progress__skip${j < at ? ' on' : ''}`} title={`${stepName[s]}: skipped`}><i /><b className="sb-progress__name">{stepName[s]}</b></span>
          : j < at && steps.includes(s)
          ? <button key={s} type="button" className="on" onClick={() => go(s)} aria-label={`Back to ${stepName[s]}`} title={stepName[s]}><i /><b className="sb-progress__name">{stepName[s]}</b></button>
          : <span key={s} className={j <= at ? 'on' : undefined} aria-current={j === at ? 'step' : undefined}><i /><b className="sb-progress__name">{stepName[s]}</b></span>
      ))}</nav>
      <div className="sb-body" ref={top}>
        <div className="sb-intro">
          <div className="sb-head">
            <span className={`sb-badge sb-badge--${LOOK[step].tint}`}><Icon name={LOOK[step].icon} size={20} /></span>
            <span className="sb-step">{mode === 'edit' && step === 'check' ? 'Your request' : `Step ${at + 1} of ${total}`}</span>
            {/* Leave the application at any point: back to the booking, as it was (Sonia, 6 Dec) */}
            {applying && step !== 'program' && <button type="button" className="sb-link sb-leave" onClick={backToBooking}>{leaveLabel}</button>}
          </div>
          <h1 className="sb-title">{title[step]}</h1>
          <p className="sb-help">{help[step]}</p>
        </div>
        <div className="sb-content" ref={content}>

          {step === 'room' && (
            <>
              <PlaceCards kinds={kinds} chosen={v.nothingFree ? '' : chosen} onChoose={choose} onMore={setMore} />
              <button type="button" className={`sb-chip pl-none${v.nothingFree ? ' on' : ''}`} aria-pressed={v.nothingFree} onClick={() => setV(o => ({ ...o, nothingFree: !o.nothingFree }))}>None of these work for me</button>
              {v.nothingFree && <input className="v4-input" value={v.wish} onChange={e => set('wish', e.target.value)} maxLength={500} placeholder="What would you like? Kind of room, budget, flexible dates" aria-label="What would you like?" />}
              {/* The apprentice program, quietly (Sonia, 6 Dec: "do not make it too loud"): one line, read and come back.
                  Sonia, 10 Dec: the line says who it's for and that apprentices don't choose a place here */}
              {program && <p className="sb-note sb-note--icon sb-apprentice"><Icon name="sprout" size={14} /> <span>{program.months > 0 ? `Coming for ${program.months} months or more to learn and lead?` : 'Here to learn and lead?'} You don&apos;t need to pick a place: <button type="button" className="sb-link" onClick={openProgram}>see the apprentice program</button></span></p>}
              {more && <PlacePop k={more} siteMapUrl={data.siteMapUrl} today={data.today} onClose={() => setMore(null)} onChoose={() => { choose(more); setMore(null); setError(''); setI(steps.indexOf('dates')) }} />}
            </>
          )}

          {step === 'dates' && (
            <>
              <StayCalendar stays={calendarStays} today={new Date(`${data.today}T00:00`)} checkIn={v.checkIn} checkOut={v.checkOut}
                onChange={(a, b) => setV(o => {
                  const keep = o.itemId && chosenKind?.rooms.some(x => x.id === o.itemId) && freeFor(chosenKind.rooms.find(x => x.id === o.itemId)!, a, b)
                  return { ...o, checkIn: a, checkOut: b, itemId: keep ? o.itemId : (freeOf(chosenKind, a, b) || (b ? '' : o.itemId)) }
                })} />
              {!isCamp && minStayNote(MIN_STAY) && !isShort(MIN_STAY, v, isCamp) && <p className="sb-note">{minStayNote(MIN_STAY)}</p>}
              {isCamp && data.camp && data.camp.noticeDays > 0 && <p className="sb-note">Camping needs {data.camp.noticeDays === 1 ? 'a day' : `${data.camp.noticeDays} days`} of notice, so we can get your spot ready. The first night you can book is {fmtDate(data.camp.first)}.</p>}
              {closedOn ? (
                <div className="pl-nf">
                  <p className="pl-nf__say"><Icon name="alert" size={16} /> {closedSay(closedOn, data.today)}</p>
                  <div className="sb-row"><button type="button" className="sb-chip" onClick={() => setV(o => ({ ...o, checkIn: '', checkOut: '' }))}><Icon name="calendar" size={14} /> Change dates</button></div>
                </div>
              ) : data.closed.slice(0, 3).map(c => <p key={c.from} className="sb-note">{closedSay(c, data.today)}</p>)}
              {!closedOn && isShort(MIN_STAY, v, isCamp) && <p className="sb-note sb-note--icon sb-note--short" role="status"><Icon name="alert" size={14} /> <span>{minStayProblem(MIN_STAY, v, isCamp, own) || minStayAsk(MIN_STAY)}</span></p>}
              {!closedOn && v.checkIn && v.checkOut && chosenKind && (placeId ? (
                <p className="pl-ok"><Icon name="check" size={16} /> <span>{chosenKind?.one ?? chosen} is available{estimate ? ` · about ${fmtMoney(Math.round(estimate.total))} in all${vatSay}` : ''}. Prices are an estimate.</span></p>
              ) : (
                <NotFree kind={chosen} kinds={kinds} checkIn={v.checkIn} checkOut={v.checkOut} adults={adults} nothingFree={v.nothingFree} wish={v.wish}
                  onSwitch={(k, itemId) => setV(o => ({ ...o, kind: k.name, itemId, nothingFree: false }))}
                  onChangeDates={() => setV(o => ({ ...o, checkIn: '', checkOut: '' }))}
                  onChooseAgain={() => go('room')}
                  onNothingFree={on => setV(o => ({ ...o, nothingFree: on }))} onWish={w => set('wish', w)} />
              ))}
            </>
          )}

          {step === 'who' && (
            <div className="sb-who">
              <div className="sb-card sb-card--you">
                <span className="sb-av">{(v.booker.firstName || 'Y').slice(0, 1).toUpperCase()}</span>
                <span className="sb-card__txt"><b>You</b><small>Booking for {v.others.length ? `${v.others.length + 1} people` : 'yourself'}</small></span>
              </div>
              {v.others.map((p, j) => (
                <div key={j} className="sb-card sb-person">
                  <span className={`sb-av sb-av--${p.isChild ? 'yellow' : 'violet'}`}>{(p.firstName || (p.isChild ? 'C' : 'A')).slice(0, 1).toUpperCase()}</span>
                  <input className="v4-input" value={p.firstName} onChange={e => set('others', v.others.map((x, k) => (k === j ? { ...x, firstName: e.target.value } : x)))} placeholder={p.isChild ? "Child's first name" : 'First name'} aria-label="First name" />
                  {p.isChild
                    ? <input className="v4-input sb-age" inputMode="numeric" value={p.age} onChange={e => set('others', v.others.map((x, k) => (k === j ? { ...x, age: e.target.value.replace(/\D/g, '').slice(0, 2) } : x)))} placeholder="Age" aria-label="Age" />
                    : <input className="v4-input sb-person__email" type="email" value={p.email} onChange={e => set('others', v.others.map((x, k) => (k === j ? { ...x, email: e.target.value } : x)))} placeholder="Email, for their invite" aria-label="Email" />}
                  <button type="button" className="sb-x" aria-label="Remove" onClick={() => set('others', v.others.filter((_, k) => k !== j))}><Icon name="x" size={16} /></button>
                </div>
              ))}
              <div className="sb-add">
                <button type="button" onClick={() => set('others', [...v.others, blankPerson()])}><Icon name="plus" size={16} /> Another adult</button>
                <button type="button" onClick={() => set('others', [...v.others, blankPerson(true)])}><Icon name="plus" size={16} /> A child</button>
              </div>
              {v.others.some(p => !p.isChild) && <p className="sb-note">They get their own invite once you've opened your private link.</p>}
              {isCamp && <>
                <p className="sb-label">Where would you like your {adults > 2 ? 'tents' : 'tent'}?</p>
                <div className="sb-row">{(Object.keys(CAMP_SPOTS) as CampSpot[]).map(k => (
                  <button key={k} type="button" className={`sb-chip${v.campSpot === k ? ' on' : ''}`} aria-pressed={v.campSpot === k} onClick={() => set('campSpot', v.campSpot === k ? undefined : k)}>{CAMP_SPOTS[k]}</button>
                ))}</div>
                <p className="sb-note sb-note--icon"><Icon name="tree" size={14} /> <span>Bring your own tent, a mat and a sleeping bag.</span></p>
              </>}
            </div>
          )}

          {step === 'time' && (
            <div className="sb-time">
              <div className="sb-tiles">
                <Tile on={v.contribute === true} icon="hand" tint="green" title="Yes, I'd like to" line="Help a few hours a week" onClick={() => set('contribute', true)} />
                <Tile on={v.contribute === false} icon="sun" tint="yellow" title="Not this time" line="Just staying" onClick={() => set('contribute', false)} />
              </div>
              {v.contribute && <>
                <p className="sb-label">{price ? 'Choose how many hours a week you’d like to contribute. Each choice shows its discount a month.' : 'Choose how many hours a week you’d like to contribute.'}</p>
                <div className="sb-nums">{(v.hoursPerWeek && !HOURS.includes(v.hoursPerWeek) ? [...HOURS, v.hoursPerWeek] : HOURS).map(h => {
                  // Each button says what those hours take off (Sonia, 8 Dec: the box under the hours went unseen)
                  const off = offFor(h)
                  return <button key={h} type="button" className={`sb-num${v.hoursPerWeek === h ? ' on' : ''}`} aria-pressed={v.hoursPerWeek === h} aria-label={`${h} hours a week${off ? `, ${fmtMoney(off)} off a month` : ''}`} onClick={() => set('hoursPerWeek', h)}><b>{h}</b><small>hours</small>{off > 0 && <em>−{fmtMoney(off)}</em>}</button>
                })}</div>
                {!price && (() => {
                  const from = workTradeHours()
                  // The dates come first, so the length is known: the dorm bed only from a month (lib/work-trade.ts)
                  const long = !nights || longEnough(nights)
                  if (from && v.hoursPerWeek && v.hoursPerWeek >= from && long) return <p className="sb-note sb-note--icon"><Icon name="check" size={14} /> <span>{tradeLine}</span></p>
                  // Under the dorm-bed hours, or a shorter stay: every `everyHours` a week take `offPerMonth` off a month (› hoursOff)
                  const off = hoursOff(v.hoursPerWeek, nights || 30)
                  return off ? <p className="sb-note sb-note--icon"><Icon name="check" size={14} /> <span>Work-trade: {fmtMoney(off.perMonth)} off a month for {off.hours} hours a week{from ? `. From ${from} hours a week${workTradeLength()}, your hours pay for a dorm bed` : ''}.</span></p> : null
                })()}
                {/* Alban, 8 Dec: "display the price and the discount in this page, so people can know the discount that
                    they are getting from contribution". The same stayPrice as Check and send, so the numbers agree */}
                {price && !v.hoursPerWeek && (
                  <p className="sb-note sb-price-hint">Your stay is {fmtMoney(Math.round(price.base.total))}{vatSay}. Pick your hours to see your price.</p>
                )}
                {price && v.hoursPerWeek && price.base.total > price.total && (
                  // A receipt (Sonia, 8 Dec: the price without the discount on top, what they pay at the bottom, less busy)
                  <dl className="sb-bill" aria-live="polite">
                    <div><dt>{lengthWords(nights)[0].toUpperCase() + lengthWords(nights).slice(1)}, without hours</dt><dd>{fmtMoney(Math.round(price.base.total))}</dd></div>
                    <div><dt>{price.workTrade
                      ? `${v.hoursPerWeek} hours a week: a dorm bed's price, food ${fmtMoney(price.workTrade.perDay)} a day`
                      : price.hoursOff ? `${price.hoursOff.hours} hours a week (${fmtMoney(price.hoursOff.perMonth)} a month)` : `${v.hoursPerWeek} hours a week`}</dt><dd className="sb-bill__off">−{fmtMoney(Math.round(price.base.total - price.total))}</dd></div>
                    <div className="sb-bill__total"><dt>You pay{vatSay}</dt><dd>{fmtMoney(Math.round(price.total))}</dd></div>
                  </dl>
                )}
                <p className="sb-label">Besides helping here, will you work on your own job or projects?</p>
                <Seg value={v.dailyWork} options={[['no', 'No'], ['part_time', 'Part-time'], ['full_time', 'Full-time']]} onPick={k => set('dailyWork', k)} label="Besides helping here, will you work on your own job or projects?" />
              </>}
              {/* Apprentices are chosen by the team, never by this form (Sonia, 4 Dec). Sonia, 10 Dec: people may not know
                  what the program is, so the step's far end of giving time is a card that says it, then opens its screen */}
              {program ? (
                <button type="button" className="sb-apcard" onClick={openProgram}>
                  <span className="sb-badge sb-badge--green"><Icon name="sprout" size={20} /></span>
                  <span className="sb-apcard__text">
                    <b>Or go further: the apprentice program</b>
                    <small>{firstSentence(program.summary)}{apprenticePerMonth() > 0 && ` ${fmtMoney(apprenticePerMonth())} a month: food, a bed and mentorship.`}</small>
                    {programFacts.length > 0 && <small className="sb-apcard__facts">{programFacts.join(' · ')}</small>}
                  </span>
                  <Icon name="right" size={18} />
                </button>
              ) : apprenticeUrl() && <p className="sb-note">Want to become an apprentice? <a href={apprenticeUrl()!} target="_blank" rel="noopener">Read more</a></p>}
            </div>
          )}

          {step === 'program' && program && (
            <div className="sb-prog">
              <ul className="sb-facts">
                {apprenticePerMonth() > 0 && <li><b>{fmtMoney(apprenticePerMonth())} a month</b><small>Food, a bed and mentorship</small></li>}
                {program.months > 0 && <li><b>{program.months} months</b><small>The minimum commitment</small></li>}
                {program.group && <li><b>{program.group}</b><small>At a time{program.scholarships ? ', scholarships available' : ''}</small></li>}
              </ul>
              {program.tracks.length > 0 && <>
                <p className="sb-label">{program.tracks.length} tracks to learn and lead</p>
                <ul className="sb-tracks">{program.tracks.map(t => <li key={t}>{t}</li>)}</ul>
              </>}
              <p className="sb-note">The team chooses apprentices after a first talk; nothing to pay until then.{program.url && <> <a href={program.url} target="_blank" rel="noopener">Read the full page</a></>}</p>
            </div>
          )}

          {step === 'apply' && program && (
            <div className="sb-time">
              <p className="sb-label">When could you start?</p>
              <div className="sb-row">{[...months.map(m => m.key), 'flexible'].map(k => (
                <button key={k} type="button" className={`sb-chip${app.start === k ? ' on' : ''}`} aria-pressed={app.start === k} onClick={() => setApp({ start: k })}>{startLabel(k)}</button>
              ))}</div>
              {program.tracks.length > 0 && <>
                <p className="sb-label">Which tracks call you most? Up to three, optional</p>
                <div className="sb-row">{program.tracks.map(t => {
                  const on = app.tracks.includes(t)
                  return <button key={t} type="button" className={`sb-chip${on ? ' on' : ''}`} aria-pressed={on} disabled={!on && app.tracks.length >= 3}
                    onClick={() => setApp({ tracks: on ? app.tracks.filter(x => x !== t) : [...app.tracks, t] })}>{t}</button>
                })}</div>
              </>}
              {program.scholarships && <>
                <label className="sb-tick" htmlFor="sb-scholar"><input id="sb-scholar" type="checkbox" checked={app.scholarship} onChange={e => setApp({ scholarship: e.target.checked })} /> I&apos;d like to ask for a scholarship</label>
                {app.scholarship && <input className="v4-input" value={app.scholarshipNote} onChange={e => setApp({ scholarshipNote: e.target.value })} maxLength={300} placeholder="A line on why helps the team (optional)" aria-label="Why a scholarship" />}
              </>}
            </div>
          )}

          {step === 'help' && (
            <div className="sb-time">
              {/* Each circle with its seal (the circle's own colour and glyph); a tap picks it, picked is filled with a check */}
              <div className="sb-circles">{data.skills.map(name => {
                const on = v.skills.includes(name)
                const look = data.circleLooks?.find(c => c.name === name)
                return (
                  <button key={name} type="button" className={`sb-circle${on ? ' on' : ''}`} aria-pressed={on}
                    onClick={() => setV(o => ({ ...o, skills: o.skills.includes(name) ? o.skills.filter(x => x !== name) : [...o.skills, name] }))}>
                    <Seal color={look?.color ?? '#8a8f9c'} glyph={look?.icon} name={name} size={32} />
                    <span>{name}</span>
                    {on && <i className="sb-circle__on"><Icon name="check" size={14} /></i>}
                  </button>
                )
              })}</div>
              <h2 className="sb-ask">Did you do work exchange or volunteering before?</h2>
              <div className="sb-tiles">
                <Tile on={v.exchange === 'yes'} icon="handshake" tint="green" title="Yes" line="I've done it before" onClick={() => set('exchange', 'yes')} />
                <Tile on={v.exchange === 'no'} icon="spark" tint="yellow" title="No" line="It would be my first time" onClick={() => set('exchange', 'no')} />
              </div>
              {v.exchange === 'yes' && (
                <div className="sb-panel">
                  <label htmlFor="sb-exchange">Tell us about it</label>
                  <textarea id="sb-exchange" className="v4-input" rows={3} maxLength={480} value={v.exchangeNote ?? ''} onChange={e => set('exchangeNote', e.target.value)} placeholder="Where, and for how long" />
                </div>
              )}
            </div>
          )}

          {step === 'contact' && (
            <div className="sb-fields">
              {!signedIn && <>
                <div className="sb-two">
                  <input className="v4-input" value={v.booker.firstName} onChange={e => set('booker', { ...v.booker, firstName: e.target.value })} placeholder="First name" aria-label="First name" autoComplete="given-name" />
                  <input className="v4-input" value={v.booker.lastName} onChange={e => set('booker', { ...v.booker, lastName: e.target.value })} placeholder="Last name" aria-label="Last name" autoComplete="family-name" />
                </div>
                <input className="v4-input" type="email" value={v.booker.email} disabled={mode === 'edit'} onChange={e => set('booker', { ...v.booker, email: e.target.value })} placeholder="Email" aria-label="Email" autoComplete="email" />
              </>}
              <h2 className="sb-ask"><Icon name="phone" size={18} /> {v.noWhatsapp ? 'Your phone number' : 'Your WhatsApp'}</h2>
              <PhoneField value={v.phone} onChange={p => set('phone', p)} label={v.noWhatsapp ? 'Phone number' : 'WhatsApp number'} />
              <label className="sb-nowa" htmlFor="sb-nowa"><input id="sb-nowa" type="checkbox" checked={!!v.noWhatsapp} onChange={e => set('noWhatsapp', e.target.checked)} /> <span>I don&apos;t have WhatsApp. This is my phone number</span></label>
            </div>
          )}

          {step === 'about' && (
            <div className="sb-fields sb-about">
              {mode === 'new' && <PhotoPick value={v.photo ?? ''} current={data.known?.avatar} signedIn={signedIn} onChange={p => set('photo', p)} />}
              <label className="sb-q" htmlFor="sb-about"><span className="sb-ask">What do you do, and what are you working on at the moment?</span></label>
              <textarea id="sb-about" className="v4-input" rows={3} value={v.about} onChange={e => set('about', e.target.value)} maxLength={1000} placeholder="e.g. Developer from Madrid, finishing a client project, happiest cooking for twenty"
                aria-invalid={!!shown && v.about.trim().length < 3} aria-describedby={shown && v.about.trim().length < 3 ? 'sb-about-miss' : undefined} />
              {shown && mode === 'new' && v.about.trim().length < 3 && <p id="sb-about-miss" className="sb-miss">A line or two is plenty.</p>}
              <label className="sb-q" htmlFor="sb-brings"><span className="sb-ask">What brings you to {COMMUNITY_NAME}, and what would you like to add?</span></label>
              <textarea id="sb-brings" className="v4-input" rows={3} value={v.whatBrings} onChange={e => set('whatBrings', e.target.value)} maxLength={1000} placeholder="e.g. A quiet month to write. I can fix bikes and run a pasta night"
                aria-invalid={!!shown && v.whatBrings.trim().length < 3} aria-describedby={shown && v.whatBrings.trim().length < 3 ? 'sb-brings-miss' : undefined} />
              {shown && mode === 'new' && v.whatBrings.trim().length < 3 && <p id="sb-brings-miss" className="sb-miss">A line or two is plenty.</p>}
              {asksLiving && LIVING_QUESTIONS.map(q => {
                const val = v.living?.[q.key] ?? ''
                const miss = !!shown && mode === 'new' && val.trim().length < 3
                return (
                  <Fragment key={q.key}>
                    <label className="sb-q" htmlFor={`sb-${q.key}`}><span className="sb-ask">{q.ask}</span></label>
                    <textarea id={`sb-${q.key}`} className="v4-input" rows={3} value={val} onChange={e => set('living', { ...v.living, [q.key]: e.target.value })} maxLength={1000} placeholder={q.example}
                      aria-invalid={miss} aria-describedby={miss ? `sb-${q.key}-miss` : undefined} />
                    {miss && <p id={`sb-${q.key}-miss`} className="sb-miss">A line or two is plenty.</p>}
                  </Fragment>
                )
              })}
              {!signedIn && !data.via.channel && <>
                <label className="sb-q" htmlFor="sb-heard"><span className="sb-ask">How did you hear about us? <small>optional</small></span></label>
                <input id="sb-heard" className="v4-input" value={v.heardFrom} onChange={e => set('heardFrom', e.target.value)} maxLength={200} placeholder="A friend, Instagram, Workaway…" />
              </>}
            </div>
          )}

          {step === 'share' && (
            // Your account (Sonia, 29 Nov: "it is not clear whether they actually join … one screen: sign in, their email
            // prefilled and set password, and then option to continue as guest … and some note about why it makes sense
            // to join"). Create account is the default; what members see is said plainly, with who members are
            <div className="sb-share">
              {mode === 'new' && <>
                <div className="sb-tiles" role="radiogroup" aria-label="Your account">
                  <Tile on={v.account !== 'guest'} icon="key" tint="blue" title="Create account" line="Your email and a password" onClick={() => set('account', 'join')} />
                  <Tile on={v.account === 'guest'} icon="user" tint="yellow" title="Continue as a guest" line="No password: just your link" onClick={() => set('account', 'guest')} />
                </div>
                {v.account !== 'guest' ? <>
                  <div className="sb-panel sb-acct">
                    <label htmlFor="sb-acct-mail">Email</label>
                    <input id="sb-acct-mail" className="v4-input" type="email" value={v.booker.email} readOnly aria-readonly="true" autoComplete="username" />
                    <label htmlFor="sb-acct-pass">Password</label>
                    <span className="sb-acct__pass">
                      <input id="sb-acct-pass" className="v4-input" type={seePassword ? 'text' : 'password'} value={password} onChange={e => setPassword(e.target.value)}
                        autoComplete="new-password" placeholder="8 characters or more" aria-invalid={!!error && !goodPassword(password)} />
                      <button type="button" className="sb-acct__see no-min-height" aria-pressed={seePassword} onClick={() => setSeePassword(x => !x)}>{seePassword ? 'Hide' : 'Show'}</button>
                    </span>
                    <small>Your account starts when you open the link we email you, so we know it&apos;s you. From then on, sign in with your email and this password.</small>
                  </div>
                  <p className="sb-label">Why create an account</p>
                  <ul className="sb-sees sb-why">
                    <li><span className="sb-badge sb-badge--blue"><Icon name="key" size={18} /></span>
                      <span><b>Come back any time</b><small>Your stay, the agreements and your payments, on any device, without looking for the email.</small></span></li>
                    <li><span className="sb-badge sb-badge--green"><Icon name="users" size={18} /></span>
                      <span><b>Meet the community before you arrive</b><small>Once your deposit is in, you&apos;re a member: see who&apos;s here and what&apos;s going on.</small></span></li>
                    <li><span className="sb-badge sb-badge--violet"><Icon name="spark" size={18} /></span>
                      <span><b>Quicker next time</b><small>Your profile fills in your next booking.</small></span></li>
                  </ul>
                </> : <>
                  <p className="sb-label">As a guest</p>
                  <ul className="sb-sees sb-why">
                    <li><span className="sb-badge sb-badge--blue"><Icon name="link" size={18} /></span>
                      <span><b>Your link is how you come back</b><small>Keep the email we send you: its private link opens your stay.</small></span></li>
                    <li><span className="sb-badge sb-badge--yellow"><Icon name="user" size={18} /></span>
                      <span><b>On site, people see who you are</b><small>Once you&apos;re here, the people staying at {COMMUNITY_NAME} see your name and photo. Nothing else is shown to members.</small></span></li>
                    <li><span className="sb-badge sb-badge--violet"><Icon name="key" size={18} /></span>
                      <span><b>Create your account later</b><small>From your link, any time: just a password.</small></span></li>
                  </ul>
                </>}
              </>}
              {(mode === 'edit' || v.account !== 'guest') && <>
                <p className="sb-label">What members see</p>
                <p className="sb-note sb-note--top">Members are the people who live at {COMMUNITY_NAME} and everyone who has joined its portal. They find each other in Members, where you appear once your deposit is in.</p>
                <div className="sb-prof">
                  <span className="sb-av sb-av--lg">{myPhoto ? <img src={myPhoto} alt="" /> : (v.booker.firstName || 'Y').slice(0, 1).toUpperCase()}</span>
                  <span className="sb-prof__txt">
                    <small>{v.showProfile ? 'As members see it' : 'Only the team sees it'}</small>
                    <b>{fullName || 'Your name'}</b>
                    {v.about.trim() && <em>{v.about.trim()}</em>}
                  </span>
                  <span className={`sb-prof__tag sb-prof__tag--${v.showProfile ? 'on' : 'off'}`}><Icon name={v.showProfile ? 'eye' : 'lock'} size={14} /> {v.showProfile ? 'Shared' : 'Private'}</span>
                </div>
                <ul className="sb-sees">
                  <li className={v.showProfile ? '' : 'is-off'}><span className={`sb-badge sb-badge--${v.showProfile ? 'green' : 'violet'}`}><Icon name={v.showProfile ? 'users' : 'lock'} size={18} /></span>
                    <span><b>{v.showProfile ? 'Your profile' : 'Your name, while you’re here'}</b>
                      <small>{v.showProfile ? `${myPhoto ? 'Your photo, name' : 'Your name'}, what you’re up to and what brings you` : 'Your profile stays with the team'}</small></span>
                    <i>{v.showProfile ? `Every member of ${COMMUNITY_NAME}, here or away` : 'Only people on site while you are'}</i></li>
                  <li><span className="sb-badge"><Icon name="shield" size={18} /></span>
                    <span><b>Your email, WhatsApp and stay</b><small>Never shown to members</small></span>
                    <i>Only the team</i></li>
                </ul>
                <label className="sb-tick sb-hide"><input type="checkbox" checked={!v.showProfile} onChange={e => set('showProfile', !e.target.checked)} /> Do not show my profile to other members</label>
                {mode === 'new' && <p className="sb-note">You can change this any time on your profile.</p>}
              </>}
            </div>
          )}

          {step === 'check' && applying && (
            <SummaryCard photo={null} icon="sprout" eyebrow="Your application" title="The apprentice program"
              sub={apprenticePerMonth() > 0 ? `${fmtMoney(apprenticePerMonth())} a month, food included, once the team says yes` : null}
              rows={[
                { icon: 'calendar', label: 'Could start', value: app.start ? startLabel(app.start) : '', onEdit: () => go('apply') },
                ...(program?.tracks.length ? [{ icon: 'sprout' as const, label: 'Tracks', value: app.tracks.join(', ') || 'Not chosen yet', onEdit: () => go('apply') }] : []),
                ...(program?.scholarships ? [{ icon: 'gift' as const, label: 'Scholarship', value: app.scholarship ? `Asking for one${app.scholarshipNote.trim() ? `: ${app.scholarshipNote.trim()}` : ''}` : 'Not asking', onEdit: () => go('apply'), full: true }] : []),
                ...youRows,
              ]}>
              {siteKey && <Turnstile siteKey={siteKey} onToken={setTurnstile} />}
            </SummaryCard>
          )}

          {step === 'check' && !applying && (
            <SummaryCard photo={!v.nothingFree ? chosenKind?.photo ?? null : null} eyebrow={v.nothingFree ? 'What you would like' : 'Your place'}
              title={v.nothingFree ? v.wish : place ? chosenLabel(place, data.rooms) : ''}
              sub={estimate ? `About ${fmtMoney(Math.round(estimate.total))} for ${nights} ${nights === 1 ? 'night' : 'nights'}${vatSay}${tradeNote ? ` (${tradeNote})` : ''} · an estimate` : null}
              onEditPlace={() => go('room')}
              rows={[
                { icon: 'calendar', label: 'Dates', value: `${showDates(v.checkIn, v.checkOut)}${nights ? ` · ${nights} ${nights === 1 ? 'night' : 'nights'}` : ''}`, onEdit: () => go('dates') },
                { icon: 'users', label: 'Coming', value: ['You', ...v.others.map(p => (p.isChild ? `${p.firstName} (${p.age})` : p.firstName))].join(', '), onEdit: () => go('who') },
                ...(isCamp && v.campSpot ? [{ icon: 'tree' as const, label: 'Your spot', value: CAMP_SPOTS[v.campSpot], onEdit: () => go('who') }] : []),
                { icon: 'hand', label: 'Work-trade', value: v.contribute ? [`${v.hoursPerWeek} hours a week`, v.skills.join(', ')].filter(Boolean).join(': ') : 'Not this time', onEdit: () => go('time'), full: true },
                ...youRows,
              ]}>
              {siteKey && mode === 'new' && <Turnstile siteKey={siteKey} onToken={setTurnstile} />}
            </SummaryCard>
          )}
        </div>
      </div>

      {/* On Tell us about yourself the boxes say what's missing, so the same line under them is for screen readers only */}
      {shown && <p className={`sb-error${step === 'about' && mode === 'new' ? ' sb-error--sr' : ''}`} role="alert">{shown}</p>}
      <div className="sb-bar">
        {applying && step === 'program' ? <button type="button" className="sb-back" onClick={backToBooking}><Icon name="left" size={16} /> {leaveLabel}</button>
          : i > 0 && mode === 'new' ? <button type="button" className="sb-back" onClick={() => { setError(''); setI(i - 1) }}><Icon name="left" size={16} /> Back</button>
          : mode === 'edit' && step !== 'check' ? <button type="button" className="sb-back" onClick={() => { setError(''); setI(steps.length - 1) }}><Icon name="left" size={16} /> Back</button>
          : mode === 'edit' ? <button type="button" className="sb-back" onClick={() => onDone?.()}>Cancel</button>
          // The first step: on a desktop "None of these work for me" sits here, beside Continue (decision #119)
          : <span>{step === 'room' && <button type="button" className={`sb-chip pl-none${v.nothingFree ? ' on' : ''}`} aria-pressed={v.nothingFree} onClick={() => setV(o => ({ ...o, nothingFree: !o.nothingFree }))}>None of these work for me</button>}</span>}
        <button type="button" className="sb-go" disabled={busy} onClick={next}>
          {busy ? 'Sending…' : step === 'check' ? (mode === 'edit' ? 'Save changes' : applying ? 'Send application' : 'Send request') : mode === 'edit' ? 'Done' : backToCheck ? 'Back to the summary' : step === 'program' ? 'Apply' : 'Continue'}
          {!busy && step !== 'check' && mode === 'new' && !backToCheck && <Icon name="right" size={16} />}
        </button>
      </div>
    </div>
  )
}

type Tint = 'blue' | 'violet' | 'yellow' | 'green'
/** Each screen's mark: one icon on a soft pastel round, as Joining at once's badges (decision #117) */
const LOOK: Record<StepKey, { icon: IconName; tint: Tint }> = {
  room: { icon: 'bed', tint: 'blue' }, dates: { icon: 'calendar', tint: 'violet' }, who: { icon: 'users', tint: 'yellow' },
  time: { icon: 'hand', tint: 'green' }, help: { icon: 'sprout', tint: 'green' }, contact: { icon: 'phone', tint: 'blue' },
  about: { icon: 'chat', tint: 'violet' }, share: { icon: 'key', tint: 'blue' }, check: { icon: 'check', tint: 'green' },
  program: { icon: 'sprout', tint: 'yellow' }, apply: { icon: 'pencil', tint: 'violet' },
}

function Tile({ on, icon, tint, title, line, onClick }: { on: boolean; icon: IconName; tint: Tint; title: string; line: string; onClick: () => void }) {
  return (
    <button type="button" className={`sb-tile${on ? ' on' : ''}`} aria-pressed={on} onClick={onClick}>
      <span className={`sb-badge sb-badge--${tint}`}><Icon name={icon} size={20} /></span>
      <b>{title}</b><small>{line}</small>
      {on && <span className="sb-tile__on"><Icon name="check" size={14} /></span>}
    </button>
  )
}

function Seg<K extends string>({ value, options, onPick, label }: { value: K | ''; options: readonly (readonly [K, string])[]; onPick: (k: K) => void; label: string }) {
  return (
    <div className="sb-seg" role="radiogroup" aria-label={label} style={{ gridTemplateColumns: `repeat(${options.length}, minmax(0, 1fr))` }}>
      {options.map(([k, l]) => <button key={k} type="button" role="radio" aria-checked={value === k} className={value === k ? 'on' : undefined} onClick={() => onPick(k)}>{l}</button>)}
    </div>
  )
}

interface SentInfo { email: string; link: string | null; waiting: boolean; noWhatsapp?: boolean; ref: string | null; guest?: boolean; emailed: boolean; application?: boolean }

/**
 * The request is in (the QA pass, 29 Nov): its reference, where the link went, "Didn't get the email? Send it again"
 * (the lost-link route: a new private link to the same email), and one main step: the request when signed in,
 * otherwise a look around the community while they wait (not only "About")
 */
function Sent({ sent }: { sent: SentInfo }) {
  const [again, setAgain] = useState<'' | 'busy' | 'done' | 'failed' | 'limited' | 'error'>('')
  // Did a link reach them, by the request or a "Send it again"? Only then do the words say it's there (QA, 29 Nov)
  const [gotOne, setGotOne] = useState(sent.emailed)
  async function sendAgain() {
    setAgain('busy')
    // With the reference the route says honestly whether it went out (the email and the reference are theirs)
    const res = await fetch('/api/stays/lost-link', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: sent.email, ref: sent.ref }) }).catch(() => null)
    const out = res?.ok ? await res.json().catch(() => ({})) as { limited?: boolean; sent?: boolean } : null
    if (out?.sent) setGotOne(true)
    setAgain(!out ? 'error' : out.limited ? 'limited' : out.sent === false ? 'failed' : 'done')
  }
  return (
    <div className="sb">
      <div className="sb-body sb-done">
        <span className="sb-done__mark"><Icon name="check" size={28} /></span>
        <h1 className="sb-title">{sent.application ? 'We got your application' : sent.waiting ? "You're on our waiting list" : 'We got your request'}</h1>
        {sent.ref && <p className="sb-done__ref">Reference <b>{sent.ref}</b></p>}
        {sent.link
          ? <p className="sb-help">{sent.application ? 'It\'s on your private page.' : 'It\'s on your private page, where you can change it until we answer.'}</p>
          : <>
            {!sent.emailed
              ? <p className="sb-help">We couldn&apos;t email your private link to <b>{sent.email}</b> just now. Your request is in: tap Send it again, or write to us on WhatsApp{sent.guest ? '' : ' (your account starts when you open the link)'}.</p>
              : sent.guest
              ? <p className="sb-help">We sent a private link to <b>{sent.email}</b>. Keep that email: the link is how you come back to your stay, and where you can create your {COMMUNITY_NAME} Portal account later.</p>
              : <p className="sb-help">We sent a link to <b>{sent.email}</b>. Open it to confirm it&apos;s you: that starts your {COMMUNITY_NAME} Portal account. From then on, sign in with your email and your password.</p>}
            <p className="sb-note sb-done__again">{again === 'done' ? <>Sent again. Look in Spam or Promotions too.</>
              : again === 'failed' ? <>That didn&apos;t go out either. Write to us on WhatsApp and we&apos;ll send your link. <button type="button" onClick={sendAgain}>Try again</button></>
              : again === 'limited' ? (gotOne
                ? <>We sent it a moment ago, so not again yet: look in your inbox, and in Spam or Promotions.</>
                : <>You&apos;ve tried several times today, so we didn&apos;t send another. Write to us on WhatsApp and we&apos;ll send your link.</>)
              : again === 'error' ? <>That didn&apos;t work. <button type="button" onClick={sendAgain}>Try again</button></>
              : <>{gotOne ? "Didn't get the email?" : 'Try again?'} <button type="button" disabled={again === 'busy'} onClick={sendAgain}>{again === 'busy' ? 'Sending…' : 'Send it again'}</button></>}</p>
          </>}
        <p className="sb-note">{sent.application
          ? `${sent.noWhatsapp ? "We'll call or text you" : "We'll write to you on WhatsApp"} within a few days for a first talk. If it's a yes, we choose your start date and your place together.`
          : sent.noWhatsapp ? "We'll call or text you within 48 hours." : "We'll reach out on WhatsApp within 48 hours."}</p>
      </div>
      <div className="sb-bar">
        <span />
        {sent.link ? <a className="sb-go" href={sent.link}>{sent.application ? 'See your application' : 'See your request'}</a> : <Link className="sb-go" href="/">Explore {COMMUNITY_NAME} <Icon name="right" size={16} /></Link>}
      </div>
    </div>
  )
}

type TurnstileApi = { render: (el: HTMLElement, o: Record<string, unknown>) => string; remove: (id: string) => void }
const turnstileApi = () => (window as unknown as { turnstile?: TurnstileApi }).turnstile
let turnstileScript: Promise<void> | null = null
/** The script, added once per page however often Check and send opens (the re-test, 29 Nov: "already loaded") */
function loadTurnstile(): Promise<void> {
  if (turnstileApi()) return Promise.resolve()
  turnstileScript ??= new Promise<void>((resolve, reject) => {
    const s = document.createElement('script')
    s.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit'
    s.async = true
    s.onload = () => resolve()
    s.onerror = () => { turnstileScript = null; s.remove(); reject(new Error('Turnstile did not load')) }
    document.head.appendChild(s)
  })
  return turnstileScript
}

/**
 * Cloudflare Turnstile, rendered explicitly (developers.cloudflare.com/turnstile/get-started/client-side-rendering/):
 * once per opening of Check and send, never twice into the same box ("already rendered"), and in the light theme, as
 * the card around it (the re-test, 29 Nov: a dark "Verify you are human" box in the light card)
 */
export function Turnstile({ siteKey, onToken }: { siteKey: string; onToken: (t: string) => void }) {
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    let id: string | null = null
    let gone = false
    loadTurnstile().then(() => {
      const api = turnstileApi()
      if (gone || !box.current || !api) return
      id = api.render(box.current, {
        sitekey: siteKey, size: 'flexible', appearance: 'interaction-only', theme: 'light',
        callback: (t: string) => onToken(t), 'expired-callback': () => onToken(''), 'error-callback': () => onToken(''),
      })
    }).catch(() => onToken(''))
    return () => { gone = true; if (id) turnstileApi()?.remove(id) }
  }, [siteKey, onToken])
  return <div ref={box} className="sb-turnstile" />
}
