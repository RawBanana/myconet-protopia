import { test } from 'node:test'
import assert from 'node:assert/strict'
import { TAUGHT_TITLE } from './engine.ts'
import { amounts, amountsIn, inOrder, questionsLine, readGroups, readSpoken, taught, teachAll, toTopics, unteach, waiting, type OpenQuestion, type TopicRow } from './topics.ts'

const q = (id: string, phone: string, topic_id: string | null, day = '01'): OpenQuestion => ({ id, question: `Question ${id}`, contact_phone: phone, contact_name: null, topic_id, created_at: `2027-01-${day}T10:00:00Z` })
const row = (id: string, area = '', kind: TopicRow['kind'] = 'team'): TopicRow => ({ id, question: `Topic ${id}`, area, kind, suggestion: null, source: null, reason: null })

test('questions of one topic count as one, whoever asked twice counts once, a new one stands by itself', () => {
  const t = toTopics([row('a'), row('empty')], [q('1', '+100', 'a'), q('2', '100', 'a', '02'), q('3', '200', 'a'), q('4', '300', null), q('5', '300', 'gone')], new Set(['200']))
  assert.deepEqual(t.map(x => x.id).sort(), ['a', 'q:4', 'q:5'])
  const a = t.find(x => x.id === 'a')!
  assert.equal(a.asked.length, 3)
  assert.deepEqual(a.askers.map(p => [p.phone, p.reachable]), [['100', false], ['200', true]])
})

test('most asked first, and no two alike in a row when there is another', () => {
  const topics = toTopics([row('a', 'getting here'), row('b', 'getting here'), row('c', 'prices')],
    [q('1', '1', 'a'), q('2', '2', 'a'), q('3', '3', 'a'), q('4', '4', 'b'), q('5', '5', 'b'), q('6', '6', 'c')], new Set())
  assert.deepEqual(topics.map(t => t.id), ['a', 'c', 'b'])
  assert.deepEqual(inOrder(topics.filter(t => t.area === 'getting here')).map(t => t.id), ['a', 'b'])
})

test('what waits: a topic once, nothing that is set aside', () => {
  const n = waiting([{ topic_id: 'a', kind: 'team' }, { topic_id: 'a', kind: 'team' }, { topic_id: 'b', kind: 'confirm' }, { topic_id: 'c', kind: 'aside' }, { topic_id: null, kind: null }])
  assert.deepEqual(n, { confirm: 1, team: 2 })
  assert.equal(questionsLine({ confirm: 0, team: 0 }), null)
  assert.match(questionsLine(n)!.title, /^3 questions/)
})

test('amounts are found however they are written', () => {
  assert.deepEqual(amounts('$1,200 a month, US$ 40.00, 13% tax, 25 dollars, 3 people'), ['1200', '40', '13', '25'])
  assert.ok(amountsIn('It is $40.', 'forty is 40 usd'))
  assert.ok(!amountsIn('It is $45.', 'It is 40'))
})

test('an answer we already have needs a real source and no new amount', () => {
  const questions = [{ id: 'x' }, { id: 'y' }, { id: 'z' }, { id: 'w' }]
  const sources = [{ title: 'Prices', text: 'A bed is $50 a night.' }]
  const g = readGroups({ groups: [
    { topic: null, ids: [1, 1], question: 'What is a bed?', area: 'Prices', kind: 'confirm', answer: '$50 a night.', source: 'prices' },
    { topic: null, ids: [2, 1], question: 'And a ride?', kind: 'confirm', answer: '$80.', source: 'Prices' },
    { topic: 'T1', ids: [3], question: 'Sea?', kind: 'confirm', answer: 'Far.', source: 'Nowhere' },
    { topic: 'T9', ids: [9], question: 'No such question', kind: 'team' },
  ] }, questions, [{ id: 'open' }], sources)
  assert.deepEqual(g.map(x => [x.topic, x.ids, x.kind, x.suggestion]), [[null, ['x'], 'confirm', '$50 a night.'], [null, ['y'], 'team', null], ['open', ['z'], 'team', null]])
  assert.throws(() => readGroups({}, questions, [], sources))
})

test('a spoken answer with an amount nobody said is marked', () => {
  const a = readSpoken({ answers: [{ n: 1, answer: 'A ride is $90.' }, { n: 2, answer: 'Any day.' }, { n: 7, answer: 'x' }, { n: 2, answer: 'again' }] }, 'a ride is 80 dollars and any day is fine', [{ id: 'a' }, { id: 'b' }])
  assert.deepEqual(a, [{ id: 'a', answer: 'A ride is $90.', check: true }, { id: 'b', answer: 'Any day.', check: false }])
})

test('teaching never cuts an earlier answer, and can be taken back', () => {
  const facts = [{ title: 'Where', text: 'Hills' }, { title: TAUGHT_TITLE, text: `- Q: first?\n  A: ${'a'.repeat(3880)}` }]
  const next = teachAll(facts, [{ question: 'Second?', answer: 'Yes.\nReally $& so.' }, { question: 'Third?', answer: 'No.' }])
  assert.equal(next[1].text, facts[1].text)
  assert.equal(next[2].title, `${TAUGHT_TITLE} 2`)
  assert.ok(taught(next, 'Second?', 'Yes.\nReally $& so.') && taught(next, 'Third?', 'No.'))
  assert.equal(unteach(next, 'Second?', 'Yes.\nReally $& so.')[2].text, '- Q: Third?\n  A: No.')
  assert.deepEqual(unteach(unteach(next, 'Second?', 'Yes.\nReally $& so.'), 'Third?', 'No.'), facts)
})
