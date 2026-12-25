/** How stays are written on screen and in emails: dates, money, names, WhatsApp. */
import { COMMUNITY_NAME } from '@/core/lib/instance'
import { campSite } from './camping-sites'
import { EARLY, type Stage } from './stages'
import type { StayPersonRow } from './types'
import { fmtDate } from '@/core/lib/format'

/** "12 Jan" from YYYY-MM-DD (no time zone shifts: a stay's dates are calendar days) */
export function day(d: string | null | undefined): string {
  return fmtDate(d?.slice(0, 10), 'day', { empty: '' })
}

/** "12 Jan – 23 Feb", with the year when it isn't this year */
export function dates(checkIn: string | null, checkOut: string | null, now = new Date()): string {
  if (!checkIn && !checkOut) return 'No dates yet'
  const year = (d: string | null) => (d ? Number(d.slice(0, 4)) : now.getFullYear())
  const y = year(checkOut ?? checkIn) !== now.getFullYear() ? ` ${year(checkOut ?? checkIn)}` : ''
  return `${day(checkIn) || '?'} – ${day(checkOut) || '?'}${y}`
}

export function money(amount: number | null | undefined, currency = 'USD'): string {
  if (amount === null || amount === undefined) return ''
  const whole = Math.abs(amount - Math.round(amount)) < 0.005
  try {
    return new Intl.NumberFormat('en-US', { style: 'currency', currency, minimumFractionDigits: whole ? 0 : 2, maximumFractionDigits: whole ? 0 : 2 }).format(amount)
  } catch {
    return `${currency} ${amount.toFixed(2)}`
  }
}

export const fullName = (p: Pick<StayPersonRow, 'first_name' | 'last_name'>) => [p.first_name, p.last_name].filter(Boolean).join(' ')

/** "Lena + 2" for a list row: the booker and how many more */
export function partyName(people: StayPersonRow[]): string {
  const booker = people.find(p => p.is_booker) ?? people[0]
  if (!booker) return 'Someone'
  const more = people.length - 1
  return more > 0 ? `${fullName(booker)} + ${more}` : fullName(booker)
}

/** A phone to call or text: tel: and sms: links, for someone without WhatsApp */
export const telLink = (phone: string | null | undefined) => (phone ? `tel:${phone.replace(/[^\d+]/g, '')}` : null)
export const smsLink = (phone: string | null | undefined) => (phone ? `sms:${phone.replace(/[^\d+]/g, '')}` : null)

/** wa.me wants the number's digits with the country code, nothing else */
export const whatsappLink = (phone: string | null | undefined, text?: string) =>
  phone ? `https://wa.me/${phone.replace(/\D/g, '')}${text ? `?text=${encodeURIComponent(text)}` : ''}` : null

/**
 * The first line of a WhatsApp message to a guest, typed in for the team (Sonia, 1 Dec: "Hey Ana, Alban from Protopia
 * here. Just saw your application", and never the PROTO reference). `me` is the signed-in team member's first name;
 * without it (a team email, read by several people) the community writes. "Just saw your application" only while the
 * stay is still an application; a booked or arrived guest gets the hello alone. They finish the message in WhatsApp.
 */
export function waHello(o: { guest?: string | null; me?: string | null; stage?: Stage | null }): string {
  const who = o.me?.trim() ? `${o.me.trim()} from ${COMMUNITY_NAME}` : COMMUNITY_NAME
  const applied = !!o.stage && (EARLY.includes(o.stage) || o.stage === 'waiting_list')
  return `Hey${o.guest?.trim() ? ` ${o.guest.trim()}` : ''}, ${who} here.${applied ? ' Just saw your application' : ''} `
}

/** Where a stay came from, in words */
/** What the guest typed in "How did you hear about us?", made readable: "insta" → "Instagram (they said)" */
export function heardLabel(text: string | null | undefined): string | null {
  const t = text?.trim()
  if (!t) return null
  const k = t.toLowerCase()
  const known: [RegExp, string][] = [
    [/^(ig|insta|instagram)\b/, 'Instagram'], [/^(fb|facebook)\b/, 'Facebook'], [/^google\b/, 'Google'], [/^(whatsapp|wa)\b/, 'WhatsApp'],
    [/^(tiktok|tik tok)\b/, 'TikTok'], [/^(youtube|yt)\b/, 'YouTube'], [/^(workaway)\b/, 'Workaway'], [/^(worldpackers)\b/, 'Worldpackers'],
    [/^(friend|a friend|friends|word of mouth)\b/, 'A friend'], [/^(website|web|site)\b/, 'The website'],
  ]
  const hit = known.find(([re]) => re.test(k))
  return hit ? `${hit[1]} (they said)` : `Asked: ${t.slice(0, 60)}`
}

export function sourceLabel(channel: string | null, note: string | null, byName?: string | null, heardFrom?: string | null): string {
  const c = (channel ?? '').toLowerCase()
  // "asked": the link didn't say, so the booking asked them; their own words, made readable
  if (c === 'asked') return heardLabel(heardFrom) ?? 'They didn\'t say'
  const named: Record<string, string> = {
    website: 'The website', instagram: 'Instagram', facebook: 'Facebook', whatsapp: 'WhatsApp', google: 'Google',
    newsletter: 'The newsletter', 'website-form': 'The old website form', member: 'A member', badge: 'A badge someone shared', portal: 'Stay with us, in the portal',
    // Imported from the room bookings before Stays existed: not the Bookings page (QA, 29 Nov)
    bookings: 'Imported room booking', camping: 'A camping website',
  }
  const site = campSite(note)
  if (site && ['website', 'camping', 'link'].includes(c)) return site
  const base = named[c] ?? (c ? c[0].toUpperCase() + c.slice(1) : '')
  if (byName) return base ? `${base}, shared by ${byName}` : `Shared by ${byName}`
  return base || (note ? note : 'Not known')
}

/** Today in the community's time zone, as YYYY-MM-DD */
export function todayKey(timeZone = process.env.COMMUNITY_TIME_ZONE || 'UTC', now = new Date()): string {
  try {
    return new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(now)
  } catch {
    return now.toISOString().slice(0, 10)
  }
}

/** The last minute (23:59) of a day ("2026-12-06") in a time zone, as a moment */
export function endOfDay(key: string, timeZone = COMMUNITY_TZ): Date {
  const utc = new Date(`${key}T23:59:00Z`)
  try {
    const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })
      .formatToParts(utc).map(x => [x.type, x.value]))
    const asLocal = Date.UTC(Number(p.year), Number(p.month) - 1, Number(p.day), Number(p.hour), Number(p.minute))
    return new Date(utc.getTime() - (asLocal - utc.getTime()))
  } catch {
    return utc
  }
}

/** Whole days from one day key to another (negative when `to` is earlier) */
export function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T12:00:00Z`) - Date.parse(`${from}T12:00:00Z`)) / 86400000)
}

export function addDays(key: string, n: number): string {
  const d = new Date(`${key}T12:00:00Z`)
  d.setUTCDate(d.getUTCDate() + n)
  return d.toISOString().slice(0, 10)
}

/**
 * An email we can write to: people brought in from the old sheets have a stand-in address on a domain that can't
 * receive mail (`…@unclaimed.protopia.invalid`, ghost profiles), which counts as no email at all
 */
export function realEmail(e: string | null | undefined): string | null {
  const t = e?.trim()
  return t && !/\.invalid$/i.test(t) ? t : null
}

/**
 * The community's time zone, the same on the server and in the browser (the browser's own zone would draw a different
 * time than the server did, and React stops with error #418)
 */
export const COMMUNITY_TZ = process.env.NEXT_PUBLIC_COMMUNITY_TIME_ZONE || process.env.COMMUNITY_TIME_ZONE || 'UTC'

/** "12 Jan" for a moment (a timestamp), in the community's time zone */
export function dayAt(iso: string | null | undefined): string {
  return fmtDate(iso, 'day', { timeZone: COMMUNITY_TZ, empty: '' })
}

/** "12 Jan, 14:05" for a moment, in the community's time zone */
export function when(iso: string | null | undefined): string {
  return fmtDate(iso, 'dayTime', { timeZone: COMMUNITY_TZ, empty: '' })
}

/** "8 Mar", with the year when it isn't this year ("8 Mar 2027"): for a single date shown on its own */
export function dayY(d: string | null | undefined, now = new Date()): string {
  if (!d) return ''
  const y = Number(d.slice(0, 4))
  return y && y !== now.getFullYear() ? `${day(d)} ${y}` : day(d)
}

/** When an apprentice applicant could start ('YYYY-MM' or 'flexible'), as "March 2027" or "Flexible" */
export function startMonth(start: string | undefined): string {
  if (!start || !/^\d{4}-\d{2}$/.test(start)) return 'Flexible'
  return fmtDate(`${start}-01`, 'monthLongYear')
}
