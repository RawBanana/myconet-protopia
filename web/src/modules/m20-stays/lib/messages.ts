/**
 * Every message a stay sends (proposal "Coming to Protopia" › Every message): the subject says what happened, for
 * which place and dates, with the stay's reference; a short warm headline, three lines at most, the summary card
 * (the place's photo when the portal's own host serves it, dates, nights, who's coming, the reference, the estimate), one button (always to the portal:
 * guests land on their private link, the team on the stay's page), what happens next, and a footer saying how to
 * reach the team and why they got it. Plain words, guest words for where a stay stands, whole dollars, "Protopia
 * Portal" (never MyCoNet). The look is `email-layout.ts`; what it knows about the stay is `email-facts.ts`.
 *
 * Each builder returns a function of the stay's facts, which `sendStayMessage` reads once per email, so the routes
 * only say which message and the email can still show the whole stay.
 */
import { COMMUNITY_NAME } from '@/core/lib/instance'
import { MIN_STAY } from './config'
import { isShort, minWords } from './min-stay'
import { NO_FACTS, type StayFacts } from './email-facts'
import { dates, day, dayAt, money, startMonth, waHello, whatsappLink } from './show'
import { fmtDate, fmtDateRange, plural } from '@/core/lib/format'

export interface CardRow { label: string; value: string; url?: string; strong?: boolean }
export interface StayCard { title?: string; photo?: string | null; status?: { label: string; tone?: 'good' | 'bad' }; rows: CardRow[]; note?: string }

export interface StayMessage {
  subject: string
  headline: string
  lines: string[]
  card?: StayCard
  /** The card right under the headline, before the lines (the team's emails: the facts first, to act fast) */
  cardFirst?: boolean
  button: { label: string; url: string }
  /** Small links under the button (the team's WhatsApp, or call and text) */
  links?: { label: string; url: string }[]
  /** "What happens next: …" */
  next?: string
  /** Footer: how to reach the team, then why they got it */
  reach: string
  why: string
}

/** A message, or one written from the stay's facts (read by sendStayMessage) */
export type StayEmail = StayMessage | ((f: StayFacts) => StayMessage)

export const PORTAL = `${COMMUNITY_NAME} Portal`

type S = { check_in: string | null; check_out: string | null }

const month = (d: string | null) => (d ? fmtDate(d, 'monthLong') : 'the dates you asked for')

/** For subjects: "14–31 Dec", "28 Dec – 4 Jan", with the year when it isn't this year */
export function shortRange(a: string | null, b: string | null, now = new Date()): string {
  if (!a || !b) return dates(a, b, now)
  return fmtDateRange(a, b, { year: Number(b.slice(0, 4)) !== now.getFullYear() })
}

const withRef = (subject: string, f: StayFacts) => (f.ref ? `${subject} · ${f.ref}` : subject)
const whole = (n: number | null, cur: string) => (n === null ? '' : money(Math.round(n), cur))
/** The stay's dates: the facts', or what the route passed when the facts couldn't be read */
const when = (f: StayFacts, s?: S) => (f.checkIn || f.checkOut ? f : { checkIn: s?.check_in ?? null, checkOut: s?.check_out ?? null })
const hi = (f: StayFacts) => (f.booker?.first ? `, ${f.booker.first}` : '')

/* ── The summary cards ───────────────────────────────────────────────────── */

/** Where the stay stands, in the guest's words (as on their private link, StayStatus) */
function guestStatus(f: StayFacts): StayCard['status'] {
  switch (f.stage) {
    case 'lead': case 'new': case 'talking': case 'call_booked': return { label: 'Request sent' }
    case 'waiting_list': return { label: 'On the waiting list' }
    case 'confirmed': return { label: 'Confirmed', tone: 'good' }
    case 'deposit_paid': case 'fully_paid': case 'arriving': return { label: "You're coming!", tone: 'good' }
    case 'on_site': return { label: "You're here", tone: 'good' }
    case 'left': return { label: 'Thank you for staying' }
    case 'not_coming': return f.closedAs === 'declined' ? { label: "We can't host this stay", tone: 'bad' } : { label: 'Cancelled', tone: 'bad' }
    default: return undefined
  }
}

/** Still a request (nobody said yes yet), and booked (the place is theirs): emails sent late say where it is now */
const asking = (f: StayFacts) => !f.stage || ['lead', 'new', 'talking', 'call_booked', 'waiting_list'].includes(f.stage)
const booked = (f: StayFacts) => !!f.stage && ['confirmed', 'deposit_paid', 'fully_paid', 'arriving', 'on_site'].includes(f.stage)
/** After "You're coming!": the WhatsApp two days before, or (once they're Ready to arrive) that it's coming now */
const arrivalNext = (f: StayFacts) => f.stage === 'arriving'
  ? (f.noWhatsapp ? "We'll call or text you about your arrival time." : "We'll message you on WhatsApp about your arrival time.")
  : (f.noWhatsapp ? "Two days before you arrive, we'll call or text you about your arrival time." : "Two days before you arrive, we'll message you on WhatsApp about your arrival time.")

const who = (f: StayFacts, ages = false) =>
  f.people.map(p => (p.child ? `${p.first} (child${ages && p.age !== null ? `, ${p.age}` : ''})` : p.full || p.first)).join(', ')

function guestCard(f: StayFacts, s: S | undefined, o: { extra?: CardRow[]; price?: boolean; photo?: boolean; status?: StayCard['status'] } = {}): StayCard {
  const d = when(f, s)
  const price = o.price !== false && f.total !== null
  return {
    title: f.place ?? (f.wish ? 'Something that fits' : 'Your stay'),
    photo: o.photo === false ? null : f.photo,
    status: o.status ?? guestStatus(f),
    rows: [
      { label: 'Dates', value: d.checkIn || d.checkOut ? dates(d.checkIn, d.checkOut) : '' },
      { label: 'Nights', value: f.nights ? String(f.nights) : '' },
      { label: "Who's coming", value: who(f) },
      ...(f.place ? [] : [{ label: 'You wished for', value: f.wish ?? '' }]),
      ...(f.camping && !f.closedAs ? [{ label: 'Bring', value: 'Your own tent, a mat and a sleeping bag' }] : []),
      ...(o.extra ?? []),
      ...(price ? [{ label: f.totalIsQuote ? 'Total' : 'Estimate', value: `${f.totalIsQuote ? '' : 'about '}${whole(f.total, f.currency)}` }] : []),
      { label: 'Reference', value: f.ref ?? '' },
    ],
    note: price && !f.totalIsQuote ? 'Prices are an estimate: we confirm the total when we say yes.' : undefined,
  }
}

/** The booker's phone, as the team reaches them: WhatsApp, or call and text when they don't use it */
function reachLinks(f: StayFacts): StayMessage['links'] {
  const phone = f.booker?.phone
  if (!phone) return []
  if (f.noWhatsapp) return [{ label: 'Call', url: `tel:${phone}` }, { label: 'Text', url: `sms:${phone}` }]
  // A team email goes to several people, so the community writes ("Hey Ana, Protopia here."); the screens sign with a name
  const wa = whatsappLink(phone, waHello({ guest: f.booker?.first, stage: f.stage }))
  return wa ? [{ label: 'WhatsApp', url: wa }] : []
}

/**
 * The team's card, made to act fast: who, when, where, the money and how to reach them first. A new request shows
 * everything (hours, skills, how they found us); the others only what the action needs, plus their own rows
 */
function teamCard(f: StayFacts, s?: S, o: { place?: string | null; full?: boolean; extra?: CardRow[] } = {}): StayCard {
  const d = when(f, s)
  const where = o.place !== undefined ? o.place : f.place
  return {
    rows: [
      ...(o.extra ?? []),
      { label: 'Who', value: who(f, true) },
      { label: 'When', value: d.checkIn || d.checkOut ? `${dates(d.checkIn, d.checkOut)}${f.nights ? ` (${plural(f.nights, 'night')}${o.full && isShort(MIN_STAY, { checkIn: d.checkIn ?? null, checkOut: d.checkOut ?? null }, !!f.camping) ? `, under ${minWords(MIN_STAY.nights)}` : ''})` : ''}` : '' },
      { label: 'Where', value: where ?? (f.wish ? `Nothing available. They wished for: ${f.wish}` : 'Nothing they wanted was available') },
      ...(o.full ? [
        { label: 'Work-trade', value: f.hours ? `${f.hours} hours a week` : '' },
        { label: "Where they'd camp", value: f.camping ? f.campSpot ?? 'Not said' : '' },
        { label: 'Skills', value: f.skills.join(', ') },
        { label: 'Found us', value: f.source === 'Not known' ? '' : f.source },
      ] : []),
      { label: f.totalIsQuote ? 'Total' : 'Estimate', value: f.total !== null ? whole(f.total, f.currency) : '' },
      { label: f.noWhatsapp ? 'Phone (no WhatsApp)' : 'WhatsApp', value: f.booker?.phone ?? '', url: f.booker?.phone ? `tel:${f.booker.phone}` : undefined },
      { label: 'Reference', value: f.ref ?? '' },
    ],
  }
}

/** Before the team has said hello the guest has no number to write to: replying reaches the team (the From address
 *  is the team's inbox). Once we've written, our WhatsApp messages are a way back too (never for a guest without it) */
const GUEST_REACH_FIRST = 'Questions? Just reply to this email: it reaches the team.'
const reachOf = (f: StayFacts) => (f.noWhatsapp ? 'Questions? Reply to this email, or call or text us back.' : 'Questions? Reply to this email, or to our WhatsApp messages.')
const GUEST_WHY = `You got this because you asked to stay at ${COMMUNITY_NAME}.`
const GUEST_WHY_APPLY = `You got this because you applied to ${COMMUNITY_NAME}'s apprentice program.`
const TEAM_REACH = `Sent by the ${PORTAL}. Reply to the guest from the stay's page, not to this email.`
const TEAM_WHY = 'You get this because you are an admin or the hospitality lead.'

/* ── To the guest ─────────────────────────────────────────────────────────── */

/** The booking's "Your account" step: chose a password (join), continued as a guest, or was signed in (mine) */
type Account = 'join' | 'guest' | 'mine'
/** What the request email says about their account, as the done screen says it */
function accountLine(account?: Account): string {
  if (account === 'join') return `Open your private link to confirm it's you: that starts your ${COMMUNITY_NAME} Portal account. From then on, sign in with your email and your password.`
  if (account === 'guest') return `Keep this email: your private link is how you come back to your stay, and where you can create your ${COMMUNITY_NAME} Portal account later.`
  if (account === 'mine') return 'It\'s also in the portal, on Today under Your stay.'
  return `Open your private link and choose a password: that's your ${COMMUNITY_NAME} Portal account, where your stay and your profile live.`
}
/** Someone could type another person's email: nothing starts unless the link is opened */
const GUEST_WHY_JOIN = `${GUEST_WHY} If you didn't ask, ignore this email: no account starts without the link.`

/** An apprentice application's start: "March 2027", or "Flexible" */
/** What someone applied for (StayAnswers.apprentice), as card rows */
export type Application = { start: string; tracks: string[]; scholarship: boolean; scholarship_note?: string }
const applicationRows = (a: Application): CardRow[] => [
  { label: 'Could start', value: startMonth(a.start) },
  { label: 'Tracks', value: a.tracks.join(', ') },
  { label: 'Scholarship', value: a.scholarship ? `Asked for one${a.scholarship_note ? `: ${a.scholarship_note}` : ''}` : '' },
]

export const toGuest = {
  /** The apprentice program's own application (Sonia, 6 Dec): no place or dates yet, and nothing to pay */
  applicationSent: (a: Application, link: string, account?: Account): StayEmail => (f = NO_FACTS) => ({
    subject: withRef('Your apprentice application', f),
    headline: `Thank you${hi(f)}! We got your application.`,
    lines: ['We read every application ourselves.', accountLine(account)],
    card: { title: 'The apprentice program', status: { label: 'Application sent' }, rows: [...applicationRows(a), { label: 'Reference', value: f.ref ?? '' }] },
    button: { label: 'See your application', url: link },
    next: f.noWhatsapp
      ? "We'll call or text you within a few days for a first talk. If it's a yes, we choose your start date and your place together. Nothing to pay until then."
      : "We'll write to you on WhatsApp within a few days for a first talk. If it's a yes, we choose your start date and your place together. Nothing to pay until then.",
    reach: GUEST_REACH_FIRST, why: account === 'join' ? GUEST_WHY_JOIN : GUEST_WHY_APPLY,
  }),
  requestSent: (s: S, link: string, account?: Account): StayEmail => (f = NO_FACTS) => {
    const d = when(f, s)
    return {
      subject: withRef(f.place ? `Your request for ${f.place}, ${shortRange(d.checkIn, d.checkOut)}` : `Your stay request, ${shortRange(d.checkIn, d.checkOut)}`, f),
      headline: `Thank you${hi(f)}! We got your request.`,
      lines: ['We read every request ourselves, and you can change yours on your private link until we answer.', accountLine(account)],
      card: guestCard(f, s),
      button: { label: 'See your request', url: link },
      next: f.noWhatsapp
        ? "We'll call or text you within 48 hours to say hello and talk it through. Nothing to pay yet."
        : "We'll write to you on WhatsApp within 48 hours to say hello and talk it through. Nothing to pay yet.",
      reach: GUEST_REACH_FIRST, why: account === 'join' ? GUEST_WHY_JOIN : GUEST_WHY,
    }
  },
  waitingList: (s: S, link: string, account?: Account): StayEmail => (f = NO_FACTS) => ({
    subject: withRef(`You're on our waiting list for ${month(when(f, s).checkIn)}`, f),
    headline: `You're on our waiting list${hi(f)}`,
    lines: ["Thank you! Nothing you wanted was available on those dates, so we'll look for something that fits.", accountLine(account)],
    card: guestCard(f, s, { price: false }),
    button: { label: 'See your request', url: link },
    next: "We'll write to you as soon as a place that fits becomes available. Nothing to pay yet.",
    reach: GUEST_REACH_FIRST, why: account === 'join' ? GUEST_WHY_JOIN : GUEST_WHY,
  }),
  addedBy: (bookerName: string, s: S, link: string): StayEmail => (f = NO_FACTS) => {
    const d = when(f, s)
    return {
      subject: `${bookerName} added you to a stay at ${COMMUNITY_NAME}, ${shortRange(d.checkIn, d.checkOut)}`,
      headline: `${bookerName} added you to a stay`,
      // Sent the first time the booker opens a link, which can be long after the request (the review of 9 Dec)
      lines: booked(f)
        ? [`${bookerName} booked a stay at ${COMMUNITY_NAME} that includes you, ${dates(d.checkIn, d.checkOut)}.`, 'Your private link shows the stay. Nothing to do for you.']
        : [`${bookerName} asked us for a stay at ${COMMUNITY_NAME} that includes you, ${dates(d.checkIn, d.checkOut)}.`, 'Your private link shows the stay. Nothing to do yet.'],
      card: guestCard(f, s, { price: false }),
      button: { label: 'See the stay', url: link },
      next: booked(f) ? `${bookerName} takes care of the booking. Your private link always shows where the stay stands.` : `We talk it through with ${bookerName} first. Your private link always shows where the stay stands.`,
      reach: GUEST_REACH_FIRST, why: `You got this because ${bookerName} added you to their stay request at ${COMMUNITY_NAME}.`,
    }
  },
  confirmed: (s: S & { hold_until: string | null; total_amount: number | null; deposit_amount: number | null; currency: string }, link: string): StayEmail => (f = NO_FACTS) => {
    const d = when(f, s)
    const hold = dayAt(f.holdUntil ?? s.hold_until)
    const deposit = f.deposit ?? s.deposit_amount
    const cur = f.ref ? f.currency : s.currency
    // Nothing to pay (a full work-trade stay at $0): agreeing books it
    const free = (f.totalIsQuote && f.total === 0) || s.total_amount === 0
    return {
      subject: withRef(`Confirmed: ${f.place ? `${f.place}, ` : ''}${shortRange(d.checkIn, d.checkOut)}${hold ? `. Finish booking by ${hold}` : ''}`, f),
      headline: `Good news${hi(f)}: we'd love to have you!`,
      lines: [
        `Your place is held for you${hold ? ` until ${hold}` : ''}.`,
        free || deposit === 0 ? 'To book it, read and accept the agreements.' : `To book it, read and accept the agreements, then pay the deposit${deposit !== null ? ` (${whole(deposit, cur)})` : ''}.`,
      ],
      card: guestCard(f, s, { extra: [
        { label: 'Deposit', value: deposit !== null && !free && deposit > 0 ? whole(deposit, cur) : '' },
        { label: 'Held until', value: hold, strong: true },
      ] }),
      button: { label: 'Finish booking', url: link },
      next: `${hold ? `After ${hold} it goes back on the calendar. ` : ''}${free || deposit === 0 ? 'Once you\'ve agreed, we\'ll send you "You\'re coming!".' : 'Once we\'ve checked your payment, we\'ll send you "You\'re coming!".'}`,
      reach: reachOf(f), why: GUEST_WHY,
    }
  },
  holdReminder: (s: S & { hold_until: string | null }, link: string): StayEmail => (f = NO_FACTS) => {
    const hold = dayAt(f.holdUntil ?? s.hold_until)
    return {
      subject: withRef(`Your room is held until ${hold}: finish booking`, f),
      headline: 'Your room is waiting for you',
      lines: ['Your stay is confirmed and waiting for you to finish booking: the agreements and the deposit take a few minutes.'],
      card: guestCard(f, s, { extra: [{ label: 'Held until', value: hold, strong: true }] }),
      button: { label: 'Finish booking', url: link },
      next: `After ${hold} the room goes back on the calendar for others.`,
      reach: reachOf(f), why: GUEST_WHY,
    }
  },
  /** After "I paid" (Finish booking's "Almost booked!" screen): what they paid, and that we check it by hand */
  almostBooked: (s: S & { currency: string }, amount: number | null, link: string): StayEmail => (f = NO_FACTS) => {
    const paid = amount !== null ? whole(amount, f.ref ? f.currency : s.currency) : ''
    return {
      subject: withRef("Almost booked: we're checking your payment", f),
      headline: `Almost booked${hi(f)}!`,
      lines: [`Thank you for paying${paid ? ` ${paid}` : ''}. We check every payment by hand in our account.`],
      card: guestCard(f, s, { status: { label: 'Almost booked', tone: 'good' }, extra: [{ label: 'You paid', value: paid, strong: true }] }),
      button: { label: 'Your stay', url: link },
      next: 'As soon as we find your payment, we\'ll send you "You\'re coming!".',
      reach: reachOf(f), why: GUEST_WHY,
    }
  },
  // The rest paid on a stay that is already booked: still "You're coming!", never "Almost booked" (Sonia, 6 Dec)
  restPaid: (s: S & { currency: string }, amount: number | null, link: string): StayEmail => (f = NO_FACTS) => {
    const paid = amount !== null ? whole(amount, f.ref ? f.currency : s.currency) : ''
    return {
      subject: withRef(f.stage === 'on_site' ? 'Thank you for paying the rest' : "You're coming! Thank you for paying the rest", f),
      headline: f.stage === 'on_site' ? `Thank you${hi(f)}!` : `You're coming${hi(f)}!`,
      lines: [`Thank you for paying the rest of your stay${paid ? `, ${paid}` : ''}. We check every payment by hand in our account, and we'll write to you if anything is off.`],
      card: guestCard(f, s, { status: f.stage === 'on_site' ? { label: "You're here", tone: 'good' } : { label: "You're coming!", tone: 'good' }, extra: [{ label: 'You paid', value: paid, strong: true }] }),
      button: { label: 'Your stay', url: link },
      next: f.stage === 'on_site' ? undefined : arrivalNext(f),
      reach: reachOf(f), why: GUEST_WHY,
    }
  },
  declined: (s: S, link: string): StayEmail => (f = NO_FACTS) => {
    const d = when(f, s)
    return {
      subject: withRef(`We can't host your stay, ${shortRange(d.checkIn, d.checkOut)}`, f),
      headline: `We're sorry${hi(f)}`,
      lines: [`We can't host your stay for ${dates(d.checkIn, d.checkOut)}.`, 'Thank you for wanting to come. You can ask again for other dates any time.'],
      card: guestCard(f, s, { price: false, photo: false, status: { label: "We can't host this stay", tone: 'bad' } }),
      button: { label: 'See your request', url: link },
      next: 'To try other dates, open your private link or reply to this email.',
      reach: reachOf(f), why: GUEST_WHY,
    }
  },
  /** The guest cancelled on their private link: a note that it's done */
  cancelled: (s: S, link: string): StayEmail => (f = NO_FACTS) => {
    const d = when(f, s)
    return {
      subject: withRef(`Your stay is cancelled, ${shortRange(d.checkIn, d.checkOut)}`, f),
      headline: 'Your stay is cancelled',
      lines: [`We've cancelled your stay for ${dates(d.checkIn, d.checkOut)}, as you asked.`, "If anything about a payment is still open, we'll write to you."],
      card: guestCard(f, s, { price: false, photo: false, status: { label: 'Cancelled', tone: 'bad' } }),
      button: { label: 'See your stay', url: link },
      next: "You're welcome to ask for other dates any time.",
      reach: reachOf(f), why: GUEST_WHY,
    }
  },
  /** The team cancelled the stay (the stay page's Cancel, with "Email them" chosen). Sonia, 11 Dec: "all of them" */
  cancelledByTeam: (s: S, link: string): StayEmail => (f = NO_FACTS) => {
    const d = when(f, s)
    return {
      subject: withRef(`Your stay is cancelled, ${shortRange(d.checkIn, d.checkOut)}`, f),
      headline: `Your stay is cancelled${hi(f)}`,
      lines: [`We've cancelled your stay for ${dates(d.checkIn, d.checkOut)}.`, "If anything about a payment is still open, we'll write to you about it."],
      card: guestCard(f, s, { price: false, photo: false, status: { label: 'Cancelled', tone: 'bad' } }),
      button: { label: 'See your stay', url: link },
      next: 'If this is a surprise, or you want other dates, reply to this email.',
      reach: reachOf(f), why: GUEST_WHY,
    }
  },
  /** The team changed a booked stay's dates (Change dates on the stay page, with "Email them" ticked) */
  datesChanged: (s: S, before: S, link: string): StayEmail => (f = NO_FACTS) => ({
    subject: withRef(`Your stay's new dates: ${shortRange(s.check_in, s.check_out)}`, f),
    headline: `Your stay has new dates${hi(f)}`,
    lines: [
      `You're now staying ${dates(s.check_in, s.check_out)}.`,
      ...(before.check_in && before.check_out ? [`Before, it was ${dates(before.check_in, before.check_out)}.`] : []),
    ],
    card: guestCard(f, s, { price: false, status: { label: 'New dates', tone: 'good' } }),
    button: { label: 'Your stay', url: link },
    next: "If these dates don't work for you, reply to this email.",
    reach: reachOf(f), why: GUEST_WHY,
  }),
  /** Two days before arrival (the daily job, once): getting here, what to bring, the welcome guide (stays.arrivalGuide) */
  beforeArrival: (s: S, guide: { url: string; title: string } | null, link: string): StayEmail => (f = NO_FACTS) => {
    const d = when(f, s)
    return {
      subject: withRef(`See you on ${day(d.checkIn)}! Getting to ${COMMUNITY_NAME}`, f),
      headline: `See you soon${hi(f)}!`,
      lines: [
        `You arrive on ${fmtDate(d.checkIn ?? '', 'long')}.`,
        guide?.url
          ? `How to get here, what to bring and how your first day goes are all in ${guide.title || 'the welcome guide'}.`
          : 'Your private link has everything about your stay.',
      ],
      card: guestCard(f, s, { price: false, status: { label: "You're coming!", tone: 'good' } }),
      button: guide?.url ? { label: `Open ${guide.title || 'the welcome guide'}`, url: guide.url } : { label: 'Your stay', url: link },
      links: guide?.url ? [{ label: 'Your stay', url: link }] : undefined,
      next: arrivalNext({ ...f, stage: 'arriving' }),
      reach: reachOf(f), why: GUEST_WHY,
    }
  },
  /** A day or two after they left (the daily job, once): thanks, and the review link (stays.reviewUrl) when there is one */
  afterStay: (s: S, reviewUrl: string, link: string): StayEmail => (f = NO_FACTS) => {
    const d = when(f, s)
    return {
      subject: withRef(`Thank you for staying at ${COMMUNITY_NAME}`, f),
      headline: `Thank you${hi(f)}!`,
      lines: [
        `It was a joy to have you with us${d.checkIn && d.checkOut ? `, ${dates(d.checkIn, d.checkOut)}` : ''}.`,
        ...(reviewUrl ? ['If you have a minute, a short review helps other people find us.'] : []),
      ],
      button: reviewUrl ? { label: 'Leave a review', url: reviewUrl } : { label: 'Your stay', url: link },
      links: reviewUrl ? [{ label: 'Your stay', url: link }] : undefined,
      next: "You're welcome back any time: reply to this email, or ask for new dates from your private link.",
      reach: reachOf(f), why: GUEST_WHY,
    }
  },
  /** The team said yes to the other dates they asked for (Change your dates): the stay has them now */
  datesApproved: (s: S, more: string | null, link: string): StayEmail => (f = NO_FACTS) => ({
    subject: withRef(`Your new dates: ${shortRange(s.check_in, s.check_out)}`, f),
    headline: `Your new dates are set${hi(f)}`,
    lines: [`You're staying ${dates(s.check_in, s.check_out)}.`, ...(more ? [more] : [])],
    card: guestCard(f, s, { status: { label: 'New dates', tone: 'good' } }),
    button: { label: 'Your stay', url: link },
    reach: reachOf(f), why: GUEST_WHY,
  }),
  /** The team can't give them the other dates they asked for: the stay keeps its dates */
  datesDeclined: (asked: S, line: string | null, link: string): StayEmail => (f = NO_FACTS) => ({
    subject: withRef(`About the dates you asked for, ${shortRange(asked.check_in, asked.check_out)}`, f),
    headline: `We can't change your dates${hi(f)}`,
    lines: [`We can't give you ${dates(asked.check_in, asked.check_out)}, sorry. Your stay keeps its dates.`, ...(line ? [line] : [])],
    card: guestCard(f, undefined, { price: false }),
    button: { label: 'Your stay', url: link },
    next: 'Reply to this email if you want to talk about it.',
    reach: reachOf(f), why: GUEST_WHY,
  }),
  coming: (s: S, link: string): StayEmail => (f = NO_FACTS) => {
    const d = when(f, s)
    return {
      subject: withRef(`You're coming! ${f.place ? `${f.place}, ` : ''}${shortRange(d.checkIn, d.checkOut)}`, f),
      headline: `You're coming${hi(f)}!`,
      lines: [f.bookedBefore ? "Your stay is booked. We're excited to have you." : "We checked your payment: your stay is booked. We're excited to have you."],
      card: guestCard(f, s, { status: { label: "You're coming!", tone: 'good' } }),
      button: { label: 'Your stay', url: link },
      next: arrivalNext(f),
      reach: reachOf(f), why: GUEST_WHY,
    }
  },
  balanceDue: (s: S & { currency: string }, amount: number, by: string, link: string): StayEmail => (f = NO_FACTS) => {
    const amt = whole(amount, f.ref ? f.currency : s.currency)
    return {
      subject: withRef(`The rest of your stay, ${amt}, is due by ${day(by)}`, f),
      headline: 'The rest of your stay is due',
      lines: [`${amt} is still to pay for your stay, by ${day(by)}.`, `Your private link has the payment details. In the payment's reference, write your full name${f.ref ? ` (${f.ref} first)` : ''}.`],
      card: guestCard(f, s, { extra: [{ label: 'Still to pay', value: amt, strong: true }, { label: 'Due by', value: day(by) }] }),
      button: { label: 'Pay the rest', url: link },
      next: "We'll let you know once we've checked it.",
      reach: reachOf(f), why: GUEST_WHY,
    }
  },
  lostLink: (link: string): StayEmail => (f = NO_FACTS) => ({
    subject: withRef(`Your private link to your stay at ${COMMUNITY_NAME}`, f),
    headline: 'Here is your private link',
    lines: [`Here is a new private link to your ${asking(f) ? 'request' : 'stay'}. Your earlier links still work.`],
    card: guestCard(f, undefined, { price: false }),
    button: { label: asking(f) ? 'Open your request' : 'Open your stay', url: link },
    reach: GUEST_REACH_FIRST,
    why: `You got this because someone asked for a new link to this request on the ${PORTAL}. If it wasn't you, you can ignore this email.`,
  }),
}

/* ── To admins and the hospitality lead ───────────────────────────────────── */

/**
 * Where they heard of us, for a subject line (Sonia's QA pass, 29 Nov: subjects read "from Not known" and "from Asked:
 * QA test"): nothing when nobody knows, their own words in quotes, a known channel as is.
 */
export function sourceForSubject(source: string): string | null {
  const t = source.trim()
  if (!t || /^(not known|they didn't say)$/i.test(t)) return null
  const asked = /^Asked: (.+)$/.exec(t)
  if (asked) return `heard via “${asked[1].trim()}”`
  return `via ${t.replace(/ \(they said\)$/, '').replace(/^The /, 'the ')}`
}

const teamMsg = (f: StayFacts, m: Omit<StayMessage, 'reach' | 'why' | 'subject'> & { subject: string }): StayMessage =>
  ({ links: reachLinks(f), ...m, subject: withRef(m.subject, f), cardFirst: true, reach: TEAM_REACH, why: TEAM_WHY })

export const toTeam = {
  /**
   * A new request (Sonia, 28 Nov: the subject read "Female dorm – bed 2 … from Asked"): the place as they chose it
   * ("Female dorm, any bed"), never the bed the system picked; where they heard of us in readable words. Practical:
   * who, when, where, hours, how they found us, and how to reach them (WhatsApp, or call and text without it)
   */
  /** An application to the apprentice program: a Lead, no dates or place. Saying yes = Type: Apprentice on the stay */
  newApplication: (name: string, fullName: string, a: Application, source: string, url: string): StayEmail => (f = NO_FACTS) => teamMsg(f, {
    subject: `Apprentice application: ${[name, startMonth(a.start), a.tracks.slice(0, 2).join(', '), a.scholarship ? 'asks for a scholarship' : null].filter(Boolean).join(', ')}`,
    headline: `${fullName} applied to the apprentice program`,
    lines: [],
    card: { rows: [{ label: 'Who', value: fullName }, ...applicationRows(a), { label: 'Found us', value: source }] },
    button: { label: 'Open the application', url },
    next: "Say hello within a few days (we promised them that). If it's a yes, set Type to Apprentice on the stay, then add the dates and the place.",
  }),
  newRequest: (name: string, fullName: string, s: S, place: string | null, hours: number | null, source: string, url: string): StayEmail => (f = NO_FACTS) => {
    const d = when(f, s)
    const card = teamCard(f, s, { place, full: true })
    if (!f.ref) card.rows.push({ label: 'Hours a week', value: hours ? `${hours} h` : '' }, { label: 'Found us', value: source })
    return teamMsg(f, {
      subject: `New stay request: ${[name, shortRange(d.checkIn, d.checkOut), place ?? 'nothing available', hours ? `${hours} h a week` : null, sourceForSubject(source)].filter(Boolean).join(', ')}`,
      headline: `New stay request from ${fullName}`,
      // The card says it all (who, when, where): no sentence repeating it
      lines: [],
      card,
      button: { label: 'Open the stay', url },
      next: f.noWhatsapp
        ? "They don't use WhatsApp: call or text them within 48 hours (we promised them that), then approve or decline on the stay's page."
        : "Say hello on WhatsApp within 48 hours (we promised them that), then approve or decline on the stay's page.",
    })
  },
  wantsChanges: (name: string, what: string, url: string): StayEmail => (f = NO_FACTS) => teamMsg(f, {
    subject: `${name} wants ${what}`,
    headline: `${name} wants ${what}`,
    lines: ['They changed their request on their private link.'],
    card: teamCard(f, undefined, { full: true }),
    button: { label: 'See the change', url },
    next: "Look at the change on the stay's page and confirm it with them.",
  }),
  /** The booker asked for other dates on a booked stay (Change your dates on their private link) */
  asksDates: (name: string, asked: S, facts: string[], url: string): StayEmail => (f = NO_FACTS) => teamMsg(f, {
    subject: `${name} asks for other dates: ${shortRange(asked.check_in, asked.check_out)}`,
    headline: `${name} asks to stay ${dates(asked.check_in, asked.check_out)}`,
    lines: facts,
    card: teamCard(f, undefined, { full: true }),
    button: { label: 'Answer it', url },
    next: "Approve or decline it on the stay's page: they get an email either way. The nights aren't held until you approve.",
  }),
  paid: (name: string, amount: string, url: string): StayEmail => (f = NO_FACTS) => teamMsg(f, {
    subject: `${name} says they paid ${amount}: check payment`,
    headline: `${name} says they paid ${amount}`,
    lines: ["Look for it in Wise by their name or the stay's reference, then tap Checked."],
    card: teamCard(f, undefined, { extra: [{ label: 'Says they paid', value: amount, strong: true }] }),
    button: { label: 'Check payment', url },
    next: 'When you tap Checked, they get "You\'re coming!" by email.',
  }),
  /** Money came in through Wise for this stay. `counted`: it was clear whose it is and is marked as paid; else an admin looks first */
  wiseReceived: (name: string, amount: string, ref: string, url: string, how: 'code' | 'name' | 'sender', counted: boolean): StayEmail => (f = NO_FACTS) => {
    const why = how === 'code' ? 'It carries the booking code.' : how === 'sender' ? 'It is from someone who paid for this stay before.' : 'The name and the amount fit this stay, and no other.'
    return {
      ...teamMsg(f, {
        subject: `Wise received ${amount} for ${ref} (${name})`,
        headline: counted ? `Paid: ${amount}` : `Wise received ${amount}`,
        lines: [counted ? `${why} It is marked as paid. If that's wrong, press Undo on the Money page.` : `${why} Only an email says so yet: look at it, then tap Checked.`],
        card: teamCard(f, undefined, { extra: [{ label: 'Wise received', value: amount, strong: true }] }),
        button: { label: counted ? 'Open the stay' : 'Check payment', url },
        next: counted ? '' : 'When you tap Checked, they get "You\'re coming!" by email.',
      }),
      subject: `Wise received ${amount} for ${ref} (${name})`,
    }
  },
  cancelled: (name: string, s: S, url: string): StayEmail => (f = NO_FACTS) => teamMsg(f, {
    subject: `${name} cancelled their stay of ${day(when(f, s).checkIn)}`,
    headline: `${name} cancelled their stay`,
    lines: ['They cancelled on their private link. The room goes back on the calendar.'],
    card: teamCard(f, s, { extra: [{ label: 'Cancelled', value: 'By them, on their private link', strong: true }] }),
    button: { label: 'Open the stay', url },
    next: 'If they paid anything, settle it with them.',
  }),
}

export const toTeamDaily = {
  holdEnded: (name: string, url: string): StayEmail => (f = NO_FACTS) => teamMsg(f, {
    subject: `The room hold ran out for ${name}: the room is available again`,
    headline: `The room hold ran out for ${name}`,
    lines: ["They didn't finish booking in time, so the room is available again. The stay is back In review."],
    card: teamCard(f, undefined, { extra: [{ label: 'Hold', value: 'Ran out: the room is available again', strong: true }] }),
    button: { label: 'Open the stay', url },
    next: 'Ask them if they still want to come; approve the stay again to hold a room.',
  }),
  /** The day after an arrival day, nobody has tapped Confirm arrival (the daily job, once): maybe a no-show */
  notArrived: (name: string, checkIn: string, url: string): StayEmail => (f = NO_FACTS) => teamMsg(f, {
    subject: `${name} was due yesterday: did they arrive?`,
    headline: `Did ${name} arrive?`,
    lines: [`They were due on ${day(checkIn)}, and nobody has tapped Confirm arrival yet.`],
    card: teamCard(f, undefined, { extra: [{ label: 'Arrival', value: 'Not confirmed', strong: true }] }),
    button: { label: 'Open the stay', url },
    next: "If they're here, tap Confirm arrival. If not, call them, then move or cancel the stay.",
  }),
  /** The morning summary, only when there's something to do (not about one stay: no card, no reference) */
  morning: (lines: string[], url: string): StayMessage => ({
    subject: `${COMMUNITY_NAME} stays today: ${lines.join(', ')}`,
    headline: `${COMMUNITY_NAME} stays today`,
    lines: [],
    // "2 applied" → Applied: 2, one row each, so the morning's work reads at a glance (arrivals among them)
    card: { rows: lines.map(l => { const m = /^(\d+) (.+)$/.exec(l); return m ? { label: m[2][0].toUpperCase() + m[2].slice(1), value: m[1], strong: true } : { label: l, value: '✓' } }) },
    cardFirst: true,
    button: { label: 'Open People', url },
    next: 'Everything waiting is at the top of Admin › People: Applications to review, then Contacts with Needs action.',
    reach: TEAM_REACH, why: TEAM_WHY,
  }),
}

/** The team's emails about the booking itself, not one stay */
export const toTeamNotice = {
  /** Someone made an account (lib/signup-notice.ts): confirmed their email after Sign up, or set a password on their
   *  stay's private link. Only with stays.signupEmail on (Sonia, 11 Dec: "Yes, add sign-ups") */
  newAccount: (o: { name: string; email: string; invitedBy: string | null; fromStay: boolean; url: string }): StayMessage => ({
    subject: `New account on the ${PORTAL}: ${o.name}`,
    headline: `${o.name} made an account`,
    lines: [
      o.fromStay
        ? `${o.name} made their account from their stay's private link.`
        : `${o.name} signed up and confirmed their email. They're setting up their profile now.`,
    ],
    card: { rows: [
      { label: 'Name', value: o.name, strong: true },
      { label: 'Email', value: o.email },
      ...(o.invitedBy ? [{ label: 'Invited by', value: o.invitedBy }] : []),
    ] },
    cardFirst: true,
    button: { label: 'Open People', url: o.url },
    next: 'Say hello, or check who they are, from their row in Admin › People.',
    reach: `Sent by the ${PORTAL}.`, why: TEAM_WHY,
  }),
  /** Someone asked for their account to be deleted (/account/delete) */
  deleteAccount: (o: { email: string; url: string }): StayMessage => ({
    subject: `Delete an account on the ${PORTAL}: ${o.email}`,
    headline: 'Someone asked for their account to be deleted',
    lines: [`${o.email} asked for their account, profile and chat messages to be deleted. They were told it's done within 30 days, and that records of stays and payments are kept for as long as the law asks.`],
    card: { rows: [{ label: 'Email', value: o.email, strong: true }] },
    button: { label: 'Open People', url: o.url },
    next: 'Check first that they have no stay coming up. They can still take the request back until the account is gone.',
    reach: `Sent by the ${PORTAL}.`, why: TEAM_WHY,
  }),
  /** Finish booking can't read an agreements note from the second brain (lib/agreement-copies.ts): at most once a day */
  agreementsUnread: (o: { title: string; path: string; why: string; savedOn: string | null; noteUrl: string }): StayMessage => ({
    subject: `Booking can't read the ${o.title} from the second brain`,
    headline: `Booking can't read the ${o.title}`,
    lines: [
      `Finish booking couldn't read "${o.path}" from the second brain (${o.why}).`,
      o.savedOn
        ? `Guests are seeing the saved copy from ${o.savedOn}, and agree to that version.`
        : `There's no saved copy yet, so guests finishing their booking go without it and agree to "draft".`,
      "Check the portal's GitHub token (SECOND_BRAIN_GITHUB_TOKEN), and that the note is still at that path.",
    ],
    button: { label: 'Open the note', url: o.noteUrl },
    next: 'This email comes at most once a day for each note, while it keeps failing.',
    reach: `Sent by the ${PORTAL}.`, why: TEAM_WHY,
  }),
}

