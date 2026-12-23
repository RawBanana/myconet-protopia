import assert from 'node:assert/strict'
import { test } from 'node:test'
import { campClosed, campProblem, firstCampDay } from './camping.ts'
import { listingText } from './camping-texts.ts'

const rules = { first: '2026-12-30', noticeDays: 7, room: [{ night: '2027-01-02', room: 3 }, { night: '2027-01-03', room: 0 }] }

test('camping needs its notice', () => {
  assert.equal(firstCampDay('2026-12-23', 7), '2026-12-30')
  assert.match(campProblem(rules, 1, 2, '2026-12-29', '2026-12-31'), /7 days of notice.*30 December/)
  assert.equal(campProblem(rules, 1, 2, '2026-12-30', '2026-12-31'), '')
})
test('a spot and the campground each hold so many people', () => {
  assert.match(campProblem(rules, 5, 4, '2027-01-10', '2027-01-12'), /up to 4 people/)
  assert.match(campProblem(rules, 4, 10, '2027-01-01', '2027-01-03'), /only room for 3 more campers/)
  assert.equal(campProblem(rules, 3, 10, '2027-01-01', '2027-01-03'), '')
  assert.match(campProblem(rules, 1, 10, '2027-01-02', '2027-01-04'), /full/)
})
test('the calendar shows the notice and full nights as taken', () => {
  assert.deepEqual(campClosed(rules, '2026-12-23').map(t => [t.starts_at.slice(0, 10), t.ends_at.slice(0, 10)]), [['2026-12-23', '2026-12-30'], ['2027-01-03', '2027-01-04']])
})
test('every listing text says the price, and the link only where a website allows one', () => {
  const facts = { price: 'USD 30', vat: 13, largest: 10, noticeDays: 7 }
  for (const w of ['full', 'short', 'facts', 'community', 'message'] as const) for (const l of ['en', 'es'] as const) {
    assert.match(listingText(w, l, { ...facts, link: 'https://x.test/book?via=a' }), /USD 30[\s\S]*via=a/)
    assert.doesNotMatch(listingText(w, l, { ...facts, link: null }), /http/)
  }
})
