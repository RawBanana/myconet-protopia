import { test } from 'node:test'
import assert from 'node:assert/strict'
import { dayWords, inWeek, onlyThisWeek, problem, programs, stretches, timeWords, type Session } from './lib.ts'

const s = (o: Partial<Session>): Session => ({ id: o.name ?? 'x', name: 'X', about: null, kind: 'work', days: [1], starts_at: '09:00:00', ends_at: null, every_weeks: 1, place: null, program: null, status: 'regular', is_public: true, starts_on: null, ends_on: null, calendar_names: [], ...o })

test('days in words and in stretches', () => {
  assert.equal(dayWords([1, 2, 3, 4, 5]), 'Mon–Fri')
  assert.equal(dayWords([4, 1]), 'Mon and Thu')
  assert.equal(dayWords([6, 7]), 'Sat and Sun')
  assert.equal(dayWords([1, 3, 5]), 'Mon, Wed and Fri')
  assert.equal(dayWords([1, 2, 3, 4, 5, 6, 7]), 'Every day')
  assert.deepEqual(stretches([5, 1, 2, 3]), [[1, 3], [5, 5]])
})

test('times', () => {
  assert.equal(timeWords(s({ ends_at: '13:00:00' })), '09:00–13:00')
  assert.equal(timeWords(s({})), 'from 09:00')
})

test('a week holds what runs in it, both end days included', () => {
  const build = s({ name: 'Build', ends_on: '2027-02-15' }), later = s({ name: 'Later', starts_on: '2027-02-25' }), always = s({ name: 'Always', starts_at: '06:00' })
  const all = [build, later, always]
  assert.deepEqual(inWeek(all, '2027-02-15', '2027-02-21').map(x => x.name), ['Always', 'Build'])
  assert.deepEqual(inWeek(all, '2027-02-22', '2027-02-28').map(x => x.name), ['Always', 'Later'])
})

test('one-off events are what no regular session is called', () => {
  const list = [s({ name: 'Co-work', calendar_names: ['Co-work session'] }), s({ name: 'Morning sync' })]
  assert.deepEqual(onlyThisWeek([{ title: 'Co-work session' }, { title: 'MORNING SYNC' }, { title: 'River hike' }], list), [{ title: 'River hike' }])
})

test('a program spans its sessions, and is gone once over', () => {
  const all = [s({ program: 'Incubator', starts_on: '2027-02-25', ends_on: '2027-03-31' }), s({ program: 'Incubator', starts_on: '2027-03-04', ends_on: '2027-03-18' })]
  assert.deepEqual(programs(all, '2026-12-28'), [{ name: 'Incubator', from: '2027-02-25', to: '2027-03-31' }])
  assert.deepEqual(programs(all, '2027-04-01'), [])
})

test('a draft says what is missing', () => {
  assert.equal(problem(s({})), '')
  assert.match(problem(s({ days: [] })), /day/)
  assert.match(problem(s({ ends_at: '08:00' })), /after/)
})
