import { test } from 'node:test'
import assert from 'node:assert/strict'
import { comingWord, dayQuestionLine, heldLine, loadTies, nameList, NO_TIES, stillComingLine, tieNeeds, type Leaving } from './ties.ts'

const l = (o: Partial<Leaving>): Leaving => ({ id: 'a', name: 'Ada', me: false, leaves_on: '2027-01-02', gone: false, n: 1, ...o })

test('names read as a sentence, however many', () => {
  assert.deepEqual([['Ada'], ['Ada', 'Bo'], ['Ada', 'Bo', 'Cy'], ['Ada', 'Bo', 'Cy', 'Dee']].map(nameList), ['Ada', 'Ada and Bo', 'Ada, Bo and Cy', 'Ada, Bo and 2 more'])
})
test('people who left come before people who leave soon; my own is not in the team’s line', () => {
  assert.equal(heldLine([l({ me: true })]), null)
  assert.deepEqual(heldLine([l({}), l({ id: 'b', name: 'Bo', gone: true, n: 4 })]), { title: '4 things left with nobody here', line: 'Still in the name of Bo, who has left' })
  assert.deepEqual(heldLine([l({}), l({ id: 'b', name: 'Bo', n: 2 })]), { title: '3 things to pass on', line: 'Ada and Bo leave soon' })
})
test('the bell: mine, the team’s, the brain’s and what stopped; nothing when all is well', () => {
  assert.deepEqual(tieNeeds(NO_TIES), [])
  const needs = tieNeeds({ comings: [], leaving: [l({ me: true, n: 3 }), l({ id: 'b', gone: true })], asks: 1, broken: [{ key: 'x', means: 'WhatsApp is stuck', since: '' }] })
  assert.deepEqual(needs.map(n => n.key), ['handover-me', 'handover', 'brain-asks', 'stopped-x'])
  assert.equal(needs[0].title, 'Pass on 3 things')
})
test('a database without it yet gives nothing, not an error', async () => {
  assert.deepEqual(await loadTies({ rpc: async () => ({ data: null, error: { message: 'no function' } }) }), NO_TIES)
})
test('one person arrives, two arrive', () => {
  const c = (way: 'in' | 'out', names: string, day = '2027-01-05') => comingWord({ way, names, day }, '2027-01-05')
  assert.deepEqual([c('in', 'Ada'), c('in', 'Ada and Bo'), c('out', 'Ada'), c('out', 'Ada and Bo'), c('in', 'Ada and Bo', '2027-01-04')], ['Arrives', 'Arrive', 'Leaves', 'Leave', 'Arrived'])
})
test('still coming: when, where and the stay, in one line', () => {
  const c = { stay: 's', ref: 'PROTO-1', day: '2027-01-04', names: 'Ada', place: 'R1' }
  assert.equal(stillComingLine(c, '2027-01-03'), 'Arrives tomorrow · R1 · PROTO-1')
  assert.equal(stillComingLine({ ...c, place: null }, '2027-01-01'), 'Arrives in 3 days · PROTO-1')
})
test('arrived or left: the day, where and the stay; Coming and going says Arrived once they’re here', () => {
  const q = { kind: 'in' as const, day: '2027-01-05', place: 'R1', ref: 'PROTO-1' }
  assert.equal(dayQuestionLine(q, '2027-01-05'), 'Arrival day is today · R1 · PROTO-1')
  assert.equal(dayQuestionLine({ ...q, place: null }, '2027-01-07'), 'Arrival day was 2 days ago · PROTO-1')
  assert.equal(dayQuestionLine({ ...q, kind: 'out' }, '2027-01-06'), 'Last day was yesterday · R1 · PROTO-1')
  assert.equal(comingWord({ way: 'in', names: 'Ada', day: '2027-01-05', here: true }, '2027-01-05'), 'Arrived')
})
