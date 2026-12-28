import assert from 'node:assert/strict'
import { test } from 'node:test'
import { missed, phaseOf, progress, upNext, whenWords, whoWords, type GuestStep, type GuestTurn } from './lib.ts'

const step = (id: string, due: string, state: GuestStep['state']): GuestStep => ({ id, key: null, title: id, note: null, how: 'person', anchor: 'arrival', days: 0, own: false, due, state, why: null, owner: null, owner_name: null, mine: false, by: null, at: null })

test('when, in words', () => {
  assert.equal(whenWords('arrival', 0), 'The day they arrive')
  assert.equal(whenWords('arrival', -1), 'The day before they arrive')
  assert.equal(whenWords('arrival', -14), '2 weeks before they arrive')
  assert.equal(whenWords('departure', 3), '3 days after they leave')
  assert.equal(whenWords('arrival', 7), '1 week after they arrive')
})
test('the part of the stay', () => {
  assert.deepEqual([phaseOf({ anchor: 'arrival', days: -1 }), phaseOf({ anchor: 'arrival', days: 0 }), phaseOf({ anchor: 'arrival', days: 2 }), phaseOf({ anchor: 'departure', days: -1 })], ['before', 'arrival', 'during', 'leaving'])
})
test('who', () => {
  assert.equal(whoWords({ how: 'person', key: null, owner_name: null }), 'Whoever welcomes them')
  assert.equal(whoWords({ how: 'person', key: null, owner_name: 'Ada' }), 'Ada')
  assert.equal(whoWords({ how: 'portal', key: 'arrived', owner_name: null }), 'The team')
})
test('late first, then what comes within a week', () => {
  const steps = [step('a', '2027-01-01', 'done'), step('b', '2027-01-02', 'open'), step('c', '2027-01-01', 'late'), step('d', '2027-01-20', 'open'), step('e', '2027-01-02', 'skipped')]
  assert.deepEqual(upNext(steps, '2027-01-02').map(s => s.id), ['c', 'b'])
  assert.deepEqual(progress(steps), { done: 1, of: 4, late: 1 })
})
test('what the portal missed, one line a guest', () => {
  const turn = (stay: string, title: string, how: GuestTurn['how'], why: string | null): GuestTurn => ({ stay, step: title, title, note: null, how, due: '2027-01-01', state: 'late', why, mine: false, names: stay, href: null })
  const rows = missed([turn('a', 'One', 'portal', 'No phone'), turn('a', 'Two', 'message', 'No phone'), turn('a', 'Three', 'person', null), turn('b', 'One', 'portal', null)])
  assert.deepEqual(rows.map(r => [r.stay, r.what, r.why]), [['a', 'One; Two', 'No phone'], ['b', 'One', null]])
})
