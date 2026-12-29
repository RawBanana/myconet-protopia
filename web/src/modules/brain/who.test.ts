import { test } from 'node:test'
import assert from 'node:assert/strict'
import { chosen, has, isOn, loads, missions, offered, readPicks, seen, type Filter, type LeadOf, type StepRef, type Work, type World } from './who.ts'

const w: World = {
  day: '2027-01-05', people: ['ana', 'leo', 'kai', 'mia'].map(id => ({ id, name: id })), here: ['ana', 'leo'], soon: ['mia'], arrivals: [], remote: [],
  roles: [{ key: 'food', name: 'Food', people: ['ana', 'kai'] }], circles: [{ key: 'farm', name: 'Farm', people: ['leo'] }], types: [{ key: 'volunteer', name: 'Volunteer', people: ['leo'] }],
}
const job = (id: string, o: Partial<Work> = {}): Work => ({ kind: 'task', id, title: id, href: '/', status: 'backlog', circle: null, due: null, ownerId: null, ownerName: null, others: [], parent: null, parentId: null, changed: null, ...o })
const f = (picks: string[], here = false): Filter => ({ picks, here })
const steps: StepRef[] = [
  { id: 's1', initiative_id: 'p1', lead_id: 'ana', state: 'now' }, { id: 's2', initiative_id: 'p2', lead_id: null, state: 'later' }, { id: 's3', initiative_id: null, lead_id: null, state: 'done' },
]
const work = { p1: [job('a', { ownerId: 'ana' }), job('b', { circle: 'farm' }), job('c', { ownerName: 'Zed' })], p2: [job('d', { ownerId: 'kai', others: ['leo'], circle: 'farm' })] }
const leadOf: LeadOf = s => s.lead_id
const ids = (x: Filter) => Object.values(work).flat().filter(has(x, w)).map(t => t.id)

test('people, roles and groups add up; "here" keeps only who is on site', () => {
  assert.deepEqual([...chosen(f(['r:food', 't:volunteer', 'soon']), w)], ['ana', 'kai', 'leo', 'mia'])
  assert.deepEqual([...chosen(f(['r:food', 'soon'], true), w)], ['ana'])
  assert.deepEqual([...chosen(f([], true), w)], ['ana', 'leo'])
})
test('work: with a person or beside them, of a circle, or with nobody. A name without an account is somebody', () => {
  assert.deepEqual(ids(f(['p:leo'])), ['d'])
  assert.deepEqual(ids(f(['c:farm'])), ['b', 'd'])
  assert.deepEqual(ids(f(['c:farm'], true)), ['d'])
  assert.deepEqual(ids(f(['nobody'])), ['b'])
  assert.deepEqual(ids(f(['r:gone'])), [])
})
test('steps: led by them or with their work in it; a finished step doesn’t ask for a lead', () => {
  assert.deepEqual([...seen(f(['p:ana']), w, steps, work, leadOf)].map(([id, x]) => [id, x.lead, x.work.length]), [['s1', true, 1]])
  assert.deepEqual([...seen(f(['nobody']), w, steps, work, leadOf).keys()], ['s1', 's2'])
})
test('loads: now or next first, and someone with nothing is kept', () => {
  assert.deepEqual(loads(['leo', 'mia', 'ana', 'ghost'], w.people, steps, work, leadOf).map(l => [l.id, l.now, l.later, l.leads]), [['ana', 1, 0, 1], ['leo', 0, 1, 0], ['mia', 0, 0, 0]])
})
test('the address: only known kinds of picks, once each', () => {
  assert.deepEqual(readPicks('p:ana,x:1,nobody,p:ana,soon,<b>'), ['p:ana', 'nobody', 'soon'])
  assert.deepEqual(readPicks(undefined), [])
  assert.equal(isOn(f([])), false)
})

test('missions: mine first, whom to ask only in a step or task I lead, and only when it’s late or stands still', () => {
  const st = [{ ...steps[0], title: 'One' }, { ...steps[1], title: 'Two', state: 'next' as const }]
  const jobs = { p1: [
    job('own', { ownerId: 'ana' }), job('late', { ownerId: 'leo', due: '2027-01-01' }), job('fine', { ownerId: 'leo', due: '2027-01-09', changed: '2027-01-04T10:00:00Z' }),
    job('still', { ownerId: 'kai', changed: '2026-12-10T10:00:00Z' }), job('free'), job('checking', { ownerId: 'leo', due: '2027-01-01', status: 'review' }),
  ], p2: [job('big', { kind: 'card', ownerId: 'kai' }), job('sub', { ownerId: 'leo', due: '2027-01-02', parentId: 'big', parent: 'big' }), job('other', { due: '2027-01-02' })] }
  const of = (me: string, picks = false) => missions(me, w, st, jobs, leadOf, '2027-01-05', picks).map(m => [m.kind, m.work?.id ?? m.step.id, m.who?.id ?? null, m.why])
  assert.deepEqual(of('ana'), [['ask', 'late', 'leo', 'late'], ['do', 'own', null, null], ['ask', 'still', 'kai', 'still'], ['find', 'free', null, null]])
  assert.deepEqual(of('kai'), [['do', 'still', null, null], ['ask', 'sub', 'leo', 'late'], ['do', 'big', null, null]])
  assert.deepEqual(of('mia'), [])
  assert.deepEqual(of('mia', true), [['lead', 's2', null, null]])
  const slip = (state: StepRef['state']) => missions('mia', w, [{ ...steps[1], title: 'Two', state }], {}, leadOf, '2027-01-05', true).length
  assert.deepEqual([slip('slipping'), slip('later')], [1, 0])
})
test('test accounts aren’t offered, except where one is already chosen', () => {
  const people = [{ id: 'ana', name: 'Ana' }, { id: 'try', name: 'Try', test: true }]
  assert.deepEqual(offered(people).map(p => p.id), ['ana'])
  assert.deepEqual(offered(people, 'try').map(p => p.id), ['ana', 'try'])
})
