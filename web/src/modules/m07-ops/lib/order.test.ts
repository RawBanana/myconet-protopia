import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { translator } from '../../../core/i18n/translate.ts'
import { headParts, placer, placeWords, questions, sorted, stepName, type BoardOrder, type OrderItem, type Place } from './order.ts'

const steps: BoardOrder['steps'] = [
  { id: 'S1', title: 'Open the garden', state: 'running', project: 'garden' },
  { id: 'S2', title: 'Fill the beds', state: 'now', project: 'beds' },
  { id: 'S3', title: 'Bring people back', state: 'next', project: 'back' },
  { id: 'S4', title: 'Tell the story', state: 'later', project: 'story' },
  { id: 'B1', title: 'Stay safe', state: 'slipping', project: 'safe' },
]
const place = (over: Partial<Place>): Place => ({ id: 'p', kind: 'task', ref: 'x', place: 'first', step: null, reason: 'Because', agreed: false, at: '2026-12-29T10:00:00Z', by: 'Ana', ...over })
const order = (places: Place[] = [], s = steps): BoardOrder => ({ team: true, steps: s, places })
const item = (id: string, over: Partial<OrderItem> = {}): OrderItem => ({ kind: 'task', id, title: id, status: 'backlog', project: null, parent: null, due: null, high: false, ...over })
const none = () => null
const list = (o: BoardOrder, items: OrderItem[], of = none as (c: string) => string | null) => sorted(items.map(i => ({ item: i })), placer(o, of))

test('now, next, what slips underneath, then the rest; headings once per place', () => {
  const got = list(order(), [item('loose'), item('story', { project: 'story' }), item('garden', { project: 'garden' }), item('safe', { project: 'safe' }), item('back', { project: 'back' }), item('b2', { project: 'beds' }), item('b1', { project: 'beds', due: '2027-01-02' })])
  assert.deepEqual(got.map(r => r.item.id), ['b1', 'b2', 'back', 'safe', 'garden', 'story', 'loose'])
  assert.deepEqual(got.map(r => r.heading), ['Now: Fill the beds', null, 'Next: Bring people back', 'Needs attention: Stay safe', 'Under way: Open the garden', 'Later: Tell the story', 'Not in the order'])
})

test('cards and tasks of the same step stand together, dates first, then high priority', () => {
  const got = list(order(), [item('c', { kind: 'card', project: 'beds' }), item('h', { project: 'beds', high: true }), item('d', { project: 'beds', due: '2027-03-01' })])
  assert.deepEqual(got.map(r => r.item.id), ['d', 'h', 'c'])
})

test('what people said goes before the order: first, with a step, last', () => {
  const o = order([place({ ref: 'up' }), place({ ref: 'with', place: 'step', step: 'S3' }), place({ ref: 'wait', place: 'last' })])
  const got = list(o, [item('wait', { project: 'beds' }), item('beds', { project: 'beds' }), item('with'), item('up', { project: 'story' }), item('loose')])
  assert.deepEqual(got.map(r => r.item.id), ['up', 'beds', 'with', 'loose', 'wait'])
})

test('a whole project moves its tasks and their subtasks; a task’s own word goes before it', () => {
  const o = order([place({ kind: 'project', ref: 'shop' }), place({ ref: 'own', place: 'order' }), place({ kind: 'card', ref: 'big', place: 'last' })])
  const spot = placer(o, c => (c === 'c1' ? 'shop' : 'beds'))
  assert.equal(spot(item('sub', { parent: 'c1' })).key, 'first')
  assert.equal(spot(item('own', { project: 'shop' })).key, 'outside')
  assert.equal(spot(item('s2', { parent: 'big' })).key, 'last')
})

test('a project that became a step follows its own step, and a deleted step leaves it outside', () => {
  assert.equal(placer(order([place({ kind: 'project', ref: 'story', place: 'step', step: 'S2' })]), none)(item('a', { project: 'story' })).key, 'S4')
  assert.equal(placer(order([place({ ref: 'a', place: 'step', step: null })]), none)(item('a')).key, 'outside')
})

test('someone off the team reads now and next only: later steps share one heading', () => {
  const got = list({ team: false, places: [], steps: [...steps.slice(1, 3), { ...steps[3], title: null }, { id: 'S5', title: null, state: 'later', project: 'more' }] }, [item('a', { project: 'story' }), item('b', { project: 'more' })])
  assert.deepEqual(got.map(r => r.heading), ['Later', null])
})

const day = (d: string) => d
const ask = (o: BoardOrder, items: OrderItem[], projects: { id: string; title: string; status: 'active' | 'paused' }[] = []) => questions(o, items, projects, placer(o, none), '2026-12-29', day)

test('asks when a date comes before its turn, once per task', () => {
  const q = ask(order(), [item('soon', { project: 'story', due: '2027-01-02' }), item('far', { project: 'story', due: '2027-02-02' }), item('now', { project: 'beds', due: '2026-12-30' }), item('late', { due: '2026-12-20' }), item('high', { project: 'story', high: true })])
  assert.deepEqual(q.map(x => `${x.why}:${x.id}`), ['soon:late', 'soon:soon', 'soon:high'])
  assert.match(q[0].ask, /It was due 2026-12-20, but it isn’t in the order/)
})

test('asks about active projects with open work and no place, then loose tasks; an answer ends it', () => {
  const projects = [{ id: 'shop', title: 'Shop', status: 'active' as const }, { id: 'old', title: 'Old', status: 'paused' as const }, { id: 'empty', title: 'Empty', status: 'active' as const }]
  const items = [item('a', { project: 'shop' }), item('b', { project: 'old' }), item('c'), item('sub', { parent: 'z' }), item('idea', { status: 'pending' })]
  assert.deepEqual(ask(order(), items, projects).map(x => `${x.why}:${x.id}`), ['project:shop', 'task:c'])
  assert.deepEqual(ask(order([place({ kind: 'project', ref: 'shop', place: 'order' }), place({ ref: 'c', place: 'last' })]), items, projects), [])
})

test('asks again when the step something was put with is done or gone', () => {
  const done = steps.map(s => (s.id === 'S3' ? { ...s, state: 'done' as const } : s))
  const q = ask(order([place({ ref: 'a', place: 'step', step: 'S3' }), place({ ref: 'b', place: 'step', step: null }), place({ ref: 'c', place: 'step', step: 'S2' })], done), [item('a'), item('b'), item('c')])
  assert.deepEqual(q.map(x => `${x.why}:${x.id}`), ['gone:a', 'gone:b'])
})

test('asks nothing before there is an order', () => assert.deepEqual(ask(order([], []), [item('a')]), []))

test('says why, who and when', () => {
  assert.equal(placeWords(place({ reason: 'Guests come Friday.' }), '29 Dec'), 'Guests come Friday. Decided by Ana on 29 Dec')
  assert.equal(placeWords(place({ agreed: true, by: null }), '29 Dec'), 'Because. Agreed together on 29 Dec')
})

test('in Spanish too: questions, who decided, and headings, with people’s own words as they wrote them', () => {
  const es = translator(JSON.parse(fs.readFileSync(new URL('../../../core/i18n/dict/es.json', import.meta.url), 'utf8')))
  const q = ask(order(), [item('Fix the pump', { project: 'story', due: '2027-01-02' }), item('Paint', {})], [{ id: 'shop', title: 'Shop', status: 'active' }])
  assert.equal(es(q[0].ask), '¿"Fix the pump" va primero? Vence el 2027-01-02, pero su paso viene más tarde.')
  assert.equal(es(q[1].ask), '¿A qué paso ayuda "Paint"? No está en ningún proyecto.')
  assert.equal(es(placeWords(place({ reason: 'Guests come Friday.' }), '29 Dec')), 'Guests come Friday. Lo decidió Ana el 29 dic')
  assert.equal(es(placeWords(place({ reason: 'It was due 29 Dec', agreed: true }), '29 Dec')), 'Vencía el 29 dic. Acordado juntos, lo anotó Ana el 29 dic')
  assert.deepEqual(headParts('Now: Fill: the beds'), ['Now: ', 'Fill: the beds'])
  assert.deepEqual(headParts('Later'), ['Later', ''])
  for (const s of order().steps) assert.ok(es.known(`${headParts(stepName(s))[0]}{0}`), stepName(s))
})
