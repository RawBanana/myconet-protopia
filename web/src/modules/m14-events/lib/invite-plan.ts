/**
 * Calendar invites: who should be sent what, worked out from the calendar, who is on site and what each person was sent
 * before. Pure functions (invite-plan.test.ts); lib/invites.ts reads, sends and saves.
 *
 * One rule covers a new event, a change, a cancellation, an arrival and a departure: what someone's calendar should hold
 * from now on is compared with what it holds (`calendar_invites.snapshot`), and only a difference is emailed.
 *   - The past is never touched: once an event has started, nothing about it is sent
 *   - A repeating event from a linked calendar is one invite that repeats, not one email per date
 *   - Someone gets the events on the days they're here: up to the day before they leave
 *   - A members-only event goes only to people who have joined
 *   - A new description alone sends nothing; it goes along with the next real change
 */
import type { EventKind } from '../types'

export interface InviteEvent {
  id: string; title: string; description: string | null; location: string | null; online_url: string | null
  starts_at: string; ends_at: string | null; all_day: boolean; kind: EventKind; is_public: boolean
  feed_id: string | null; external_uid: string | null
}
/** An adult on site; email null = we have none (a data gap). `until`: the day they leave, null = open */
export interface InvitePerson { profile_id: string | null; person_id: string | null; name: string; email: string | null; until: string | null; joined: boolean }
/** One date of an event. `o`: when the repeat puts it (its place in the series), `s`/`e`: when it really is */
export interface Occ { o: string; s: string; e: string; title: string; location: string | null; url: string | null }
export interface Snapshot { title: string; description: string | null; allDay: boolean; eventId: string; repeats: boolean; occ: Occ[]; upTo: string; last: string }
export interface InviteRow {
  id: string; invite_key: string; email: string; uid: string; sequence: number; state: 'sent' | 'cancelled' | 'failed'
  snapshot: Snapshot | null; tries: number; next_try_at: string | null
}
export interface InviteState {
  now: string; today: string
  settings: { enabled: boolean; kinds: EventKind[]; days_ahead: number; last_run_at: string | null; last_error: string | null }
  people: InvitePerson[]; optouts: string[]; choices: Record<string, boolean>; sent_24h: number
  invites: InviteRow[]; events: InviteEvent[]
}
export interface InviteAction {
  method: 'REQUEST' | 'CANCEL'
  /** For the subject: a first invite, a change to one, or a cancellation */
  what: 'new' | 'changed' | 'cancelled'
  key: string; email: string; profileId: string | null; snapshot: Snapshot; prev: InviteRow | null
}

/** What the Calendar invites window shows (GET /api/calendar/invites) */
export interface InviteOverview {
  enabled: boolean; kinds: EventKind[]; daysAhead: number; lastRunAt: string | null; lastError: string | null; sent24h: number
  /** The live portal, which sends; a copy on someone's computer doesn't */
  live: boolean
  people: { profileId: string | null; name: string; state: 'ok' | 'missing' | 'stopped' }[]
  /** Emails waiting, and the events they're about */
  emails: number
  next: { key: string; what: InviteAction['what']; title: string; when: string; people: number }[]
}

const DAY = 86400000
/** A repeating invite covers this many days, and is sent again, longer, once fewer than EXTEND_AT are left */
const REPEAT_DAYS = 56
const EXTEND_AT = 14

const iso = (t: number) => new Date(t).toISOString()

let fmt: { tz: string; f: Intl.DateTimeFormat } | null = null
/** An instant on the community's clock: "2026-12-27" and "19:00" */
export function local(t: string, tz: string): { day: string; time: string } {
  if (fmt?.tz !== tz) fmt = { tz, f: new Intl.DateTimeFormat('en-CA', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }) }
  const p = Object.fromEntries(fmt.f.formatToParts(new Date(t)).map(x => [x.type, x.value]))
  return { day: `${p.year}-${p.month}-${p.day}`, time: `${p.hour}:${p.minute}` }
}

/**
 * What an invite belongs to: the event, or its whole series when a linked calendar repeats it (the uid is
 * "<series>#<this date's place>", lib/feeds.ts). The time of day is part of it, so a series moved to another hour is a new one
 */
export function inviteKey(e: Pick<InviteEvent, 'id' | 'feed_id' | 'external_uid'>, tz: string): string {
  const cut = e.external_uid?.lastIndexOf('#') ?? -1
  const at = cut > 0 ? e.external_uid!.slice(cut + 1) : ''
  if (!e.feed_id || !at || Number.isNaN(Date.parse(at))) return `event:${e.id}`
  return `series:${e.feed_id}:${e.external_uid!.slice(0, cut)}:${local(iso(Date.parse(at)), tz).time}`
}

interface Group { key: string; events: InviteEvent[]; repeats: boolean }

function groups(events: InviteEvent[], tz: string): Map<string, Group> {
  const out = new Map<string, Group>()
  for (const e of events) {
    const key = inviteKey(e, tz)
    const g = out.get(key) ?? { key, events: [], repeats: key.startsWith('series:') }
    g.events.push(e)
    out.set(key, g)
  }
  return out
}

function occ(e: InviteEvent, repeats: boolean): Occ {
  const place = repeats ? iso(Date.parse(e.external_uid!.slice(e.external_uid!.lastIndexOf('#') + 1))) : iso(Date.parse(e.starts_at))
  const s = iso(Date.parse(e.starts_at))
  return { o: place, s, e: e.ends_at ? iso(Date.parse(e.ends_at)) : e.all_day ? s : iso(Date.parse(s) + 3600000), title: e.title, location: e.location, url: e.online_url }
}

const same = (a: Occ[], b: Occ[]) => a.length === b.length && a.every((x, i) => {
  const y = b[i]
  return x.o === y.o && x.s === y.s && x.e === y.e && x.title === y.title && (x.location ?? '') === (y.location ?? '') && (x.url ?? '') === (y.url ?? '')
})
/** The title most of the dates have: one renamed date doesn't rename the series */
function commonTitle(list: Occ[]): string {
  const n = new Map<string, number>()
  for (const x of list) n.set(x.title, (n.get(x.title) ?? 0) + 1)
  return [...n].sort((a, b) => b[1] - a[1])[0][0]
}

/** Every email to send now, soonest event first, cancellations before everything */
export function planInvites(state: InviteState, tz: string): InviteAction[] {
  const { settings, today } = state
  const now = Date.parse(state.now)
  const byKey = groups(state.events, tz)
  const stopped = new Set(state.optouts.map(e => e.toLowerCase()))
  const rows = new Map(state.invites.map(r => [`${r.invite_key}\n${r.email}`, r]))
  const actions: InviteAction[] = []
  const ahead = (list: Occ[]) => list.filter(x => Date.parse(x.s) > now)

  // Two people with one address get one invite, for the longer of their stays
  const people = new Map<string, InvitePerson & { email: string }>()
  for (const p of state.people) {
    const email = p.email?.toLowerCase()
    if (!email || stopped.has(email)) continue
    const had = people.get(email)
    if (!had) people.set(email, { ...p, email })
    else people.set(email, { ...had, joined: had.joined || p.joined, until: had.until && p.until ? (had.until > p.until ? had.until : p.until) : null })
  }

  const seen = new Set<string>()
  for (const g of byKey.values()) {
    const choice = state.choices[g.key]
    for (const p of people.values()) {
      const id = `${g.key}\n${p.email}`
      const prev = rows.get(id) ?? null
      const holds = prev?.state === 'sent' && prev.snapshot ? prev.snapshot : null
      seen.add(id)
      if (prev?.next_try_at && Date.parse(prev.next_try_at) > now) continue

      // A repeating invite keeps the end it was sent with until that comes near, so it isn't sent again every day
      const keepEnd = holds && Date.parse(holds.upTo) - now >= EXTEND_AT * DAY
      const upTo = keepEnd ? holds.upTo : iso(now + REPEAT_DAYS * DAY)
      const mine = ahead(g.events
        .filter(e => (e.is_public || p.joined) && (!p.until || local(e.starts_at, tz).day < p.until) && local(e.starts_at, tz).day >= today)
        .map(e => occ(e, g.repeats)))
        .filter(x => !g.repeats || Date.parse(x.s) <= Date.parse(upTo))
        .sort((a, b) => a.o.localeCompare(b.o))
      // Someone who has it keeps hearing about it, even when its kind no longer sends new ones
      const near = mine.some(x => Date.parse(x.s) <= now + settings.days_ahead * DAY)
      const wanted = choice === false ? [] : holds ? mine : (choice || settings.kinds.includes(g.events[0].kind)) && near ? mine : []

      if (holds) {
        const had = ahead(holds.occ)
        if (!wanted.length) {
          if (had.length) actions.push({ method: 'CANCEL', what: 'cancelled', key: g.key, email: p.email, profileId: p.profile_id, snapshot: holds, prev })
          continue
        }
        if (same(had, wanted)) continue
      } else if (!wanted.length) continue

      // Dates already gone stay in the person's calendar
      const past = holds ? holds.occ.filter(x => Date.parse(x.s) <= now && !wanted.some(w => w.o === x.o)) : []
      const all = [...past, ...wanted].sort((a, b) => a.o.localeCompare(b.o))
      const first = g.events.find(e => ahead([occ(e, g.repeats)]).length) ?? g.events[0]
      actions.push({
        method: 'REQUEST', what: holds ? 'changed' : 'new', key: g.key, email: p.email, profileId: p.profile_id, prev,
        snapshot: {
          title: commonTitle(wanted), description: first.description, allDay: first.all_day, eventId: first.id, repeats: g.repeats,
          occ: all, upTo, last: all.reduce((m, x) => (x.s > m ? x.s : m), all[0].s),
        },
      })
    }
  }

  // What someone holds that isn't theirs any more: the event was deleted, or they left early
  for (const [id, r] of rows) {
    if (seen.has(id) || r.state !== 'sent' || !r.snapshot || stopped.has(r.email)) continue
    if (r.next_try_at && Date.parse(r.next_try_at) > now) continue
    if (ahead(r.snapshot.occ).length) actions.push({ method: 'CANCEL', what: 'cancelled', key: r.invite_key, email: r.email, profileId: null, snapshot: r.snapshot, prev: r })
  }

  const next = (a: InviteAction) => ahead(a.snapshot.occ)[0]?.s ?? a.snapshot.last
  return actions.sort((a, b) => Number(b.method === 'CANCEL') - Number(a.method === 'CANCEL') || next(a).localeCompare(next(b)) || a.email.localeCompare(b.email))
}

// ── The invite itself (iCalendar, RFC 5545 and 5546) ─────────────────────────

const text = (s: string) => s.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n').replace(/[\u0000-\u0008\u000b-\u001f]/g, '')
/** Lines of at most 75 bytes, never cut inside a character */
function fold(line: string): string {
  const enc = new TextEncoder()
  let out = '', width = 0
  for (const ch of line) {
    const n = enc.encode(ch).length
    if (width + n > 74) { out += '\r\n '; width = 1 }
    out += ch
    width += n
  }
  return out
}
const compact = (day: string, time: string) => `${day.replace(/-/g, '')}T${time.replace(':', '')}00`
const utc = (t: string) => t.slice(0, 19).replace(/[-:]/g, '') + 'Z'
const dayAfter = (day: string) => iso(Date.parse(`${day}T00:00:00Z`) + DAY).slice(0, 10)
const WEEKDAYS = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA']
const weekday = (day: string) => WEEKDAYS[new Date(`${day}T00:00:00Z`).getUTCDay()]

function zoneOffset(t: string, tz: string): string {
  const { day, time } = local(t, tz)
  const min = Math.round((Date.parse(`${day}T${time}:00Z`) - Math.floor(Date.parse(t) / 60000) * 60000) / 60000)
  const a = Math.abs(min)
  return `${min < 0 ? '-' : '+'}${String(Math.floor(a / 60)).padStart(2, '0')}${String(a % 60).padStart(2, '0')}`
}

export interface IcsInput {
  method: 'REQUEST' | 'CANCEL'; uid: string; sequence: number; snapshot: Snapshot; now: string; tz: string
  organizer: { name: string; email: string }
  /** The one person this copy is for: nobody else is named in it */
  attendee: { name: string; email: string }
  link: string
}

/** The calendar file for one person. The zone is written with one offset: fine where the clocks never change (Costa Rica) */
export function buildIcs(i: IcsInput): string {
  const { snapshot: s, tz } = i
  const times = (from: string, to: string) => {
    if (s.allDay) {
      const a = local(from, tz).day, z = local(to, tz).day
      return [`DTSTART;VALUE=DATE:${a.replace(/-/g, '')}`, `DTEND;VALUE=DATE:${dayAfter(z < a ? a : z).replace(/-/g, '')}`]
    }
    const a = local(from, tz), z = local(to, tz)
    return [`DTSTART;TZID=${tz}:${compact(a.day, a.time)}`, `DTEND;TZID=${tz}:${compact(z.day, z.time)}`]
  }
  const place = (t: string) => (s.allDay ? `;VALUE=DATE:${local(t, tz).day.replace(/-/g, '')}` : `;TZID=${tz}:${compact(local(t, tz).day, local(t, tz).time)}`)
  const quoted = (n: string) => `"${n.replace(/["\r\n\u0000-\u001f]/g, ' ').trim()}"`
  const event = (x: Pick<Occ, 's' | 'e' | 'title' | 'location' | 'url'>, more: string[]) => [
    'BEGIN:VEVENT',
    `UID:${i.uid}`,
    `DTSTAMP:${utc(i.now)}`,
    `SEQUENCE:${i.sequence}`,
    ...times(x.s, x.e),
    ...more,
    `SUMMARY:${text(x.title)}`,
    ...(x.location || x.url ? [`LOCATION:${text(x.location || x.url!)}`] : []),
    `DESCRIPTION:${text([s.description?.slice(0, 4000), x.url && x.location ? `Join online: ${x.url}` : '', i.link].filter(Boolean).join('\n\n'))}`,
    `URL:${i.link}`,
    `ORGANIZER;CN=${quoted(i.organizer.name)}:mailto:${i.organizer.email}`,
    `ATTENDEE;CUTYPE=INDIVIDUAL;ROLE=REQ-PARTICIPANT;PARTSTAT=NEEDS-ACTION;RSVP=FALSE;CN=${quoted(i.attendee.name)}:mailto:${i.attendee.email}`,
    `STATUS:${i.method === 'CANCEL' ? 'CANCELLED' : 'CONFIRMED'}`,
    // Everyone is invited to everything, so an invite doesn't mark anyone as busy
    'TRANSP:TRANSPARENT',
    'END:VEVENT',
  ]

  const body: string[] = []
  if (s.occ.length === 1) {
    body.push(...event(s.occ[0], []))
  } else {
    // Weekly on the weekdays it falls on, minus the dates it doesn't; a date that moved or was renamed says so itself
    const first = s.occ[0], last = s.occ[s.occ.length - 1]
    const days = s.occ.map(x => local(x.o, tz).day)
    const by = WEEKDAYS.filter(w => days.some(d => weekday(d) === w))
    const has = new Set(days)
    const skipped: string[] = []
    for (let d = days[0], n = 0; d <= days[days.length - 1] && n < 400; d = dayAfter(d), n++) if (by.includes(weekday(d)) && !has.has(d)) skipped.push(d)
    const at = local(first.o, tz).time
    const length = mostCommon(s.occ.map(x => Date.parse(x.e) - Date.parse(x.s)))
    const location = mostCommon(s.occ.map(x => x.location)), url = mostCommon(s.occ.map(x => x.url))
    const usual = { s: first.o, e: iso(Date.parse(first.o) + length), title: s.title, location, url }
    body.push(...event(usual, [
      `RRULE:FREQ=WEEKLY;BYDAY=${by.join(',')};UNTIL=${s.allDay ? days[days.length - 1].replace(/-/g, '') : utc(last.o)}`,
      ...skipped.map(d => (s.allDay ? `EXDATE;VALUE=DATE:${d.replace(/-/g, '')}` : `EXDATE;TZID=${tz}:${compact(d, at)}`)),
    ]))
    if (i.method === 'REQUEST') {
      for (const x of s.occ) {
        if (x.s === x.o && Date.parse(x.e) - Date.parse(x.s) === length && x.title === s.title && x.location === location && x.url === url) continue
        body.push(...event(x, [`RECURRENCE-ID${place(x.o)}`]))
      }
    }
  }

  const offset = zoneOffset(s.occ[0].s, tz)
  return [
    'BEGIN:VCALENDAR', 'PRODID:-//Protopia//Portal calendar//EN', 'VERSION:2.0', 'CALSCALE:GREGORIAN', `METHOD:${i.method}`,
    ...(s.allDay ? [] : ['BEGIN:VTIMEZONE', `TZID:${tz}`, 'BEGIN:STANDARD', 'DTSTART:19700101T000000', `TZOFFSETFROM:${offset}`, `TZOFFSETTO:${offset}`, 'END:STANDARD', 'END:VTIMEZONE']),
    ...body, 'END:VCALENDAR',
  ].map(fold).join('\r\n') + '\r\n'
}

function mostCommon<T>(list: T[]): T {
  const n = new Map<T, number>()
  for (const x of list) n.set(x, (n.get(x) ?? 0) + 1)
  return [...n].sort((a, b) => b[1] - a[1])[0][0]
}
