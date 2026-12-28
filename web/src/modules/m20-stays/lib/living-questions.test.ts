import assert from 'node:assert/strict'
import { test } from 'node:test'
import { livingMissing, withoutLiving } from './living-questions.ts'

test('both questions need a few letters, in order', () => {
  assert.equal(livingMissing({})?.key, 'typical_week')
  assert.equal(livingMissing({ typical_week: 'Work, then swim', living_together: '  a ' })?.key, 'living_together')
  assert.equal(livingMissing({ typical_week: 'Work, then swim', living_together: 'A clean kitchen' }), null)
})

test("someone else on the stay doesn't get the two answers, and the original keeps them", () => {
  const all = { about: 'Designer', typical_week: 'Work', living_together: 'Quiet mornings' }
  assert.deepEqual(withoutLiving(all), { about: 'Designer' })
  assert.equal(all.living_together, 'Quiet mornings')
})
