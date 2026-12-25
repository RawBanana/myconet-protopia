import { test } from 'node:test'
import assert from 'node:assert/strict'
import { dueWords, freeForStep, myTurns, nextDay, sortTasks, sortTeam, type DayTask, type Focus, type SlotRow } from './today.ts'

const T = '2027-03-10'
const task = (id: string, o: Partial<DayTask> = {}): DayTask => ({ id, title: id, status: 'backlog', priority: 'none', due: null, dueTime: null, notes: null, big: false, parentId: null, parent: null, circle: null, initiative: null, who: null, ...o })
const ids = (l: DayTask[]) => l.map(t => t.id).join(' ')

test('late and due today, then the step we are on, then started, then the rest by priority and date', () => {
  const list = [
    task('rest-low', { priority: 'low' }), task('rest-high', { priority: 'high', due: '2027-04-01' }), task('started', { status: 'in_progress' }),
    task('step', { initiative: 'i1' }), task('today', { due: T }), task('late', { due: '2027-03-01', priority: 'high' }), task('review', { status: 'review', due: '2027-03-01', priority: 'high' }),
  ]
  assert.equal(ids(sortTasks(list, T, [{ state: 'now', title: 'x', initiative_id: 'i1' }])), 'late today step started rest-high rest-low review')
})

test('a team list starts with what nobody has', () => {
  assert.equal(ids(sortTeam([task('b', { who: 'Noor', priority: 'high' }), task('a')], T)), 'a b')
})

test('due dates in words', () => {
  const day = (s: string) => s
  assert.deepEqual(dueWords('2027-03-09', 'backlog', T, day), { text: 'Late, was due 2027-03-09', late: true })
  assert.equal(dueWords('2027-03-09', 'review', T, day)?.late, false)
  assert.equal(dueWords(T, 'backlog', T, day)?.text, 'Due today')
  assert.equal(dueWords('2027-03-11', 'backlog', T, day)?.text, 'Due tomorrow')
  assert.equal(dueWords(null, 'backlog', T, day), null)
  assert.equal(nextDay('2026-12-31'), '2027-01-01')
})

test('your turns, with who else is on each and what a crew is for that week', () => {
  const s = (id: string, day: string, duty_id: string, profile_id: string | null, name: string, sort = 1): SlotRow =>
    ({ id, day, duty_id, profile_id, name, duty: { name: duty_id, section: 'crew', times: null, note: null, sort, circle: null } })
  const turns = myTurns([s('1', '2027-03-11', 'garden', 'me', 'Me'), s('2', '2027-03-11', 'garden', null, 'Theo'), s('3', T, 'garden', 'x', 'Noor'), s('4', T, 'lunch', 'me', 'Me')],
    'me', () => '2027-03-08', new Map([['2027-03-08|garden', 'Clear the garden']]))
  assert.deepEqual(turns.map(t => [t.name, t.day, t.with.join(), t.for]), [['lunch', T, '', null], ['garden', '2027-03-11', 'Theo', 'Clear the garden']])
})

test('without a circle: free tasks of the step we are on, or of the next one when it has none', () => {
  const focus: Focus[] = [{ state: 'now', title: 'Now', initiative_id: 'i1' }, { state: 'next', title: 'Next', initiative_id: 'i2' }]
  const taken = task('taken', { initiative: 'i1', who: 'Ana' }), later = task('later', { initiative: 'i2' }), other = task('other', { initiative: 'i3' })
  assert.deepEqual(freeForStep([taken, later, later, other], focus), { step: 'Next', tasks: [later] })
  const free = task('free', { initiative: 'i1' })
  assert.deepEqual(freeForStep([taken, later, free], focus), { step: 'Now', tasks: [free] })
  assert.deepEqual(freeForStep([taken, other], focus), { step: null, tasks: [] })
})
