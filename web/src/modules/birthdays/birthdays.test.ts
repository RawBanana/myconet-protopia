import { test } from 'node:test'
import assert from 'node:assert/strict'
import { birthdayText, birthdayWhen, readBirthday } from './birthdays.ts'

test('a day and a month in words, and back', () => {
  assert.equal(birthdayText(12, 3), '12 March')
  assert.deepEqual(readBirthday('12 March'), { day: 12, month: 3 })
  assert.equal(birthdayText(0, 3), '')
  assert.equal(birthdayText(31, 2), '29 February')
  for (const t of ['', '31 April', '0 May', '12 Marchy', 'soon']) assert.deepEqual(readBirthday(t), { day: 0, month: 0 })
})

test('how far away it is, also over New Year', () => {
  assert.equal(birthdayWhen('2027-01-01', '2027-01-01'), 'Birthday today')
  assert.equal(birthdayWhen('2027-01-01', '2026-12-31'), 'Birthday tomorrow')
  assert.equal(birthdayWhen('2027-01-03', '2026-12-31'), 'Birthday in 3 days')
})
