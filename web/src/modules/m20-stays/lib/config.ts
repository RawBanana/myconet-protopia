/**
 * The community's stay settings, from instance/config.jsonc › "stays" (the same key as the prices; scripts/instance.mjs
 * passes the public part as NEXT_PUBLIC_STAY_REQUESTS, only when "stays.requests" is true). Empty = the Stays module
 * is off: its pages answer 404 and nothing in the menu mentions it.
 *
 * What the database needs to decide lives there instead: the reference prefix and the general managers
 * (public.stay_settings) and the hospitality lead (a lead of a circle with the "hosting" duty).
 */

import type { MinStay } from './min-stay'
import { goodAnalyticsId } from './visit-count'
import { wiseBase } from './wise-link'

export interface StayDetail { label: string; value: string }

export interface StaySettings {
  /** A Google Meet booking page, for when there's more to talk about */
  meetLink: string
  /** The deposit: `max`, or `percent` of the total, whichever is less */
  deposit: { max: number; percent: number }
  /** Days a confirmed stay holds its room for Finish booking */
  holdDays: number
  /** The shortest stay in nights (0 = none; never for camping), and whether shorter requests are refused (lib/min-stay.ts) */
  minStay: MinStay
  /** Wise. `payMe`: the community's own Wise link or Wisetag ("yourname"): each payment gets it with its amount, currency
   *  and reference filled in (lib/wise-link.ts), unless an admin pasted a Wise link for the stay. `details`: the account
   *  details, each with a copy button, shown only when there's no link at all */
  wise: { details: StayDetail[]; payMe: string }
  /** Cloudflare Turnstile site key for the public booking link; empty = the public link stays closed */
  turnstileSiteKey: string
  /** The website's Google Analytics measurement id, for the public booking page only; empty = off (lib/visit-count.ts) */
  googleAnalyticsId: string
  /** What a guest agrees to before paying: the community's values (from the Blueprint), the Community Agreements and
   *  the stay agreement. `note` and `stayNote` are paths in the second brain (knowledge.repo), read live
   *  (lib/agreements.ts) and versioned by their front matter; without them, `url` is linked and `version` kept */
  agreements: { version: string; url: string; title: string; note: string; stayNote: string }
  /** Work-trade. From `fromHours` hours a week the hours pay for a dorm bed and the person pays `perDay` for food (0 =
   *  off), on a stay of `fromNights` nights or more (0 = any length). Under that, every full `everyHours` hours a week
   *  take `offPerMonth` off the price, pro rata by nights (0 = off). `inPrice`: food is in every place's price (and
   *  work-trade's food is in its deal), so Extra charges don't offer food (Sonia, 8 Dec) */
  food: { perDay: number; fromHours: number; fromNights: number; everyHours: number; offPerMonth: number; inPrice: boolean }
  /** Apprentices: `perMonth` for the stay (food included, pro rata past whole months), only once the team sets the
   *  stay's type to Apprentice (stay_staff.guest_type); 0 = no apprentice price. `url`: the program's page, linked
   *  from the booking's hours step ("Want to become an apprentice?"); empty = no link. With `summary` set, the booking
   *  offers the program as its own short application (book/BookFlow.tsx, "Here for the apprentice program?"): a screen
   *  about it (`summary`, `months`, `group`, `tracks`, the price and `url`), then a few questions; it lands in People as
   *  a Lead, and only the team makes someone an apprentice. Empty `summary` = only the link */
  apprentice: { perMonth: number; url: string; summary: string; months: number; group: string; tracks: string[]; scholarships: boolean }
  /** The name of the button that puts People's grid in the team's own sheet's column order ("Sheet order" when empty) */
  sheetName: string
  /** Where a guest leaves a review (Google, a volunteering site…): the menu's next step asks for one in the two weeks after a
   *  stay ends. Empty = never asked */
  reviewUrl: string
  /** The guide a guest gets two days before arriving (how to get here, what to bring, the first day): a link, https
   *  only, and what to call it ("your welcome guide"). Empty url = the email links their stay instead */
  arrivalGuide: { url: string; title: string }
}

function read(): StaySettings | null {
  const raw = process.env.NEXT_PUBLIC_STAY_REQUESTS
  if (!raw) return null
  try {
    const v = JSON.parse(raw) as Partial<StaySettings>
    const max = Number(v.deposit?.max), percent = Number(v.deposit?.percent)
    return {
      meetLink: typeof v.meetLink === 'string' ? v.meetLink : '',
      deposit: { max: max >= 0 ? max : 500, percent: percent >= 0 && percent <= 100 ? percent : 50 },
      holdDays: Number(v.holdDays) >= 1 ? Math.round(Number(v.holdDays)) : 3,
      minStay: { nights: Number(v.minStay?.nights) > 0 ? Math.round(Number(v.minStay?.nights)) : 0, refuse: v.minStay?.refuse === true },
      wise: {
        details: Array.isArray(v.wise?.details) ? v.wise.details.filter(d => d && typeof d.label === 'string').map(d => ({ label: d.label, value: String(d.value ?? '') })) : [],
        payMe: typeof v.wise?.payMe === 'string' ? v.wise.payMe.trim() : '',
      },
      turnstileSiteKey: typeof v.turnstileSiteKey === 'string' ? v.turnstileSiteKey : '',
      googleAnalyticsId: goodAnalyticsId(v.googleAnalyticsId),
      agreements: {
        version: typeof v.agreements?.version === 'string' && v.agreements.version.trim() ? v.agreements.version.trim().slice(0, 40) : 'draft',
        url: typeof v.agreements?.url === 'string' ? v.agreements.url : '',
        title: typeof v.agreements?.title === 'string' && v.agreements.title ? v.agreements.title : 'Community Agreements',
        note: typeof v.agreements?.note === 'string' ? v.agreements.note.trim() : '',
        stayNote: typeof v.agreements?.stayNote === 'string' ? v.agreements.stayNote.trim() : '',
      },
      food: {
        perDay: Number(v.food?.perDay) > 0 ? Number(v.food?.perDay) : 0,
        fromHours: Number(v.food?.fromHours) > 0 ? Number(v.food?.fromHours) : 20,
        everyHours: Number(v.food?.everyHours) > 0 ? Math.round(Number(v.food?.everyHours)) : 0,
        offPerMonth: Number(v.food?.offPerMonth) > 0 ? Number(v.food?.offPerMonth) : 0,
        fromNights: Number(v.food?.fromNights) > 0 ? Math.round(Number(v.food?.fromNights)) : 0,
        inPrice: v.food?.inPrice === true,
      },
      apprentice: {
        perMonth: Number(v.apprentice?.perMonth) > 0 ? Number(v.apprentice?.perMonth) : 0,
        url: typeof v.apprentice?.url === 'string' && /^https:\/\//.test(v.apprentice.url) ? v.apprentice.url : '',
        summary: typeof v.apprentice?.summary === 'string' ? v.apprentice.summary.trim().slice(0, 400) : '',
        months: Number(v.apprentice?.months) > 0 ? Math.round(Number(v.apprentice?.months)) : 0,
        group: typeof v.apprentice?.group === 'string' ? v.apprentice.group.trim().slice(0, 40) : '',
        tracks: Array.isArray(v.apprentice?.tracks) ? v.apprentice.tracks.filter(t => typeof t === 'string' && t.trim()).map(t => t.trim().slice(0, 60)).slice(0, 12) : [],
        scholarships: v.apprentice?.scholarships === true,
      },
      sheetName: typeof v.sheetName === 'string' ? v.sheetName.trim().slice(0, 40) : '',
      reviewUrl: typeof v.reviewUrl === 'string' && /^https:\/\//.test(v.reviewUrl) ? v.reviewUrl : '',
      arrivalGuide: {
        url: typeof v.arrivalGuide?.url === 'string' && /^https:\/\//.test(v.arrivalGuide.url) ? v.arrivalGuide.url : '',
        title: typeof v.arrivalGuide?.title === 'string' && v.arrivalGuide.title.trim() ? v.arrivalGuide.title.trim().slice(0, 60) : 'your welcome guide',
      },
    }
  } catch {
    return null
  }
}

export const STAY_SETTINGS: StaySettings | null = read()

/** The shortest stay (lib/min-stay.ts); 0 nights = no rule */
export const MIN_STAY: MinStay = STAY_SETTINGS?.minStay ?? { nights: 0, refuse: false }

/** The Stays module is on for this community */
export const STAYS_ON = STAY_SETTINGS !== null

/** Payment details are set up when at least one line has a value */
export const paymentReady = (s: StaySettings | null = STAY_SETTINGS) => !!s && s.wise.details.some(d => d.value.trim())

/** The community's own Wise link, to fill in per payment (lib/wise-link.ts); '' when not set or not a Wise link */
export const wisePayMe = (s: StaySettings | null = STAY_SETTINGS) => (s ? wiseBase(s.wise.payMe) : '')
