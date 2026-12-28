/**
 * One shape for a stay's answers, from the booking link, Plan a stay or an admin's "Add a stay by hand", checked the
 * same way everywhere (on the server; the screens check as a courtesy). Returns the clean values or the first problem
 * in words a guest understands.
 */
import { isCampSpot } from './camping'
import { campChannel } from './camping-sites'
import { LIVING_QUESTIONS } from './living-questions'
import type { StayAnswers } from './types'

export interface PersonInput { firstName: string; lastName: string; email: string | null; isChild: boolean; age: number | null }

export interface StayInput {
  checkIn: string | null
  checkOut: string | null
  itemId: string | null
  nothingFree: boolean
  wish: string | null
  /** The booker first */
  people: PersonInput[]
  phone: string | null
  hoursPerWeek: number | null
  skills: string[]
  answers: StayAnswers
  /** A lead (added by hand from a DM): no request yet, so no dates or room needed */
  lead?: boolean
}

const DATE = /^\d{4}-\d{2}-\d{2}$/
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const str = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '')

/** WhatsApp with its country code: "+506 8888 7777" → "+50688887777"; null when it isn't one */
export function cleanPhone(v: unknown): string | null {
  const s = str(v, 40).replace(/[\s().-]/g, '').replace(/^00/, '+')
  return /^\+[1-9]\d{6,14}$/.test(s) ? s : null
}

export function parseStayInput(raw: unknown, opts: { needEmail?: boolean; needPhone?: boolean; needAbout?: boolean; today?: string; lead?: boolean; apprentice?: string[] } = {}): { ok: true; value: StayInput } | { ok: false; error: string } {
  const b = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
  const checkIn = DATE.test(str(b.checkIn, 10)) ? str(b.checkIn, 10) : null
  const checkOut = DATE.test(str(b.checkOut, 10)) ? str(b.checkOut, 10) : null
  if ((checkIn && !checkOut) || (!checkIn && checkOut)) return { ok: false, error: 'Pick the day you arrive and the day you leave.' }
  if (checkIn && checkOut && checkIn >= checkOut) return { ok: false, error: 'The day you leave comes after the day you arrive.' }
  if (checkIn && opts.today && checkIn < opts.today) return { ok: false, error: 'Those dates have passed.' }
  const nothingFree = b.nothingFree === true
  const itemId = !nothingFree && UUID.test(str(b.itemId, 36)) ? str(b.itemId, 36) : null
  if (!itemId && !nothingFree && !opts.lead) return { ok: false, error: 'Pick a room, or tick "Nothing I want is available".' }
  if (!checkIn && !nothingFree && !opts.lead) return { ok: false, error: 'Pick your dates on the calendar.' }

  const rawPeople = Array.isArray(b.people) ? b.people.slice(0, 12) : []
  const people: PersonInput[] = []
  for (const [i, p] of rawPeople.entries()) {
    const o = (p && typeof p === 'object' ? p : {}) as Record<string, unknown>
    const isChild = o.isChild === true
    const firstName = str(o.firstName, 80)
    const email = str(o.email, 200).toLowerCase() || null
    const age = isChild ? Math.round(Number(o.age)) : null
    if (!firstName) return { ok: false, error: i === 0 ? 'Tell us your first name.' : isChild ? 'Each child needs a first name.' : 'Each person coming needs a first name.' }
    if (isChild && !(age !== null && age >= 0 && age <= 17)) return { ok: false, error: `How old is ${firstName}?` }
    if (email && !EMAIL.test(email)) return { ok: false, error: `${firstName}'s email doesn't look right.` }
    if (!isChild && !email && (i === 0 ? opts.needEmail !== false : true)) return { ok: false, error: i === 0 ? 'We need your email to send your private link.' : `${firstName} needs an email for their invite.` }
    if (i === 0 && isChild) return { ok: false, error: 'The person booking is an adult.' }
    people.push({ firstName, lastName: str(o.lastName, 80), email, isChild, age })
  }
  if (!people.length) return { ok: false, error: 'Tell us your name.' }
  const emails = people.map(p => p.email).filter(Boolean)
  if (new Set(emails).size !== emails.length) return { ok: false, error: 'Each person needs their own email.' }

  const phone = cleanPhone(b.phone)
  if (str(b.phone, 40) && !phone) return { ok: false, error: 'Your number needs its country code, like +506 8888 7777.' }
  if (opts.needPhone && !phone) return { ok: false, error: 'We need your WhatsApp or phone number, with its country code.' }
  if (opts.lead && !phone && !people[0]?.email) return { ok: false, error: 'A WhatsApp number or an email, so the team can reach them.' }

  const hours = b.contribute === false ? null : Math.round(Number(b.hoursPerWeek))
  const hoursPerWeek = hours !== null && hours > 0 && hours <= 80 ? hours : null
  const skills = Array.isArray(b.skills) ? [...new Set(b.skills.map(s => str(s, 60)).filter(Boolean))].slice(0, 20) : []

  const a = (b.answers && typeof b.answers === 'object' ? b.answers : {}) as Record<string, unknown>
  const answers: StayAnswers = {}
  if (str(a.about, 1000)) answers.about = str(a.about, 1000)
  if (str(a.what_brings_you, 1000)) answers.what_brings_you = str(a.what_brings_you, 1000)
  for (const q of LIVING_QUESTIONS) if (str(a[q.key], 1000)) answers[q.key] = str(a[q.key], 1000)
  if (['no', 'part_time', 'full_time'].includes(str(a.daily_work, 20))) answers.daily_work = str(a.daily_work, 20) as StayAnswers['daily_work']
  if (str(a.exchange_experience, 500)) answers.exchange_experience = str(a.exchange_experience, 500)
  if (str(a.heard_from, 200)) answers.heard_from = str(a.heard_from, 200)
  if (isCampSpot(a.camp_spot)) answers.camp_spot = a.camp_spot
  if (typeof a.show_profile === 'boolean') answers.show_profile = a.show_profile
  if (typeof a.no_whatsapp === 'boolean') answers.no_whatsapp = a.no_whatsapp
  if (a.account === 'join' || a.account === 'guest') answers.account = a.account
  // An application to the apprentice program (opts.apprentice: the program's tracks): a start month, tracks, scholarship
  if (opts.apprentice && a.apprentice && typeof a.apprentice === 'object') {
    const ap = a.apprentice as Record<string, unknown>
    const start = str(ap.start, 10)
    const tracks = Array.isArray(ap.tracks) ? [...new Set(ap.tracks.map(t => str(t, 60)).filter(t => opts.apprentice!.includes(t)))].slice(0, 3) : []
    answers.apprentice = {
      start: /^\d{4}-\d{2}$/.test(start) ? start : 'flexible', tracks, scholarship: ap.scholarship === true,
      ...(ap.scholarship === true && str(ap.scholarship_note, 300) ? { scholarship_note: str(ap.scholarship_note, 300) } : {}),
    }
  }

  // A new request answers both questions about them (Sonia, 28 Nov); changes to an older request don't need them
  if (opts.needAbout && (answers.about ?? '').length < 3) return { ok: false, error: 'Tell us what you do and what you\'re working on: a line or two is plenty.' }
  if (opts.needAbout && (answers.what_brings_you ?? '').length < 3) return { ok: false, error: 'Tell us what brings you here: a line or two is plenty.' }

  return { ok: true, value: { lead: !!opts.lead, checkIn, checkOut, itemId, nothingFree, wish: nothingFree ? str(b.wish, 500) || null : null, people, phone, hoursPerWeek, skills, answers } }
}

/** "?via=instagram", "?via=lena", "?via=member:sonia": the channel and who shared it (a username), never asked */
export function parseVia(via: unknown): { channel: string | null; username: string | null; note: string | null } {
  const v = str(via, 80).toLowerCase().replace(/[^a-z0-9:_.-]/g, '')
  if (!v) return { channel: null, username: null, note: null }
  const [a, b] = v.split(':')
  if (b) return { channel: a || 'member', username: b, note: v }
  // A camping page or listing: the note keeps which one, for its name (show.ts, sourceLabel) and the Camping page's results
  const camp = campChannel(v)
  if (camp) return { channel: camp, username: null, note: v }
  const known = ['website', 'instagram', 'facebook', 'whatsapp', 'google', 'newsletter', 'mastodon', 'workaway', 'website-form', 'badge']
  return known.includes(a) ? { channel: a, username: null, note: v } : { channel: 'link', username: a, note: v }
}
