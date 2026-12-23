import { test } from 'node:test'
import assert from 'node:assert/strict'
import ICAL from 'ical.js'
import { buildIcs, inviteKey, planInvites, type InviteAction, type InviteEvent, type InvitePerson, type InviteRow, type InviteState } from './invite-plan.ts'

const TZ = 'America/Costa_Rica'
const NOW = '2026-12-23T21:00:00.000Z'
const ev = (o: Partial<InviteEvent> & { id: string; starts_at: string }): InviteEvent => ({
  title: 'Movie Night', description: null, location: 'Common house', online_url: null, ends_at: null, all_day: false, kind: 'community',
  is_public: true, feed_id: null, external_uid: null, ...o,
})
const ana: InvitePerson = { profile_id: 'a', person_id: null, name: 'Ana', email: 'ana@example.com', until: null, joined: true }
const leo: InvitePerson = { profile_id: 'b', person_id: null, name: 'Leo', email: 'leo@example.com', until: '2026-12-28', joined: false }
const st = (o: Partial<InviteState>): InviteState => ({
  now: NOW, today: '2026-12-23', settings: { enabled: true, kinds: ['core', 'community'], days_ahead: 14, last_run_at: null, last_error: null },
  people: [ana], optouts: [], choices: {}, sent_24h: 0, invites: [], events: [], ...o,
})
/** What the database would hold after these were sent */
const held = (acts: InviteAction[], before: InviteRow[] = []): InviteRow[] => [
  ...before.filter(b => !acts.some(a => a.key === b.invite_key && a.email === b.email)),
  ...acts.map(a => ({ id: a.key + a.email, invite_key: a.key, email: a.email, uid: 'u', sequence: (a.prev?.sequence ?? -1) + 1, state: a.method === 'CANCEL' ? 'cancelled' as const : 'sent' as const, snapshot: a.snapshot, tries: 0, next_try_at: null })),
]
const brief = (acts: InviteAction[]) => acts.map(a => `${a.what} ${a.snapshot.title} ${a.email.split('@')[0]}`)
/** Mon–Fri 08:45 in Costa Rica (14:45 UTC) from 21 Dec, `weeks` long, as the feed sync stores it */
const sync = (weeks: number, change: (day: string, e: InviteEvent) => InviteEvent | null = (_, e) => e) => {
  const out: InviteEvent[] = []
  for (let i = 0; i < weeks * 7; i++) {
    const d = new Date(Date.parse('2026-12-21T14:45:00Z') + i * 86400000)
    if (d.getUTCDay() === 0 || d.getUTCDay() === 6) continue
    const at = d.toISOString()
    const e = change(at.slice(0, 10), ev({ id: `s${i}`, title: 'Morning Sync', kind: 'core', starts_at: at, ends_at: new Date(+d + 1800000).toISOString(), feed_id: 'f', external_uid: `abc@google.com#${at}` }))
    if (e) out.push(e)
  }
  return out
}
const movie = ev({ id: 'm', starts_at: '2026-12-25T01:00:00+00:00', ends_at: '2026-12-25T03:00:00+00:00' })

test('sends once, then nothing until something changes', () => {
  const first = planInvites(st({ events: [movie] }), TZ)
  assert.deepEqual(brief(first), ['new Movie Night ana'])
  const invites = held(first)
  assert.deepEqual(planInvites(st({ events: [movie], invites }), TZ), [])
  assert.deepEqual(planInvites(st({ events: [{ ...movie, description: 'Bring a blanket' }], invites }), TZ), [])
  assert.deepEqual(brief(planInvites(st({ events: [{ ...movie, starts_at: '2026-12-25T02:00:00Z' }], invites }), TZ)), ['changed Movie Night ana'])
  assert.deepEqual(brief(planInvites(st({ events: [], invites }), TZ)), ['cancelled Movie Night ana'])
})
test('someone arriving gets what’s ahead of their stay only; leaving early cancels the rest', () => {
  const late = ev({ id: 'l', title: 'Concert', starts_at: '2026-12-30T01:00:00Z' })
  const secret = ev({ id: 'x', title: 'Members', starts_at: '2026-12-26T01:00:00Z', is_public: false })
  const events = [movie, late, secret]
  const first = planInvites(st({ events, people: [ana, leo] }), TZ)
  assert.deepEqual(brief(first), ['new Movie Night ana', 'new Movie Night leo', 'new Members ana', 'new Concert ana'])
  const invites = held(first)
  assert.deepEqual(brief(planInvites(st({ events, people: [ana, { ...leo, until: '2026-12-24' }], invites }), TZ)), ['cancelled Movie Night leo'])
  assert.deepEqual(brief(planInvites(st({ events, people: [ana], invites }), TZ)), ['cancelled Movie Night leo'])
  // Left on the day as planned: everything they had is over, so no email
  assert.deepEqual(planInvites(st({ now: '2026-12-28T18:00:00.000Z', today: '2026-12-28', events: [late], people: [ana], invites: invites.filter(i => i.email.startsWith('leo')) }), TZ).filter(a => a.email.startsWith('leo')), [])
})
test('the last evening before leaving counts by the community’s day, not UTC’s', () => {
  const lastNight = ev({ id: 'n', starts_at: '2026-12-28T01:00:00Z' }) // 27 Dec, 19:00 in Costa Rica
  assert.equal(planInvites(st({ events: [lastNight], people: [leo] }), TZ).length, 1)
})
test('settings: kinds, days ahead, one event’s own choice, stopped, no email', () => {
  const lunch = ev({ id: 'u', title: 'Lunch', kind: 'daily', starts_at: '2026-12-24T19:00:00Z' })
  const far = ev({ id: 'f', starts_at: '2027-01-20T19:00:00Z' })
  assert.deepEqual(planInvites(st({ events: [lunch, far] }), TZ), [])
  assert.deepEqual(brief(planInvites(st({ events: [lunch, movie], choices: { 'event:u': true, 'event:m': false } }), TZ)), ['new Lunch ana'])
  assert.deepEqual(planInvites(st({ events: [movie], optouts: ['ana@example.com'] }), TZ), [])
  assert.deepEqual(planInvites(st({ events: [movie], people: [{ ...ana, email: null }] }), TZ), [])
  const invites = held(planInvites(st({ events: [movie] }), TZ))
  assert.deepEqual(brief(planInvites(st({ events: [movie], invites, choices: { 'event:m': false } }), TZ)), ['cancelled Movie Night ana'])
  // Taking a kind off stops new invites, not the ones people have
  assert.deepEqual(planInvites(st({ events: [movie], invites, settings: { ...st({}).settings, kinds: [] } }), TZ), [])
})
test('a series is one invite, quiet from day to day, and longer before it runs out', () => {
  const events = sync(13)
  const first = planInvites(st({ events }), TZ)
  assert.deepEqual(brief(first), ['new Morning Sync ana'])
  const invites = held(first)
  const later = (now: string) => planInvites(st({ now, today: now.slice(0, 10), events: events.filter(e => e.starts_at > now), invites }), TZ)
  assert.deepEqual(later('2026-12-29T21:00:00.000Z'), [])
  assert.deepEqual(later('2027-01-20T21:00:00.000Z'), [])
  assert.deepEqual(brief(later('2027-02-08T21:00:00.000Z')), ['changed Morning Sync ana'])
})
const attend = { organizer: { name: 'Protopia', email: 'team@example.com' }, attendee: { name: 'Ana', email: 'ana@example.com' }, link: 'https://portal.example/calendar?event=1' }
const read = (a: InviteAction, sequence = 0) => {
  const ics = buildIcs({ method: a.method, uid: 'u@portal', sequence, snapshot: a.snapshot, now: NOW, tz: TZ, ...attend })
  assert.ok(ics.split('\r\n').every(l => new TextEncoder().encode(l).length <= 75))
  const cal = new ICAL.Component(ICAL.parse(ics))
  for (const z of cal.getAllSubcomponents('vtimezone')) ICAL.TimezoneService.register(new ICAL.Timezone(z))
  return { ics, cal, events: cal.getAllSubcomponents('vevent').map(c => new ICAL.Event(c)) }
}
test('the file of one event: one attendee, the community’s clock, escaped words', () => {
  const [a] = planInvites(st({ events: [{ ...movie, title: 'Films; snacks, \u{1F37F}', description: 'Line one\nLine two' }] }), TZ)
  const { ics, events } = read(a)
  assert.equal(events[0].summary, 'Films; snacks, \u{1F37F}')
  assert.match(ics, /DTSTART;TZID=America\/Costa_Rica:20261224T190000/)
  assert.equal(events[0].startDate.toJSDate().toISOString(), '2026-12-25T01:00:00.000Z')
  assert.equal(ics.match(/ATTENDEE/g)?.length, 1)
  assert.match(ics, /METHOD:REQUEST/)
  const c = read({ ...a, method: 'CANCEL' }, 3).ics
  assert.match(c, /STATUS:CANCELLED/)
  assert.match(c, /SEQUENCE:3/)
})
test('the file of a series gives back exactly its dates: one skipped, one moved, one renamed', () => {
  const events = sync(8, (d, e) => d === '2026-12-25' ? null
    : d === '2026-12-28' ? { ...e, starts_at: '2026-12-28T16:00:00.000Z', ends_at: '2026-12-28T16:30:00.000Z' }
    : d === '2026-12-30' ? { ...e, title: 'Morning Sync, outside' } : e)
  const [a] = planInvites(st({ events }), TZ)
  const { events: [master, ...changed] } = read(a)
  for (const c of changed) master.relateException(c)
  const got: string[] = [], it = master.iterator()
  for (let n = it.next(); n; n = it.next()) { const d = master.getOccurrenceDetails(n); got.push(`${d.startDate.toJSDate().toISOString()} ${d.item.summary}`) }
  assert.deepEqual(got, a.snapshot.occ.map(x => `${x.s} ${x.title}`))
  assert.ok(got.length > 30)
})
test('all-day: whole days, the end day included', () => {
  const [a] = planInvites(st({ events: [ev({ id: 'd', all_day: true, starts_at: '2026-12-31T12:00:00Z', ends_at: '2027-01-01T12:00:00Z' })] }), TZ)
  assert.match(read(a).ics, /DTSTART;VALUE=DATE:20261231\r\nDTEND;VALUE=DATE:20270102/)
})
test('a series moved to another hour is another invite', () => {
  const e = sync(1)[0]
  assert.notEqual(inviteKey(e, TZ), inviteKey({ ...e, external_uid: 'abc@google.com#2026-12-21T15:45:00.000Z' }, TZ))
})
