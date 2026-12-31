import { test } from 'node:test'
import assert from 'node:assert/strict'
import { alike, findLeads, joining, leadHref, leadName, leadState, messageLine, waits, type Lead } from './leads.ts'
import { byDay, join, tell, type TimelineItem } from './timeline-words.ts'

const lead = (o: Partial<Lead> = {}): Lead => ({
  id: 'l1', name: 'Nilda Vela', source: 'whatsapp', first_seen_at: '2026-12-01T10:00:00Z', last_seen_at: '2026-12-01T10:00:00Z', closed_as: null, closed_at: null, phones: ['50600000001'], emails: ['nilda@example.org'],
  instagram: null, profile_id: null, role: null, avatar_url: null, presence: null, person_id: null, stay: null, labels: [], whatsapp: null, email: null, answered: false, ...o,
})
const msg = (at: string, inbound: boolean, type = 'text') => ({ at, in: inbound, type, text: 'Hola' })
const stay = (stage: NonNullable<Lead['stay']>['stage'], closed_at: string | null = null) => ({ id: 's1', ref: 'TEST-1', stage, closed_as: null, closed_at, check_in: null, check_out: null })

test('is new until someone answers', () => {
  assert.equal(leadState(lead({ whatsapp: msg('2026-12-01T10:00:00Z', true) })), 'new')
  assert.equal(leadState(lead({ answered: true })), 'talking')
})
test('follows the stay', () => {
  assert.equal(leadState(lead({ stay: stay('lead') })), 'new')
  assert.equal(leadState(lead({ stay: stay('new') })), 'asked')
  assert.equal(leadState(lead({ stay: stay('waiting_list') })), 'asked')
  assert.equal(leadState(lead({ stay: stay('confirmed'), closed_as: 'not_interested' })), 'booked')
  assert.equal(leadState(lead({ stay: stay('left') })), 'booked')
})
test('is closed after a no, until they write again', () => {
  const no = { stay: stay('not_coming', '2026-12-05T10:00:00Z'), answered: true }
  assert.equal(leadState(lead(no)), 'closed')
  assert.equal(leadState(lead({ ...no, whatsapp: msg('2026-12-04T10:00:00Z', true) })), 'closed')
  assert.equal(leadState(lead({ ...no, whatsapp: msg('2026-12-06T10:00:00+00:00', true) })), 'talking')
  assert.equal(leadState(lead({ closed_as: 'not_lead' })), 'closed')
})
test('leaves out who lives here, the team and test accounts', () => {
  assert.equal(leadState(lead({ role: 'admin' })), null)
  assert.equal(leadState(lead({ presence: 'on_site' })), null)
  assert.equal(leadState(lead({ presence: 'test' })), null)
  assert.equal(leadState(lead({ role: 'explorer' })), 'new')
})

test('waits when they wrote last, on whichever channel', () => {
  assert.equal(waits(lead({ whatsapp: msg('2026-12-01T10:00:00Z', false), email: msg('2026-12-02T10:00:00Z', true, 'email') })), true)
  assert.equal(waits(lead({ whatsapp: msg('2026-12-03T10:00:00Z', false), email: msg('2026-12-02T10:00:00Z', true, 'email') })), false)
  assert.equal(waits(lead({ email: msg('2026-12-02T10:00:00Z', true, 'newsletter') })), false)
})
test('opens the one page of that person', () => {
  assert.equal(leadHref(lead()), '/people/l-l1')
  assert.equal(leadHref(lead({ person_id: 'p1' })), '/people/s-p1')
  assert.equal(leadHref(lead({ person_id: 'p1', profile_id: 'u1' })), '/people/u1')
})
test('has something to call them by', () => {
  assert.equal(leadName(lead({ name: null })), '+50600000001')
  assert.equal(leadName(lead({ name: null, phones: [] })), 'nilda@example.org')
  assert.equal(leadName(lead({ name: null, phones: [], emails: [] })), 'No name yet')
})
test('is found by name, email, or part of a number written with spaces', () => {
  const list = [lead(), lead({ id: 'l2', name: 'Otto', phones: ['4900000002'], emails: [] })]
  assert.deepEqual(findLeads(list, 'vela nil').map(l => l.id), ['l1'])
  assert.deepEqual(findLeads(list, '+49 0000').map(l => l.id), ['l2'])
})
test('offers who could be the same person, and never two accounts', () => {
  const me = lead({ name: 'Nilda Véla', profile_id: 'u1' })
  const list = [me, lead({ id: 'full', name: 'nilda vela' }), lead({ id: 'first', name: 'Nilda' }), lead({ id: 'other', name: 'Nilda Stone' }), lead({ id: 'account', profile_id: 'u2' }), lead({ id: 'nameless', name: null })]
  assert.deepEqual(alike(list, me).map(l => l.id), ['full', 'first'])
  assert.deepEqual(alike(list, lead({ id: 'x', name: null })), [])
})
test('joins by a number, else an email, and keeps the open page when it can', () => {
  const me = lead(), other = lead({ id: 'l2', phones: [], emails: ['m@example.org'] }), bare = lead({ id: 'l3', phones: [], emails: [] })
  assert.deepEqual(joining(me, other), { into: me, what: 'email', text: 'm@example.org' })
  assert.deepEqual(joining(me, bare), { into: bare, what: 'phone', text: '+50600000001' })
  assert.equal(joining(bare, bare), null)
})
test('says what a message without words was', () => {
  assert.equal(messageLine('audio', null), 'Voice note')
  assert.equal(messageLine('text', ' two \n lines '), 'two lines')
})

const item = (o: Partial<TimelineItem>): TimelineItem => ({ id: 'a', at: '2026-12-01T10:00:00Z', kind: 'message', what: 'whatsapp_in', body: null, extra: null, href: null, by: null, ...o })

/** Has at least these values */
const has = (got: object, want: object) => assert.deepEqual({ ...got, ...want }, got)
test('names each entry', () => {
  has(tell(item({ body: 'Hi', extra: 'text' })), { title: 'Wrote on WhatsApp', side: 'them', text: 'Hi', ours: false })
  has(tell(item({ what: 'whatsapp_out', by: 'ai', body: 'Hello', extra: 'text' })), { title: 'The assistant wrote on WhatsApp', side: 'us' })
  has(tell(item({ what: 'email_in', extra: 'Dates', body: 'New part\n\nOn Mon, 1 Dec, we wrote:\n> old' })), { subject: 'Dates', text: 'New part' })
  has(tell(item({ kind: 'stay', what: 'confirmed' })), { title: 'Approved', side: null })
})
test('puts pages together once each, either way round', () => {
  const a = item({ id: 'a' }), b = item({ id: 'b', at: '2026-12-02T10:00:00+00:00' }), c = item({ id: 'c', at: '2026-12-02T09:00:00Z' })
  assert.deepEqual(join([[b, c], [c, a]]).map(i => i.id), ['b', 'c', 'a'])
  assert.deepEqual(join([[b, c], [a]], true).map(i => i.id), ['a', 'c', 'b'])
  assert.deepEqual(byDay(join([[b, c, a]]), x => x.slice(0, 10)).map(d => [d.day, d.items.length]), [['2026-12-02', 2], ['2026-12-01', 1]])
})
