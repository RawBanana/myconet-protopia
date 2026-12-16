// Run: cd web && npm test (node --test; Node reads TypeScript itself)
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { roomKey, roomLabel, mentionsLaundry, findRoom, parseWeighings, answerTo, amountFor, fmtMoney, words, phoneDigits } from './parse.ts'

const ROOMS = ['Private Room 1', 'Private Room 4', 'Private Room 9', 'Glass house 1', 'Glass house 2', 'Bamboo house', 'Male dorm – bed 3', 'Female dorm – bed 10']

test('rooms are matched without filler words, case or accents', () => {
  assert.equal(roomKey('Private Room 4'), '4')
  assert.equal(roomKey('room #4'), '4')
  assert.equal(roomKey('Habitación 4'), '4')
  assert.equal(roomKey('Male dorm – bed 3'), 'male dorm bed 3')
  assert.equal(roomKey('Glass House 1.'), 'glass house 1')
  assert.equal(roomLabel('4'), 'Room 4')
  assert.equal(roomLabel('  Glass  house 1 '), 'Glass house 1')
  assert.equal(phoneDigits('+506 8888-7777'), '50688887777')
})

test('a laundry request names its room', () => {
  assert.equal(mentionsLaundry('Hey, I’ve submitted laundry for room 4'), true)
  assert.equal(mentionsLaundry('Lavandería cuarto 2 por favor'), true)
  assert.equal(mentionsLaundry('What time is dinner?'), false)
  assert.equal(findRoom('Hey, I’ve submitted laundry for room 4', ROOMS), 'Private Room 4')
  assert.equal(findRoom('laundry 2 bags, room 9', ROOMS), 'Private Room 9')
  assert.equal(findRoom('laundry for glass house 2 please', ROOMS), 'Glass house 2')
  assert.equal(findRoom('laundry male dorm bed 3', ROOMS), 'Male dorm – bed 3')
  assert.equal(findRoom('laundry #7', ROOMS), 'Room 7')
  assert.equal(findRoom('laundry 4', ROOMS), 'Private Room 4')
  assert.equal(findRoom('I have laundry', ROOMS), null)
  assert.equal(findRoom('laundry 2 bags 3 shirts', ROOMS), null)
})

test('the laundry person’s message gives a room and a weight per line', () => {
  const { weighings, unread } = parseWeighings('Room 4 3.2kg\n4 - 3,5 kilos\nGlass house 1: 2.5\nroom 9 1.75\nBamboo house 2 kg\nhello', ROOMS)
  assert.deepEqual(weighings.map(w => [w.room, w.weightKg]), [
    ['Private Room 4', 3.2], ['Private Room 4', 3.5], ['Glass house 1', 2.5], ['Private Room 9', 1.75], ['Bamboo house', 2],
  ])
  assert.deepEqual(unread.map(u => u.line), ['hello'])
  assert.deepEqual(parseWeighings('Room 4', ROOMS).weighings, [])
  assert.deepEqual(parseWeighings('room 4 0kg', ROOMS).weighings, [])
})

test('the price is the weight times the price per kilo', () => {
  assert.equal(amountFor(3.2, 5), 16)
  assert.equal(amountFor(1.75, 5), 8.75)
  assert.equal(fmtMoney(16), '$16')
  assert.equal(fmtMoney(8.75), '$8.75')
})

test('“on its way” gives the weight, price and link, or says the link will follow', () => {
  const s = { price_per_kg: 5, currency: 'USD', payment_link: '' }
  assert.match(words.ready('Private Room 4', 3.2, 16, s), /3\.2 kg, so it's \$16 \(\$5 per kilo\)\. We’ll send you the payment link shortly\./)
  assert.match(words.ready('Private Room 4', 3.2, 16, { ...s, payment_link: 'https://pay.example/x' }), /pay with this link: https:\/\/pay\.example\/x$/)
  assert.deepEqual(words.readyParams('Private Room 4', 3.2, 16, s), ['Private Room 4', '3.2 kg', '$16', 'to follow'])
})

test('half a line gives what it has, so the number can ask for the rest', () => {
  const { weighings, unread } = parseWeighings('room 4\n3.2kg\nGlass house 2\nhello', ROOMS)
  assert.deepEqual(weighings, [])
  assert.deepEqual(unread.map(u => [u.room ?? null, u.weightKg ?? null]), [['Private Room 4', null], [null, 3.2], ['Glass house 2', null], [null, null]])
})

test('the laundry person’s answer to one question completes the weighing', () => {
  assert.deepEqual(answerTo(words.askWeight('Private Room 4'), '3,2', ROOMS), { room: 'Private Room 4', weightKg: 3.2, line: '3,2' })
  assert.deepEqual(answerTo(words.askWeight('Private Room 4'), '3.2 kilos', ROOMS)?.weightKg, 3.2)
  assert.deepEqual(answerTo(words.askRoomFor(3.2), 'room 9', ROOMS), { room: 'Private Room 9', weightKg: 3.2, line: 'room 9' })
  assert.equal(answerTo(words.askRoomFor(3.2), 'not sure', ROOMS), null)
  // Two questions at once: an answer can't tell which it is for
  assert.equal(answerTo(`${words.askWeight('Private Room 4')}\n${words.askRoomFor(2)}`, '3', ROOMS), null)
})

test('every message reads as full sentences', () => {
  const s = { price_per_kg: 5, currency: 'USD', payment_link: '' }
  assert.equal(words.received('Private Room 4', s), "Got it! Laundry for Private Room 4 is logged. It's $5 per kilo. We'll message you when it's washed and weighed.")
  assert.equal(words.alreadyOpen('Private Room 4'), "Laundry for Private Room 4 is already logged. We'll message you when it's washed and weighed.")
  assert.match(words.ready('Private Room 4', 3.2, 16, s), /^Hi! Your laundry for Private Room 4 is washed and on its way\. It weighed 3\.2 kg/)
})
