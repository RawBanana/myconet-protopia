// Run: cd web && npm test
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { aging, alerts, balances, failReason, kpis, matchFailures, placeKeys, stayFor, toCsv, weekly, matches, type FailedMsg, type StayLite } from './ops.ts'
import type { LaundryRequest } from './parse.ts'

const NOW = Date.parse('2026-12-23T18:00:00Z')
const H = 3_600_000, D = 24 * H
const iso = (t: number) => new Date(t).toISOString()

const req = (o: Partial<LaundryRequest>): LaundryRequest => ({
  id: o.id ?? Math.random().toString(36).slice(2), room: 'R4', room_key: '4', profile_id: null, contact_phone: null, contact_name: null,
  source: 'whatsapp', note: null, status: 'requested', weight_kg: null, price_per_kg: null, amount: null, currency: 'USD',
  requested_at: iso(NOW - 2 * H), weighed_at: null, notified_at: null, notify_error: null, paid_at: null, paid_note: null,
  updated_at: iso(NOW - 2 * H), ...o,
})

const stay = (o: Partial<StayLite>): StayLite => ({
  id: 's1', name: 'Ava', place: 'R4', keys: placeKeys('Private Room 4', 'R4'), check_in: '2026-12-01', check_out: '2027-01-10',
  stage: 'on_site', phone: '50611112222', profile_ids: ['p1'], ...o,
})

test('a place answers to its code, its name and, for private rooms, its number', () => {
  assert.deepEqual(placeKeys('Private Room 4', 'R4').sort(), ['4', 'r4'])
  assert.deepEqual(placeKeys('Female dorm – bed 3', 'D1-3').sort(), ['d1 3', 'female dorm bed 3'])
})

test('a request finds its stay: its own link, the person, or who was in that room that day', () => {
  const s = [stay({}), stay({ id: 's2', name: 'Ben', keys: placeKeys('Glass house 1', 'GH1'), place: 'GH1', profile_ids: ['p2'], phone: null })]
  assert.equal(stayFor(req({ stay_id: 's2' }), s)?.name, 'Ben')
  assert.equal(stayFor(req({ room_key: 'zzz', profile_id: 'p1' }), s)?.name, 'Ava')
  assert.equal(stayFor(req({ room_key: 'gh1' }), s)?.name, 'Ben')
  assert.equal(stayFor(req({ room_key: '4', requested_at: '2026-11-20T10:00:00Z' }), s), null)
  // Two in one room: the phone decides
  const shared = [stay({}), stay({ id: 's3', name: 'Cleo', phone: '50633334444', profile_ids: [] })]
  assert.equal(stayFor(req({ contact_phone: '50633334444' }), shared)?.name, 'Cleo')
  assert.equal(stayFor(req({}), shared), null)
})

test('the numbers at the top', () => {
  const rows = [
    req({ status: 'requested' }),
    req({ status: 'out', collected_at: iso(NOW - 3 * D) }),
    req({ status: 'out', collected_at: iso(NOW - H) }),
    req({ status: 'owed', amount: 16, weight_kg: 3.2, weighed_at: iso(NOW - 9 * D), requested_at: iso(NOW - 10 * D) }),
    req({ status: 'owed', amount: 10, weight_kg: 2, weighed_at: iso(NOW - D), requested_at: iso(NOW - D - 20 * H), bags: 2 }),
    req({ status: 'paid', amount: 5, weight_kg: 1, weighed_at: iso(NOW - 2 * D), paid_at: iso(NOW - D), requested_at: iso(NOW - 2 * D - 10 * H) }),
    req({ status: 'billed', amount: 7.5, weight_kg: 1.5, weighed_at: iso(NOW - 3 * D), updated_at: iso(NOW - 3 * D) }),
    req({ status: 'cancelled', amount: 99 }),
  ]
  const k = kpis(rows, [], NOW)
  assert.equal(k.toCollect, 1)
  assert.equal(k.out, 2)
  assert.equal(k.outLate, 1)
  assert.equal(k.owedCount, 2)
  assert.equal(k.owed, 26)
  assert.equal(k.owedOld, 16)
  assert.equal(k.paidWeek, 5)
  assert.equal(k.billedMonth, 7.5)
  assert.equal(k.kgWeek, 4.5)
  assert.equal(k.bagsWeek, 4)
  // Turnarounds 24h, 20h, 10h, and the billed one's (requested 2h before now, weighed 3 days ago: 0)
  assert.equal(k.turnaround, 15)
})

test('balances group by guest, most owed first, and flag who leaves soon', () => {
  const s = [stay({ check_out: '2026-12-24' })]
  const rows = [
    req({ status: 'owed', amount: 16, weighed_at: iso(NOW - 4 * D) }),
    req({ status: 'paid', amount: 5, paid_at: iso(NOW - D) }),
    req({ status: 'owed', amount: 3, room: 'Bamboo house', room_key: 'bamboo house', contact_phone: '50699990000' }),
  ]
  const b = balances(rows, s, NOW)
  assert.equal(b[0].name, 'Ava')
  assert.equal(b[0].owed, 16)
  assert.equal(b[0].paid, 5)
  assert.equal(b[0].oldestOwedDays, 4)
  assert.equal(b[1].name, '+50699990000')
  const a = alerts(rows, s, n => `$${n}`, NOW)
  assert.equal(a[0].tone, 'bad')
  assert.match(a[0].text, /Ava \(R4\) leaves 2026-12-24 and owes \$16/)
  assert.equal(kpis(rows, s, NOW).leavingOwed, 16)
  assert.equal(kpis(rows, s, NOW).leavingIds.length, 1)
})

test('owed money by age, and weeks of kilos and money', () => {
  const rows = [
    req({ status: 'owed', amount: 10, weighed_at: iso(NOW - D) }),
    req({ status: 'owed', amount: 20, weighed_at: iso(NOW - 5 * D) }),
    req({ status: 'owed', amount: 30, weighed_at: iso(NOW - 20 * D) }),
  ]
  assert.deepEqual(aging(rows, NOW).map(b => b.amount), [10, 20, 0, 30])
  const w = weekly([req({ status: 'paid', weight_kg: 2, amount: 10, weighed_at: iso(NOW - D), paid_at: iso(NOW - H) })], 2, NOW)
  assert.equal(w.length, 2)
  assert.deepEqual(w[1], { week: '2026-12-21', kg: 2, charged: 10, paid: 10, bags: 1 })
})

test('search and CSV', () => {
  const s = [stay({})]
  assert.equal(matches(req({}), s[0], 'ava r4'), true)
  assert.equal(matches(req({}), s[0], 'ben'), false)
  const csv = toCsv([req({ note: 'two bags, "delicate"' })], s)
  assert.match(csv.split('\n')[1], /,R4,Ava,/)
  assert.match(csv, /"two bags, ""delicate"""/)
})

test('failed WhatsApp: staff alert by its reference, guest message by number, reasons in plain words', () => {
  const metaErr = { body: JSON.stringify({ error: { message: '(#132001) Template name does not exist in the translation', code: 132001, error_data: { details: 'template name (protopia_laundry_new) does not exist in es' } } }), http_status: 404 }
  assert.equal(failReason(metaErr, 'protopia_laundry_new'), 'The WhatsApp template “protopia_laundry_new” isn\'t approved in “es” at Meta')
  assert.equal(failReason('boom', null), 'boom')
  const a = req({ id: 'a', status: 'requested', requested_at: '2026-12-24T16:50:00Z', contact_phone: '4915700000001', room: 'Private Room 4' })
  const b = req({ id: 'b', status: 'owed', requested_at: '2026-12-20T10:00:00Z', weighed_at: '2026-12-20T20:00:00Z', weight_kg: 2, amount: 10, contact_phone: '+50600000002', room: 'R6' })
  const msgs: FailedMsg[] = [
    { client_ref: 'ref-a', contact_phone: '50600001022', created_at: '2026-12-24T16:50:16Z', failed_at: '2026-12-24T16:50:17Z', template_name: 'protopia_laundry_new', error: metaErr },
    { client_ref: 'other', contact_phone: '50600000002', created_at: '2026-12-21T09:00:00Z', failed_at: null, template_name: null, error: 'boom' },
    { client_ref: 'x', contact_phone: '1111', created_at: '2026-12-21T09:00:00Z', failed_at: null, template_name: null, error: 'boom' },
  ]
  const f = matchFailures([a, b], msgs, new Map([['ref-a', 'a']]))
  assert.deepEqual(f.map(x => [x.request_id, x.to]), [['a', 'laundry person'], ['b', 'guest']])
  const al = alerts([a, b], [], n => `$${n}`, Date.parse('2026-12-24T19:00:00Z'), f)
  assert.ok(al[0].text.startsWith("The laundry person wasn't told about 1 bag on WhatsApp (Private Room 4)."))
  assert.equal(al[0].tone, 'bad')
  assert.ok(al.some(x => x.text.startsWith("1 guest didn't get our WhatsApp")))
})
