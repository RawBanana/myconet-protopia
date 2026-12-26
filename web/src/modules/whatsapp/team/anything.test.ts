import { test } from 'node:test'
import assert from 'node:assert/strict'
import { ANYTHING_SCHEMA, anythingFrom, anythingQuick, anythingUser, readAnything, systemFor } from './anything.ts'

const ctx = anythingFrom({
  anything: true, person: 'Dana',
  gaps: [{ id: 'g1', text: 'what is the email address of Omar?', asked: true }, { id: 'g2', text: 'what does Priya eat?', asked: false }],
  people: [{ id: 'p1', name: 'Ben Carter' }, { id: 'p2', name: 'Cleo' }], open_tasks: [{ id: 't1', title: 'Fix the gate', who: 'Ben', status: 'backlog', due_date: null }],
  last: [{ id: 'c1', text: 'task "Buy cement"' }], waiting: [{ id: 'w1', text: 'Message all guests' }], history: [{ from: 'us', text: 'Data gap: …' }, { from: 'them', text: 'hello there' }],
})!
const part = (x: object) => ({ kind: 'unsorted', text: 'x', gap: null, task: null, person: null, title: null, due_date: null, status: null, note_kind: null, is_bug: null, field: null, value: null, ...x })
const read = (x: object) => readAnything(ctx, JSON.stringify({ for_guest_services: false, small_talk: false, parts: [], undo: [], confirm: [], say: null, ...x }), 'the whole message', '2026-12-23')

test('only for people who may say anything', () => {
  assert.equal(anythingFrom({ team_number: true, tasks: [] }), null)
  assert.match(anythingUser(ctx, 'hello there', '2026-12-23'), /G1\. ASKED: what is the email address of Omar\?/)
  assert.doesNotMatch(anythingUser(ctx, 'hello there', '2026-12-23'), /THEM: hello there/)
})
test('one message, several places', () => {
  const r = read({ parts: [
    part({ kind: 'answer', gap: 'G1', text: 'om@x.org' }), part({ kind: 'task', person: 'P1', title: 'Buy cement', due_date: '2027-01-04', text: 'We need cement' }),
    part({ kind: 'task_update', task: 't1', status: 'done', text: 'Hinge replaced' }), part({ kind: 'brain', note_kind: 'decision', text: 'No cars' }),
    part({ kind: 'feedback', is_bug: true, text: 'Calendar is slow' }), part({ kind: 'correction', person: 'P2', field: 'diet', value: 'vegan', text: 'Cleo is vegan' }), part({ kind: 'needs_ok', text: 'Tell all guests' }),
  ] })
  assert.deepEqual(r.items.map(i => i.kind), ['answer', 'task', 'task_update', 'brain', 'feedback', 'correction', 'needs_ok'])
  assert.deepEqual(r.items[1], { kind: 'task', title: 'Buy cement', text: 'We need cement', person_id: 'p1', due_date: '2027-01-04' })
})
test('what can’t be placed is kept, never dropped', () => {
  assert.deepEqual(read({ parts: [part({ kind: 'answer', gap: 'G9', text: 'a' }), part({ kind: 'task_update', task: 'T9', text: 'b' }), part({ kind: 'correction', person: 'P9', field: 'email', value: 'x', text: 'c' }), part({ kind: 'correction', person: 'P2', field: 'other', value: 'R1', text: 'd' })] }).items,
    ['a', 'b', 'c', 'd'].map(text => ({ kind: 'unsorted', text })))
  assert.deepEqual(read({}).items, [{ kind: 'unsorted', text: 'the whole message' }])
  assert.deepEqual(readAnything(ctx, 'not json', 'the whole message', '2026-12-23').items, [{ kind: 'unsorted', text: 'the whole message' }])
})
test('dates that can’t be right are left out', () => {
  assert.equal((read({ parts: [part({ kind: 'task', title: 'A b', due_date: '2026-02-31' })] }).items[0] as { due_date: string | null }).due_date, null)
})
test('undo, yes, laundry, thanks and questions', () => {
  assert.deepEqual(read({ undo: ['U1', 'U1', 'U7'], confirm: [{ key: 'W1', yes: true }] }).items, [{ kind: 'undo', capture_id: 'c1' }, { kind: 'confirm', capture_id: 'w1', yes: true }])
  assert.equal(read({ for_guest_services: true }).pass_on, true)
  assert.deepEqual(read({ small_talk: true }).items, [{ kind: 'passed_on', text: 'the whole message' }])
  assert.equal(read({ say: 'Ben has it.' }).say, 'Ben has it.')
  assert.equal(anythingQuick('End test please')?.items[0].kind, 'passed_on')
  assert.equal(anythingQuick('the end test'), null)
})

const shop = anythingFrom({
  anything: true, shopping_only: true, person: 'Pepe', language: 'es',
  shopping: [{ id: 's1', text: 'Tomatoes (3 kg)' }, { id: 's2', text: 'Dish soap' }, { id: 's3', text: 'Rice (10 kg)' }], last: [{ id: 'c1', text: 'comprado: Tomatoes' }],
})!
const buy = (parts: object[], more: object = {}) => readAnything(shop, { for_guest_services: false, small_talk: false, parts: parts.map(p => part({ items: [], quantity: '', price: null, currency: '', whole_receipt: false, urgent: false, ...p })), undo: [], confirm: [], say: null, ...more }, 'the whole message', '2026-12-23').items

test('bought: one thing, several for one price, and something that wasn’t on the list', () => {
  assert.deepEqual(buy([
    { kind: 'shop_bought', items: ['S1'], price: 4500, text: 'tomatoes' }, { kind: 'shop_bought', items: ['S2', 'S3'], price: 12500.004, currency: 'CRC', text: 'soap and rice' },
    { kind: 'shop_bought', title: 'Charcoal', quantity: '2 bags', price: 9, currency: 'USD', text: 'charcoal' },
  ]), [
    { kind: 'shop_bought', item_ids: ['s1'], title: '', quantity: '', price: 4500, currency: '', receipt: false, text: 'tomatoes' },
    { kind: 'shop_bought', item_ids: ['s2', 's3'], title: '', quantity: '', price: 12500, currency: 'CRC', receipt: false, text: 'soap and rice' },
    { kind: 'shop_bought', item_ids: [], title: 'Charcoal', quantity: '2 bags', price: 9, currency: 'USD', receipt: false, text: 'charcoal' },
  ])
})
test('a total on its own, and what wasn’t there', () => {
  const r = buy([{ kind: 'shop_bought', price: 84500, whole_receipt: true, text: 'total' }, { kind: 'shop_missing', items: ['S3'], text: 'no rice' }])
  assert.deepEqual(r.map(i => i.kind), ['shop_bought', 'shop_missing'])
})
test('a wrong or repeated key never puts a price on the wrong thing', () => {
  assert.deepEqual(buy([{ kind: 'shop_bought', items: ['S1', 'S9'], price: 100, text: 'a' }, { kind: 'shop_missing', items: [], text: 'b' }, { kind: 'shop_bought', text: 'c' }]).map(i => i.kind), ['unsorted', 'unsorted', 'unsorted'])
  assert.deepEqual(buy([{ kind: 'shop_bought', items: ['S1'], price: 100, text: 'a' }, { kind: 'shop_bought', items: ['S1'], price: 200, text: 'b' }]).map(i => i.kind), ['shop_bought', 'unsorted'])
})
test('someone who only shops: other parts are kept to read, in their own prompt', () => {
  assert.deepEqual(buy([{ kind: 'task', title: 'Pay me', text: 'Pay me' }]), [{ kind: 'unsorted', text: 'Pay me' }])
  assert.deepEqual(buy([], { undo: ['U1'] }), [{ kind: 'undo', capture_id: 'c1' }])
  assert.match(systemFor(shop), /Spanish/)
  assert.doesNotMatch(systemFor(shop), /brain/)
  assert.match(systemFor(ctx), /shop_bought/)
  assert.match(anythingUser(shop, 'compré 1', '2026-12-23'), /S2\. Dish soap/)
})
test('few enough fields that can be null for the API (16)', () => {
  assert.ok(JSON.stringify(ANYTHING_SCHEMA).split('"anyOf"').length - 1 <= 16)
})
test('several things about one person, and what to do with the questions', () => {
  const several = anythingFrom({ anything: true, person: 'Dana', people: [{ id: 'p1', name: 'Ben Carter' }],
    gaps: [{ id: 'g1', text: 'what is the email address of Omar?', asked: true }, { id: 'g2', text: 'what does Omar eat?', asked: true }] })!
  const go = (x: object, c = several) => readAnything(c, { for_guest_services: false, small_talk: false, parts: [], undo: [], confirm: [], questions: '', questions_person: '', say: null, ...x }, 'words', '2026-12-23')
  assert.deepEqual(go({ parts: [part({ kind: 'answer', gap: 'G1', text: 'om@x.org' }), part({ kind: 'answer', gap: 'G2', text: 'vegan' })], questions: 'next' }).items,
    [{ kind: 'answer', gap_id: 'g1', text: 'om@x.org' }, { kind: 'answer', gap_id: 'g2', text: 'vegan' }, { kind: 'gaps', do: 'next', person_id: null }])
  assert.deepEqual(go({ questions: 'person', questions_person: 'p1' }).items, [{ kind: 'gaps', do: 'person', person_id: 'p1' }])
  // Nobody we know by that key: the message is kept rather than guessed
  assert.deepEqual(go({ questions: 'person', questions_person: 'P9' }).items, [{ kind: 'unsorted', text: 'words' }])
  assert.match(go({ questions: 'options' }).say!, /one at a time/)
  assert.deepEqual(go({ questions: 'next' }, { ...several, shopping_only: true }).items, [{ kind: 'unsorted', text: 'words' }])
})
test('the options need no reading', () => {
  for (const t of ['options', 'What are my options?', '\u{1F3A4} What are my options?']) assert.match(anythingQuick(t)!.say!, /Say "next"/)
  assert.match(anythingQuick('opciones')!.say!, /Siguiente/)
  for (const t of ['options', 'opciones']) assert.ok(anythingQuick(t)!.say!.length < 600)
  assert.equal(anythingQuick('what are my options for the roof?'), null)
})

const who = anythingFrom({
  anything: true, person: 'Dana', people: [{ id: 'p1', name: 'Lena' }], gaps: [{ id: 'g1', text: 'what does Lena eat?', asked: true }],
  events: [{ id: 'e1', text: 'Wild Week: 2027-02-15 to 2027-02-21, no lead yet' }], staying: [{ id: 's1', text: 'Tom Hill: 2027-01-03 to 2027-01-09' }],
})!
const person = (x: object) => ({ name: 'Emma Test', text: 'Emma leads Wild Week', email: '', phone: '', arriving: '', leaving: '', here_now: false, event: '', leads_event: false, for_event: false, stay_type: '', is_new: false, ...x })
const add = (x: object) => readAnything(who, { for_guest_services: false, small_talk: false, parts: [], new_people: [], undo: [], confirm: [], questions: '', questions_person: '', say: null, ...x }, 'the whole message', '2026-12-23').items

test('someone new: for an event, by dates, and what can’t be right is left out', () => {
  assert.match(anythingUser(who, 'x', '2026-12-23'), /E1 Wild Week: 2027-02-15 to 2027-02-21[\s\S]*Tom Hill: 2027-01-03/)
  const none = { email: '', phone: '', arriving: null, leaving: null, here: false, event_id: null, leads: false, for_event: false, stay_type: '', is_new: false }
  assert.deepEqual(add({ new_people: [person({ event: 'E1', leads_event: true, for_event: true })] }), [{ kind: 'person_add', name: 'Emma Test', ...none, event_id: 'e1', leads: true, for_event: true, text: 'Emma leads Wild Week' }])
  assert.deepEqual(add({ new_people: [person({ event: 'E9', leads_event: true, for_event: true, arriving: '2027-02-31', leaving: '2027-03-02', stay_type: 'king' })] }), [{ kind: 'person_add', name: 'Emma Test', ...none, leaving: '2027-03-02', text: 'Emma leads Wild Week' }])
  assert.deepEqual(add({ new_people: [person({ name: ' ' })] }), [{ kind: 'unsorted', text: 'Emma leads Wild Week' }])
})
test('an allergy is saved after the answer about food, and the questions move last', () => {
  assert.deepEqual(add({ questions: 'next', new_people: [person({ here_now: true })], parts: [part({ kind: 'correction', person: 'P1', field: 'allergies', value: 'rice, sugar', text: 'no rice or sugar' }), part({ kind: 'answer', gap: 'G1', text: 'gluten free' })] }).map(i => i.kind),
    ['answer', 'correction', 'person_add', 'gaps'])
})
test('a shopper can’t add people', () => {
  assert.deepEqual(readAnything(shop, { parts: [], new_people: [person({ here_now: true })], small_talk: false, for_guest_services: false }, 'the whole message', '2026-12-23').items, [{ kind: 'unsorted', text: 'the whole message' }])
})
