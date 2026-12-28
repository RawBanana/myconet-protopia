import { test } from 'node:test'
import assert from 'node:assert/strict'
import { parseVoice, voicePrompt, type VoiceInput } from './voice.ts'

const v: VoiceInput = {
  text: 'Ana and Ben are on an excursion Thursday. Ben cannot clean on Tuesday, he cooks. Cleo only does 5 hours.',
  today: '2027-03-01',
  days: ['2027-03-01', '2027-03-02', '2027-03-03', '2027-03-04', '2027-03-05', '2027-03-06', '2027-03-07'],
  duties: [{ id: 'din', name: 'Dinner', section: 'meal', days: [1, 2, 3, 4, 5, 6, 7], active: true },
    { id: 'cln', name: 'Cleaning crew: kitchen', section: 'crew', days: [1, 2, 3, 4, 5, 6, 7], active: true }],
  slots: [{ day: '2027-03-02', duty_id: 'din', name: 'Ben' }, { day: '2027-03-02', duty_id: 'cln', name: 'Ben' }],
  here: ['Ana', 'Ben', 'Cleo', 'Dev'].map(name => ({ day: '2027-03-02', profile_id: name, name })),
  people: [{ profile_id: 'p-cleo', name: 'Cleo', hours: 20 }],
}

test('the prompt holds the board, who is here and the feedback', () => {
  const p = voicePrompt(v)
  assert.match(p, /Tue 2027-03-02 \(here: Ana, Ben, Cleo, Dev\)/)
  assert.match(p, /Cleaning crew: kitchen \[cln\]: Ben/)
  assert.match(p, /Cleo \[p-cleo\]: 20 h a week/)
  assert.match(p, /excursion Thursday/)
})

test('only changes that name real days, duties and people are kept', () => {
  const raw = 'Sure! ' + JSON.stringify({ summary: 'Moved Ben, Ana and Ben away, Cleo 5 h', changes: [
    { kind: 'cell', day: '2027-03-02', duty_id: 'cln', names: ['dev'], why: 'Ben cooks that day' },
    { kind: 'cell', day: '2027-03-02', duty_id: 'cln', names: ['Zed'], why: 'unknown name' },
    { kind: 'cell', day: '2027-04-02', duty_id: 'cln', names: ['Dev'], why: 'not this week' },
    { kind: 'cell', day: '2027-03-02', duty_id: 'nope', names: ['Dev'], why: 'no such duty' },
    { kind: 'away', name: 'ana', starts_on: '2027-03-04', ends_on: '2027-03-04', why: 'excursion' },
    { kind: 'away', name: 'Ben', starts_on: '2027-03-04', why: 'excursion' },
    { kind: 'hours', profile_id: 'p-cleo', hours: 5.2, why: 'asked for less' },
    { kind: 'hours', profile_id: 'p-x', hours: 5, why: 'nobody' },
  ] }) + ' Done.'
  const out = parseVoice(raw, v)!
  assert.equal(out.summary, 'Moved Ben, Ana and Ben away, Cleo 5 h')
  assert.deepEqual(out.changes.map(c => c.kind), ['cell', 'away', 'away', 'hours'])
  assert.deepEqual(out.changes[0], { kind: 'cell', day: '2027-03-02', duty_id: 'cln', names: ['Dev'], why: 'Ben cooks that day' })
  assert.deepEqual(out.changes[1], { kind: 'away', name: 'Ana', starts_on: '2027-03-04', ends_on: '2027-03-04', why: 'excursion' })
  assert.equal((out.changes[2] as { ends_on: string }).ends_on, '2027-03-04')
  assert.equal((out.changes[3] as { hours: number }).hours, 5)
})

test('an unreadable answer is null', () => {
  assert.equal(parseVoice('no json here', v), null)
  assert.equal(parseVoice('{broken', v), null)
})
