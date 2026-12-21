// Run: cd web && npm test (node --test; Node reads TypeScript itself)
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { addDays, cleanDuty, daysLabel, isDay, isoDow, mondayOf, splitNames, weekDays } from './store.ts'

test('weeks start on Monday', () => {
  assert.equal(mondayOf('2026-12-21'), '2026-12-21')
  assert.equal(mondayOf('2026-12-27'), '2026-12-21')
  assert.equal(mondayOf('2026-12-28'), '2026-12-28')
  assert.equal(isoDow('2026-12-27'), 7)
  assert.deepEqual(weekDays('2026-12-28').slice(-2), ['2027-01-02', '2027-01-03'])
  assert.equal(addDays('2026-12-31', 1), '2027-01-01')
  assert.ok(isDay('2026-12-21') && !isDay('21/12/2026') && !isDay(null))
})

test('days in words', () => {
  assert.equal(daysLabel([1, 3, 5]), 'Mon Wed Fri')
  assert.equal(daysLabel([5, 4, 3, 2, 1]), 'Weekdays')
  assert.equal(daysLabel([1, 2, 3, 4, 5, 6, 7]), 'Every day')
  assert.equal(daysLabel([]), 'As needed')
})

test('names typed in a cell', () => {
  assert.deepEqual(splitNames('Lewis, Marius & Sebas'), ['Lewis', 'Marius', 'Sebas'])
  assert.deepEqual(splitNames('Xenia and RJ'), ['Xenia', 'RJ'])
  assert.deepEqual(splitNames(' , '), [])
  assert.deepEqual(splitNames('Alexandra'), ['Alexandra'])
})

test('a duty from the form', () => {
  assert.equal(typeof cleanDuty({ name: '' }), 'string')
  const d = cleanDuty({ name: ' Dinner ', section: 'meal', days: [3, 1, 1, 9], per_day: '3', auto_fill: true, skills: ['Cooking'] })
  assert.ok(typeof d !== 'string')
  assert.deepEqual([d.name, d.section, d.days, d.per_day, d.auto_fill, d.active, d.skills], ['Dinner', 'meal', [1, 3], 3, true, true, ['cooking']])
})
