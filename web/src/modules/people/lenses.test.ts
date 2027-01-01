import { test } from 'node:test'
import assert from 'node:assert/strict'
import { inOrder, LENSES, lensesFor, matches, ownerOf, staleStay, whereOf, whereToday, type BoardPerson } from './lenses.ts'

const T = '2026-12-23'
const P = (o: Partial<BoardPerson> = {}): BoardPerson => ({
  id: 'x', profileId: 'x', username: null, name: 'Ana', avatar: null, where: 'here', status: null, away: false, back: null, type: null, bed: null, from: null, to: null,
  ongoing: false, stayId: 's', stays: 1, children: 0, circles: [], food: null, duties: null, rota: null, off: null, laundry: null, money: null, contact: null, next: null, nextOn: null, ...o,
})
const ask = (lens: string, q: string) => LENSES.find(l => l.key === lens)!.questions.find(x => x.key === q)!

test('where: the team’s word, then the dates', () => {
  const s = (stage: string, checkIn: string | null, checkOut: string | null) => ({ stage, checkIn, checkOut })
  assert.equal(whereOf(null, 'on_site', T), 'here')
  assert.equal(whereOf(null, null, T), 'none')
  assert.equal(whereOf(s('fully_paid', '2026-12-20', '2026-12-30'), null, T), 'here')
  assert.equal(whereOf(s('fully_paid', '2026-12-20', '2026-12-30'), 'away', T), 'none')
  assert.equal(whereOf(s('fully_paid', '2026-12-28', '2026-12-30'), null, T), 'coming')
  assert.equal(whereOf(s('on_site', '2026-12-01', '2026-12-20'), null, T), 'here')
  assert.equal(whereOf(s('fully_paid', '2026-12-01', T), null, T), 'left')
  assert.equal(whereOf(s('new', '2026-12-20', '2026-12-30'), null, T), 'asking')
  assert.equal(whereOf(s('not_coming', '2026-12-20', '2026-12-30'), null, T), 'none')
})

test('away today: not here, whatever the stay says; only the schedule’s word counts', () => {
  assert.equal(whereToday('here', { here: false }), 'away')
  assert.equal(whereToday('here', { here: true }), 'here')
  assert.equal(whereToday('here', undefined), 'here')
  assert.equal(whereToday('coming', { here: false }), 'coming')
  const away = P({ where: 'away', back: '2026-12-28' })
  assert.deepEqual(['here', 'eating', 'free'].map((q, i) => ask(['hosting', 'kitchen', 'schedule'][i], q).who(away, T)), [false, false, false])
})

test('kitchen: children eat, people away don’t', () => {
  const q = ask('kitchen', 'eating')
  const list = [P({ children: 2 }), P({ off: { kind: 'away', from: '2026-12-22', to: T } }), P({ off: { kind: 'off', from: T, to: T } }), P({ where: 'coming' })].filter(p => q.who(p, T))
  assert.equal(list.length, 2)
  assert.equal(q.value!(list), '4')
  const food = (allergies: string | null) => ({ answered: true, diet: [], other: null, allergies })
  assert.equal(ask('kitchen', 'allergy').who(P({ food: food('None') }), T), false)
  assert.equal(ask('kitchen', 'allergy').who(P({ food: food('Peanuts') }), T), true)
})

test('laundry: amounts add up per currency, and leaving soon counts only unpaid', () => {
  const l = (owed: number, currency = 'USD') => ({ waiting: 0, waitingSince: null, owed, currency, last: null })
  const q = ask('laundry', 'owed')
  assert.equal(q.value!([P({ laundry: l(12.5) }), P({ laundry: l(7.5) }), P({ laundry: l(1000, 'CRC') })]), '$20 + CRC\u00a01,000')
  assert.equal(ask('laundry', 'leavingowed').who(P({ to: '2026-12-25', laundry: l(5) }), T), true)
  assert.equal(ask('laundry', 'leavingowed').who(P({ to: '2026-12-25', ongoing: true, laundry: l(5) }), T), false)
  assert.equal(ask('laundry', 'leavingowed').who(P({ to: '2026-12-25', laundry: l(0) }), T), false)
})

test('a lens without readable data isn’t offered', () => {
  const people = [P({ food: { answered: false, diet: [], other: null, allergies: null } })]
  assert.deepEqual(lensesFor(people, { hosting: true, kitchen: true, money: true }).map(l => l.key), ['kitchen'])
})

test('order: here by who leaves first, ongoing last; then coming', () => {
  const ids = [P({ id: 'c', where: 'coming', from: '2026-12-26' }), P({ id: 'o', ongoing: true, to: '2026-12-24' }), P({ id: 'h', to: '2026-12-29' })].sort(inOrder).map(p => p.id)
  assert.deepEqual(ids, ['h', 'o', 'c'])
})

test('search: every word, phone digits too', () => {
  const p = P({ name: 'Ana Ruiz', bed: 'D1-3', contact: { phone: '+506 8888-7777', email: null, noWhatsapp: false } })
  assert.ok(matches(p, 'ana d1-3'))
  assert.ok(matches(p, '88887777'))
  assert.ok(!matches(p, 'ana gh1'))
})

test('laundry owner: who asked, then phone, then the only person in the room', () => {
  const a = { id: 'a', profileId: 'pa', phone: '50688887777', roomKeys: ['4'], here: true }
  const b = { id: 'b', profileId: null, phone: '', roomKeys: ['5'], here: true }
  const c = { id: 'c', profileId: 'pc', phone: '', roomKeys: ['5'], here: true }
  const r = (o: object) => ({ profile_id: null, contact_phone: null, room_key: null, ...o })
  assert.equal(ownerOf(r({ profile_id: 'pc', room_key: '4' }), [a, b, c])?.id, 'c')
  assert.equal(ownerOf(r({ profile_id: 'gone', room_key: '4' }), [a, b, c]), null)
  assert.equal(ownerOf(r({ contact_phone: '+506 8888 7777' }), [a, b, c])?.id, 'a')
  assert.equal(ownerOf(r({ room_key: '4' }), [a, b, c])?.id, 'a')
  assert.equal(ownerOf(r({ room_key: '5' }), [a, b, c]), null)
})

test('someone the team marked On site after their stay was cancelled is here without that stay', () => {
  assert.equal(staleStay('not_coming'), true)
  assert.equal(staleStay('left'), true)
  assert.equal(staleStay('on_site'), false)
  assert.equal(staleStay('new'), false)
})
