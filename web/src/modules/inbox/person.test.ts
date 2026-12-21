// Run: cd web && npm test (node --test; Node reads TypeScript itself)
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { pickStay, stayStatus, personLine, shortDay, shortPlace } from './person.ts'

const T = '2026-12-21'
const s = (o: Partial<Parameters<typeof stayStatus>[0]>) => ({ stage: 'confirmed', check_in: null, check_out: null, created_at: '2026-12-01T00:00:00Z', ...o })

test('the stay that matters: here now, then the next one, then the newest', () => {
  const old = s({ stage: 'left', check_in: '2026-11-01', check_out: '2026-11-20', created_at: '2026-10-01T00:00:00Z' })
  const here = s({ stage: 'on_site', check_in: '2026-12-10', check_out: '2027-01-12' })
  const next = s({ stage: 'deposit_paid', check_in: '2027-02-01', check_out: '2027-02-10' })
  assert.equal(pickStay([old, next, here], T), here)
  assert.equal(pickStay([old, next], T), next)
  assert.equal(pickStay([old], T), old)
  assert.equal(pickStay([], T), null)
})

test('where they are, in a few words', () => {
  assert.equal(shortDay('2027-01-05'), '5 Jan')
  assert.equal(stayStatus(s({ stage: 'on_site', check_out: '2027-01-12' }), T), 'Here until 12 Jan')
  assert.equal(stayStatus(s({ stage: 'fully_paid', check_in: '2026-12-20', check_out: '2027-01-02' }), T), 'Here until 2 Jan')
  assert.equal(stayStatus(s({ stage: 'deposit_paid', check_in: '2027-01-05', check_out: '2027-01-12' }), T), 'Arrives 5 Jan')
  assert.equal(stayStatus(s({ stage: 'left', check_out: '2026-12-03' }), T), 'Left 3 Dec')
  assert.equal(stayStatus(s({ stage: 'new', check_in: '2027-01-05', check_out: '2027-01-30' }), T), 'Applied · 5 Jan–30 Jan')
  assert.equal(stayStatus(s({ stage: 'not_coming' }), T), 'Not coming')
})

test('one line for the list', () => {
  assert.equal(personLine(s({ stage: 'on_site', check_out: '2027-01-12', guest_type: 'Volunteer', place_short: 'GH1' }), T), 'Volunteer · GH1 · Here until 12 Jan')
  assert.equal(personLine(null, T), '')
})

test('places in a few letters', () => {
  assert.equal(shortPlace('Glass house 1'), 'GH1')
  assert.equal(shortPlace('Private Room 3'), 'PR3')
  assert.equal(shortPlace('Bamboo house'), 'BH')
  assert.equal(shortPlace(''), null)
})
