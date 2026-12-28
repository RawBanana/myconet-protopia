// Run: cd web && npm test
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { fits, mayOpen, PLACES } from './places.ts'

test('a page is found by its name, a word in it, or another word for it', () => {
  assert.equal(fits('Schedule', 'rota cooking', 'sch'), 3)
  assert.equal(fits('Order of events', 'priorities', 'events'), 2)
  assert.equal(fits('Schedule', 'rota cooking', 'rota'), 1)
  assert.equal(fits('Schedule', 'rota cooking', 'laundry'), 0)
  assert.equal(fits('Schedule', 'rota', ''), 0)
})

test('every word typed has to fit', () => {
  assert.equal(fits('Arriving and leaving', 'check in', 'arriving check'), 1)
  assert.equal(fits('Arriving and leaving', 'check in', 'arriving money'), 0)
})

test('nobody is offered a page that turns them away', () => {
  const member = { team: false, admin: false }, lead = { team: true, admin: false }, admin = { team: true, admin: true }
  assert.equal(mayOpen('all', member), true)
  assert.equal(mayOpen('team', member), false)
  assert.equal(mayOpen('team', lead), true)
  assert.equal(mayOpen('admin', lead), false)
  assert.equal(mayOpen('admin', admin), true)
})

test('each place is listed once', () => {
  assert.equal(new Set(PLACES.map(p => p.href)).size, PLACES.length)
})
