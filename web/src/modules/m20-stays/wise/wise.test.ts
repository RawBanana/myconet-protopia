// Run: cd web && npm test. Made-up people and amounts only
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { clear, likely, type Came, type MatchStay } from './match.ts'
import { readActivities, readAmountText, readEvent, readStatement, senderWords, signedByWise, WISE_PUBLIC_KEY } from './parse.ts'

const stay = (p: Partial<MatchStay>): MatchStay => ({ id: 'a', ref: 'STAY-1001', stage: 'confirmed', currency: 'USD', total: 900, deposit: 400, owed: 900, paid: 0, check_in: '2027-03-01', check_out: '2027-03-20', people: [{ first_name: 'Mango', last_name: 'Peel' }], payments: [], senders: [], ...p })
const came = (p: Partial<Came>): Came => ({ amount: 400, currency: 'USD', sender: 'Mango Peel', reference: null, at: '2027-02-10T15:00:00Z', ...p })
const lime = stay({ id: 'b', ref: 'STAY-1002', people: [{ first_name: 'Lime', last_name: 'Zest' }], total: 600, deposit: 300, owed: 600 })
const who = (c: Partial<Came>, stays = [stay({}), lime]) => { const r = clear(stays, came(c), 'STAY'); return r ? `${r.stay.id} ${r.how}` : null }

test('a name with an amount that fits is clear', () => {
  assert.equal(who({}), 'a name')
  assert.equal(who({ amount: 900 }), 'a name')
  assert.equal(who({ sender: 'PEEL, MÁNGO J' }), 'a name')
  assert.equal(who({ amount: 500 }), null)
  assert.equal(who({ amount: 1200 }), null)
  assert.equal(who({ sender: 'Mango Tree' }), null)
  assert.equal(who({ currency: 'EUR' }), null)
  assert.equal(who({ amount: 500 }, [stay({ paid: 400, owed: 500 })]), 'a name')
  // The deposit is paid: the same amount again isn't what is still to pay
  assert.equal(who({ amount: 400 }, [stay({ paid: 400, owed: 500 })]), null)
})

test('two that fit are not clear', () => {
  assert.equal(who({}, [stay({}), stay({ id: 'c', ref: 'STAY-1003' })]), null)
  assert.equal(who({}, [stay({}), stay({ id: 'c', ref: 'STAY-1003', deposit: 100, total: 300, owed: 300 })]), 'a name')
})

test('a booking code takes any part of what is owed, and only its own stay', () => {
  assert.equal(who({ amount: 123, sender: 'Someone Else', reference: 'stay 1002' }), 'b code')
  assert.equal(who({ amount: 300, reference: 'STAY-1002' }), 'b code')
  assert.equal(who({ amount: 700, reference: 'STAY-1002' }), null)
  assert.equal(who({ reference: 'STAY-9999' }), null)
  assert.equal(who({ amount: 50, reference: 'STAY-1001' }, [stay({ total: null, deposit: null, owed: null })]), 'a code')
  // A total nobody confirmed: a person looks
  assert.equal(who({ amount: 50, reference: 'STAY-1001' }, [stay({ owed: null })]), null)
  assert.equal(who({ reference: 'STAY-1001' }, [stay({ stage: 'not_coming' })]), null)
  assert.equal(who({ reference: 'STAY-1001' }, [stay({ stage: 'talking' })]), null)
})

test('who it is for counts before who sent it', () => {
  assert.equal(who({ amount: 300, reference: 'for Lime Zest' }), 'b name')
  assert.equal(who({ amount: 400, reference: 'for Lime Zest' }), null)
})

test('a sender someone matched before', () => {
  const known = [stay({ senders: ['grandma orchard'] }), lime]
  assert.equal(who({ sender: 'ORCHARD Grandma', amount: 250 }, known), 'a sender')
  assert.equal(who({ sender: 'ORCHARD Grandma', amount: 950 }, known), null)
  assert.equal(who({ sender: 'Grandma Orchard', amount: 250 }, [stay({ senders: ['grandma orchard'] }), { ...lime, senders: ['grandma orchard'] }]), null)
})

test('money written down by hand is the same money', () => {
  const pay = { amount: 250, currency: 'USD', method: 'wise', checked: true, claimed: false, seen: false, on: '2027-02-08' }, by = (p: object) => who({ amount: 250 }, [stay({ paid: 250, owed: 650, payments: [{ ...pay, ...p }] })])
  assert.equal(by({}), 'a name')
  assert.equal(by({ method: 'cash' }), null)
  assert.equal(by({ on: '2027-01-02' }), null)
  assert.equal(by({ seen: true }), null)
  assert.equal(who({ amount: 250 }, [stay({ payments: [{ ...pay, checked: false, claimed: true }] })]), 'a name')
})

test('the list puts the likeliest first', () => {
  const l = likely([lime, stay({})], came({ amount: 10, sender: 'Lime Zest', reference: 'STAY-1001' }), 'STAY')
  assert.deepEqual(l.map(x => x.stay.id), ['a', 'b'])
})

const head = (type: string, data: object) => ({ schema_version: '4.0.0', event_type: type, subscription_id: 's', sent_at: '2027-02-10T15:00:01Z', data })
const payIn = (state: string) => head('account-details-payment#state-change', { resource: { id: 1, profile_id: 77, type: 'balance-account' }, transfer: { id: 36454, type: 'credit', amount: 400, currency: 'USD' }, sender: { name: 'Mango Peel', account_number: '1' }, current_state: state, occurred_at: '2027-02-10T15:00:00Z' })

test('what the webhook says', () => {
  const e = readEvent(payIn('COMPLETED'))
  assert.equal(e.profile, 77)
  assert.deepEqual([e.fact?.source, e.fact?.id, e.fact?.amount, e.fact?.currency, e.fact?.sender, e.fact?.returned], ['webhook', '36454', 400, 'USD', 'Mango Peel', false])
  assert.equal(readEvent(payIn('PROCESSING')).fact, null)
  assert.equal(readEvent(payIn('REFUNDED')).fact?.returned, true)
  const bal = (p: object) => readEvent(head('balances#update', { resource: { id: 2, profile_id: 77 }, amount: 70, currency: 'GBP', transaction_type: 'credit', channel_name: 'TRANSFER', transfer_reference: 'BNK-1234567', occurred_at: '2027-02-10T15:00:00Z', ...p })).fact
  assert.deepEqual([bal({})?.source, bal({})?.id, bal({})?.sender], ['balance', 'BNK-1234567', null])
  assert.equal(bal({ transaction_type: 'debit' }), null)
  assert.equal(bal({ channel_name: 'CONVERSION' }), null)
  assert.equal(readEvent(head('transfers#state-change', { resource: { profile_id: 77 } })).fact, null)
  for (const x of [null, 5, 'x', [], {}, { data: null }]) assert.deepEqual(readEvent(x), { profile: null, fact: null })
})

test('only what Wise signed', async () => {
  const k = await crypto.subtle.generateKey({ name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' }, true, ['sign', 'verify'])
  const b64 = (b: ArrayBuffer) => Buffer.from(b).toString('base64'), body = JSON.stringify(payIn('COMPLETED'))
  const pem = `-----BEGIN PUBLIC KEY-----\n${b64(await crypto.subtle.exportKey('spki', k.publicKey))}\n-----END PUBLIC KEY-----`, sig = b64(await crypto.subtle.sign('RSASSA-PKCS1-v1_5', k.privateKey, new TextEncoder().encode(body)))
  assert.equal(await signedByWise(body, sig, pem), true)
  assert.equal(await signedByWise(body.replace('400', '900'), sig, pem), false)
  assert.equal(await signedByWise(body, sig), false)
  assert.equal(await signedByWise(body, null, pem), false)
  assert.equal(await signedByWise(body, '%%%', pem), false)
  // The real key reads as a key
  await crypto.subtle.importKey('spki', Buffer.from(WISE_PUBLIC_KEY.replace(/-----[^-]+-----|\s/g, ''), 'base64'), { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify'])
})

test('the statement: what others sent in', () => {
  const t = (p: object, d: object = {}) => ({ type: 'CREDIT', date: '2027-02-10T15:00:00Z', amount: { value: 400, currency: 'USD' }, referenceNumber: 'TRANSFER-36454', details: { type: 'DEPOSIT', senderName: 'MANGO PEEL', paymentReference: 'STAY-1001', ...d }, ...p })
  const f = readStatement({ transactions: [t({}), t({ type: 'DEBIT' }), t({}, { type: 'CONVERSION' }), t({ amount: { value: -4, currency: 'USD' } })] })
  assert.equal(f.length, 1)
  assert.deepEqual([f[0].id, f[0].sender, f[0].reference], ['TRANSFER-36454', 'MANGO PEEL', 'STAY-1001'])
  assert.deepEqual(readStatement({}), [])
})

test('the activity list: what is not clearly coming in never makes a payment', () => {
  const a = (p: object) => readActivities({ activities: [{ id: 'x', type: 'TRANSFER', resource: { type: 'TRANSFER', id: '36454' }, title: '<strong>Mango Peel</strong>', primaryAmount: '<positive>+ 1,400.50 USD</positive>', status: 'COMPLETED', createdOn: '2027-02-10T15:00:00Z', ...p }] })[0]
  assert.deepEqual([a({}).sender, a({}).amount, a({}).onlyFill], ['Mango Peel', 1400.5, false])
  assert.equal(a({ primaryAmount: '400 USD' }).onlyFill, true)
  assert.equal(a({ primaryAmount: '- 400 USD' }), undefined)
  assert.equal(a({ type: 'CARD_PAYMENT' }), undefined)
  assert.equal(a({ status: 'IN_PROGRESS' }), undefined)
  assert.equal(readAmountText('many USD'), null)
})

test('a name in any order, with accents, is one sender', () => assert.equal(senderWords('Peel, Mángo'), senderWords('MANGO PEEL')))
