import { test } from 'node:test'
import assert from 'node:assert/strict'
import { applicationOf, arriving, fits, knows, knowsAll, subjects, type StayRow } from './arrivals.ts'
import type { PathStep } from './lib.ts'
import type { Work, World } from './who.ts'

const step = (id: string, title: string, state: PathStep['state']) => ({ id, title, state, initiative_id: `p-${id}`, checks: [], why: null, unlocks: null, layer: 'path', sort: 1 }) as unknown as PathStep
const job = (id: string, title: string, o: Partial<Work> = {}): Work => ({ kind: 'task', id, title, href: '/', status: 'backlog', circle: null, due: null, ownerId: null, ownerName: null, others: [], parent: null, parentId: null, changed: null, ...o })
const world = { day: '2027-01-05', people: [], here: [], soon: [], arrivals: [], remote: [], roles: [], types: [], circles: [{ key: 'farming', name: 'Farming', people: [] }] } as unknown as World
const stay = (o: Partial<StayRow>, p: Partial<StayRow['stay_people'][number]>[] = [{}]): StayRow => ({ check_in: '2027-01-09', hours_per_week: null, skills: [], wish: null, answers: {}, stay_people: p.map((x, i) => ({ profile_id: null, first_name: 'Ana', is_booker: i === 0, is_child: false, ...x })), ...o })

test('subjects: words as they were written, in English and Spanish, whole words only', () => {
  assert.deepEqual([...subjects('I love Permaculture and cooking for people')], [['land', 'Permaculture'], ['kitchen', 'cooking']])
  assert.deepEqual([...subjects('Me gusta la jardinería y la fotografía')], [['land', 'jardinería'], ['media', 'fotografía']])
  assert.equal(subjects('I start on Monday, waiting to help build community and relationships').size, 0)
})
test('what someone can’t or won’t do is never offered', () => {
  assert.equal(subjects("I can't cook. No sé cocinar. I have never done any farming").size, 0)
  assert.deepEqual([...subjects("I can't wait. Cooking is my life").keys()], ['kitchen'])
})
test('arriving: once each, on the first day, without who is here already', () => {
  assert.deepEqual(arriving([{ day: '2027-01-05', profile_id: 'a', name: 'Ana' }, { day: '2027-01-08', profile_id: 'a', name: 'Ana' }, { day: '2027-01-09', profile_id: 'b', name: 'Leo' }, { day: '2027-01-08', profile_id: 'b', name: 'Leo' }, { day: '2027-01-07', profile_id: null, name: 'Mia' }], '2027-01-05').map(a => [a.key, a.day]), [['n-Mia', '2027-01-07'], ['b', '2027-01-08']])
})
test('the application belongs to who booked; two of one name on one day: nobody’s', () => {
  const s = stay({ hours_per_week: 20, skills: ['Carpentry'], answers: { what_brings_you: ' To build ' } }, [{ profile_id: 'a' }, { profile_id: 'b', first_name: 'Leo' }])
  assert.deepEqual(applicationOf({ id: 'a', name: 'Ana' }, [s]), { hours: 20, skills: ['Carpentry'], about: '', brings: 'To build', wish: '' })
  assert.equal(applicationOf({ id: 'b', name: 'Leo' }, [s]), null)
  assert.ok(applicationOf({ id: null, name: 'Ana', day: '2027-01-09' }, [stay({})]))
  assert.equal(applicationOf({ id: null, name: 'Ana', day: '2027-01-09' }, [stay({}), stay({})]), null)
  assert.equal(knowsAll(['b'], [s], [{ user_id: 'b', skills: ['Gardening'], interests: null }]).get('b')?.get('land')?.word, 'Gardening')
})
test('fits: what the task says goes before its circle, and a circle alone is said as such', () => {
  const work = { 'p-a': [job('1', 'Order wood', { circle: 'farming' }), job('2', 'Check the showers', { circle: 'farming' })] }
  const got = fits([{ key: 'ana', id: null, knows: knows(['Gardening', 'Carpentry'], []) }], [step('a', 'Start', 'now')], work, world).get('ana')!
  assert.deepEqual(got.map(f => [f.work?.id, f.word, f.circle]), [['1', 'Carpentry', null], ['2', 'Gardening', 'Farming']])
})
test('fits: a task that only belongs to something fitting comes after a step named after it, and says so', () => {
  const steps = [step('a', 'Run the month', 'now'), step('b', 'Build the first big art piece', 'later')]
  const work = { 'p-a': [job('1', 'Topic: the start', { parent: 'Plan the art classes' })] }
  const got = fits([{ key: 'ana', id: null, knows: knows(['Art'], []) }], steps, work, world).get('ana')!
  assert.deepEqual(got.map(f => [f.work?.id ?? f.step.id, f.parent]), [['b', null], ['1', 'Plan the art classes']])
})
test('fits: the name of a website is not a subject', () => {
  const work = { 'p-a': [job('1', 'List it on Booking.com, Hotels.com and Hostelworld'), job('2', 'Answer the booking requests')] }
  assert.deepEqual(fits([{ key: 'ana', id: null, knows: knows(['Hospitality'], []) }], [step('a', 'Start', 'now')], work, world).get('ana')!.map(f => f.work?.id), ['2'])
})
test('fits: free work first, soonest first, one task to one person, and a step of its own when nothing is free', () => {
  const steps = [step('a', 'Welcome the first group', 'now'), step('b', 'Bring people back to the farm', 'later')]
  const work = { 'p-a': [job('1', 'Cook for the first evening'), job('2', 'Cook brunch', { ownerId: 'x' }), job('3', 'Cook a big dinner', { kind: 'card' })], 'p-b': [job('4', 'Repair the fence', { ownerId: 'x' })] }
  const got = fits([{ key: 'ana', id: null, knows: knows(['Cooking'], []) }, { key: 'leo', id: 'leo', knows: knows([], ['I cook a lot, and love farming']) }, { key: 'kai', id: 'kai', knows: knows([], ['Hello']) }], steps, work, world)
  assert.deepEqual([...got].map(([k, l]) => [k, l.map(f => f.work?.id ?? f.step.id)]), [['ana', ['1']], ['leo', ['3', 'b']], ['kai', []]])
  assert.deepEqual(got.get('ana')!.map(f => [f.word, f.as]), [['Cooking', 'skill']])
})
