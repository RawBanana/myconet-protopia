import assert from 'node:assert/strict'
import { test } from 'node:test'
import { retreatsFrom, whoIsThere, wholeHit, wholePlace, type Staying, type YearRow } from './retreats.ts'

const CR = 'America/Costa_Rica'
const item = (x: Partial<YearRow>): YearRow => ({ id: 'i', title: 'Moon Circle', layer: 'outside', status: 'held', starts_on: '2027-05-10', ends_on: '2027-05-14', people: null, lead_name: null, price: null, notes: null, event_id: null, whole_place: false, ...x })
const event = { id: 'e', title: 'Moon circle', starts_at: '2027-05-10T18:00:00Z', ends_at: '2027-05-14T18:00:00Z' }
const get = (i: YearRow[], e: typeof event[] = []) => retreatsFrom(i, e, CR, '2027-01-01')

test('outside organisers with held or confirmed dates are retreats; the whole place only when it is said', () => {
  assert.deepEqual(get([item({})]).map(r => [r.from, r.to, r.last, r.whole, r.status]), [['2027-05-10', '2027-05-15', '2027-05-14', false, 'held']])
  assert.equal(get([item({ whole_place: true })])[0].whole, true)
  assert.equal(get([item({ status: 'idea' }), item({ status: 'dropped', whole_place: true })]).length, 0)
})
test('who has the place: only them, alongside co-living, or not decided; only the first closes', () => {
  const kinds = [true, false, null, undefined].map(whole_place => get([item({ whole_place })])[0])
  assert.deepEqual(kinds.map(r => r.kind), ['whole', 'beside', 'open', 'open'])
  assert.deepEqual(kinds.map(r => r.whole), [true, false, false, false])
  assert.deepEqual(kinds.map(r => wholePlace(r.kind)), [true, false, null, null])
  // A calendar event that closes the days wins
  assert.equal(get([item({ whole_place: null, event_id: 'e' })], [event])[0].kind, 'whole')
})
test('our own programs only when they take the whole place', () => {
  assert.equal(get([item({ layer: 'flagship' })]).length, 0)
  assert.equal(get([item({ layer: 'flagship', whole_place: true })]).length, 1)
})
test('a calendar event that closes its days is one, and never twice', () => {
  assert.deepEqual(get([], [event]).map(r => [r.itemId, r.eventId, r.whole]), [[null, 'e', true]])
  for (const i of [item({ event_id: 'e', title: 'Another name' }), item({})]) {
    const all = get([i], [event])
    assert.equal(all.length, 1)
    assert.deepEqual([all[0].itemId, all[0].eventId, all[0].whole], ['i', 'e', true])
  }
})
test('before its column exists the page still works', () => {
  const { whole_place: _, ...old } = item({})
  void _
  assert.equal(get([old])[0].whole, false)
})
test('one that is over is left out, and its last night still counts', () => {
  assert.equal(retreatsFrom([item({})], [], CR, '2027-05-15').length, 0)
  assert.equal(retreatsFrom([item({})], [], CR, '2027-05-14').length, 1)
})
test('who is there: its guests, others, the team and requests; leaving on its first day is not there', () => {
  const s = (stayId: string, x: Partial<Staying>): Staying => ({ stayId, name: stayId, people: 1, from: '2027-05-10', to: '2027-05-14', room: null, roomed: false, type: null, request: false, ...x })
  const w = whoIsThere(get([item({})])[0], [s('g', { type: 'event' }), s('o', {}), s('t', { type: 'team' }), s('r', { request: true }), s('gone', { to: '2027-05-10', from: '2027-05-01' }), s('next', { from: '2027-05-15', to: '2027-05-20' })])
  assert.deepEqual([w.guests, w.others, w.team, w.asking].map(l => l.map(x => x.stayId)), [['g'], ['o'], ['t'], ['r']])
})
test('new dates warn only when they add a night of it', () => {
  const [r] = get([item({ whole_place: true })])
  assert.equal(wholeHit([r], '2027-05-01', '2027-05-10'), null)
  assert.equal(wholeHit([r], '2027-05-01', '2027-05-11'), r)
  assert.equal(wholeHit([r], '2027-05-01', '2027-05-11', { from: '2027-05-01', to: '2027-05-12' }), null)
  assert.equal(wholeHit([r], '2027-05-01', '2027-05-13', { from: '2027-05-01', to: '2027-05-12' }), r)
  assert.equal(wholeHit([{ ...r, whole: false }], '2027-05-01', '2027-05-11'), null)
})
