import { test } from 'node:test'
import assert from 'node:assert/strict'
import { cleanSettings, grouped, hereLine, onPage, toggleDietWord, readDietAnswer, writeDietAnswer, dietReady, type Gap } from './store.ts'

const gap = (x: Partial<Gap>): Gap => ({
  id: Math.random().toString(36), kind: 'email', about: 'Cleo', question: null, priority: 1, status: 'open', profile_id: null, year_item_id: null, initiative_id: null, step_id: null, stay_id: null,
  asked_to: null, asked_at: null, tries: 0, answer: null, answered_by: null, answered_at: null, via: null, ...x,
})

test('one block per person, with the email first and the most missing on top', () => {
  const g = grouped([
    gap({ profile_id: 'a', about: 'Ada', kind: 'phone' }), gap({ profile_id: 'l', kind: 'diet' }), gap({ profile_id: 'l', kind: 'email', status: 'asked' }),
    gap({ profile_id: 'o', about: 'Olga', priority: 2 }), gap({ profile_id: 'x', status: 'answered' }), gap({ profile_id: 'y', status: 'skipped' }),
  ])
  assert.deepEqual(g.map(x => x.title), ['People here now', 'Arriving in the next two weeks'])
  assert.deepEqual(g[0].subjects.map(s => s.about), ['Cleo', 'Ada'])
  assert.deepEqual(g[0].subjects[0].gaps.map(x => x.kind), ['email', 'diet'])
})
test('two people with the same name stay apart', () => {
  assert.equal(grouped([gap({ profile_id: '1', about: 'Ivy' }), gap({ profile_id: '2', about: 'Ivy' })])[0].subjects.length, 2)
})
test('settings: only what was sent, and only what makes sense', () => {
  assert.deepEqual(cleanSettings({ whatsapp_on: true }), { whatsapp_on: true })
  assert.deepEqual(cleanSettings({ ask_from: '09:00', per_day: '4', other: 1 }), { ask_from: '09:00', per_day: 4 })
  assert.throws(() => cleanSettings({ ask_from: '25:00' }))
  assert.throws(() => cleanSettings({ per_day: 0 }))
  assert.throws(() => cleanSettings({ ask_people: ['mira'] }))
})
test('the next steps come before people, later ones last', () => {
  const g = grouped([gap({ profile_id: 'a' }), gap({ kind: 'step_lead', step_id: 's1', about: 'Open camping' }), gap({ kind: 'step_lead', step_id: 's5', about: 'Later', priority: 5 })])
  assert.deepEqual(g.map(x => x.title), ['The next steps', 'People here now', 'Later steps and other questions'])
})
test('prices and payments come before everything, one block per stay', () => {
  const g = grouped([gap({ profile_id: 'a' }), gap({ kind: 'step_lead', step_id: 's1', about: 'Open camping' }), gap({ kind: 'stay_price', stay_id: '1', about: 'Ivy' }), gap({ kind: 'stay_paid', stay_id: '1', about: 'Ivy', status: 'check' })])
  assert.equal(g[0].title, 'Prices and payments')
  assert.deepEqual(g[0].subjects.map(s => s.gaps.map(x => x.kind)), [['stay_paid', 'stay_price']])
})
test('the page asks without saying how to reply', () => {
  assert.equal(onPage('has Ivy paid the $150 deposit (3 Jan to 17 Jan)? No payment is recorded. Say yes, no or how much.'), 'Has Ivy paid the $150 deposit (3 Jan to 17 Jan)? No payment is recorded.')
  assert.equal(onPage('Ivy\'s total says $279. What total was agreed? Say "yes" if it\'s that.'), 'Ivy\'s total says $279. What total was agreed?')
  assert.equal(onPage('Ivy\'s total is $279. Is it still right? Say "yes" or send the right total.'), 'Ivy\'s total is $279. Is it still right?')
})
test('Today says who to ask in person: only people here now, most to answer first', () => {
  assert.equal(hereLine([gap({ profile_id: 'o', priority: 2 }), gap({ kind: 'step_lead', about: 'Open camping' }), gap({ kind: 'other', about: 'The office' }), gap({ kind: 'stay_paid', stay_id: '1', about: 'Ivy' })]), null)
  assert.deepEqual(hereLine([gap({ profile_id: 'a', about: 'Ada', kind: 'phone' })]), { title: 'Ask 1 person who is here now', who: [{ about: 'Ada', asks: 'WhatsApp number' }], more: 0 })
  assert.deepEqual(hereLine([gap({ profile_id: 'a', about: 'Ada', kind: 'phone' }), gap({ profile_id: 'c', kind: 'diet' }), gap({ profile_id: 'c' }), gap({ profile_id: 'i', about: 'Ivy', kind: 'leaving' })]),
    { title: 'Ask 3 people who are here now', who: [{ about: 'Cleo', asks: 'email address, what they eat' }, { about: 'Ada', asks: 'WhatsApp number' }], more: 1 })
  // A birthday alone: asked on their own Today, unless they have no profile
  assert.equal(hereLine([gap({ profile_id: 'a', kind: 'birthday' })]), null)
  assert.equal(hereLine([gap({ kind: 'birthday' })])?.who[0].asks, 'birthday')
  assert.equal(hereLine([gap({ profile_id: 'a', kind: 'birthday' }), gap({ profile_id: 'a', kind: 'diet' })])?.who[0].asks, 'what they eat, birthday')
})

test('several diets at once: everything stands alone, vegan replaces vegetarian, the order stays the same', () => {
  assert.equal(toggleDietWord('', 'gluten free'), 'gluten free')
  assert.equal(toggleDietWord('gluten free', 'dairy free'), 'gluten free and dairy free')
  assert.equal(toggleDietWord('dairy free', 'vegan'), 'vegan and dairy free')
  assert.equal(toggleDietWord('vegetarian and dairy free', 'vegan'), 'vegan and dairy free')
  assert.equal(toggleDietWord('vegan and gluten free', 'everything'), 'everything')
  assert.equal(toggleDietWord('everything', 'dairy free'), 'dairy free')
  assert.equal(toggleDietWord('gluten free and dairy free', 'gluten free'), 'dairy free')
})

test('a diet answer with other and allergies goes back and forth in one line', () => {
  const a = { words: 'vegan and gluten free', other: 'no cilantro', allergies: 'peanuts' }
  assert.equal(writeDietAnswer(a), 'vegan and gluten free; other: no cilantro; allergies: peanuts')
  assert.deepEqual(readDietAnswer(writeDietAnswer(a)), a)
  assert.deepEqual(readDietAnswer('dairy free'), { words: 'dairy free', other: null, allergies: '' })
  assert.equal(writeDietAnswer({ words: '', other: 'no onions; no garlic', allergies: '' }), 'other: no onions, no garlic')
  assert.equal(readDietAnswer('vegan; other: no ').other, 'no ')
  assert.equal(dietReady({ words: '', other: '', allergies: 'nuts' }), false)
  assert.equal(dietReady({ words: '', other: 'no pork', allergies: '' }), true)
})
