import assert from 'node:assert/strict'
import { test } from 'node:test'
import { isShort, minStayAsk, minStayNote, minStayProblem, minWords, shortRequest } from './min-stay.ts'

const ask = { nights: 14, refuse: false }, refuse = { nights: 14, refuse: true }, off = { nights: 0, refuse: false }
const d = (checkIn: string | null, checkOut: string | null) => ({ checkIn, checkOut })

test('13 nights is short, 14 is not; camping, no dates and no rule never are', () => {
  assert.equal(isShort(ask, d('2027-02-01', '2027-02-14'), false), true)
  assert.equal(isShort(ask, d('2027-02-01', '2027-02-15'), false), false)
  assert.equal(isShort(ask, d('2027-02-01', '2027-02-02'), true), false)
  assert.equal(isShort(ask, d('2027-02-01', null), false), false)
  assert.equal(isShort(off, d('2027-02-01', '2027-02-02'), false), false)
})

test('a shorter stay can be asked for, unless the rule refuses', () => {
  const short = d('2027-02-01', '2027-02-05')
  assert.equal(minStayProblem(ask, short, false), '')
  assert.match(minStayProblem(refuse, short, false), /two weeks or more, except camping/)
  assert.equal(minStayProblem(refuse, short, true), '')
  assert.equal(minStayProblem(refuse, short, false, short), '')
  assert.match(minStayNote(ask), /the team decides/)
  assert.doesNotMatch(minStayNote(refuse), /decides/)
  assert.equal(minStayNote(off), '')
  assert.match(minStayAsk(ask), /two weeks or more.*the team decides/)
})

test('the team sees it on a request, not on a stay it added or answered', () => {
  const s = { stage: 'new', entered_via: 'link', check_in: '2027-02-01', check_out: '2027-02-05' }
  assert.equal(shortRequest(ask, s, false), true)
  assert.equal(shortRequest(ask, s, true), false)
  assert.equal(shortRequest(ask, { ...s, entered_via: 'hand' }, false), false)
  assert.equal(shortRequest(ask, { ...s, stage: 'confirmed' }, false), false)
})

test('the length in words', () => {
  assert.deepEqual([7, 14, 35, 10, 1].map(minWords), ['a week', 'two weeks', '5 weeks', '10 nights', '1 night'])
})
