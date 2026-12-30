import test from 'node:test'
import assert from 'node:assert/strict'
import { findPrices, priceLines, priceWords, type DriverPrice } from './driver.ts'

const row = (r: Partial<DriverPrice>): DriverPrice => ({ id: 'x', what: 'Airport', kind: 'trip', driver: null, amount: null, currency: null, per: null, note: null, asked_name: null, mine: false, priced_on: null, ...r })

test('prices as words', () => {
  assert.equal(priceWords(row({ amount: 45, currency: 'USD' })), '$45')
  assert.equal(priceWords(row({ amount: 4.5, currency: 'USD' })), '$4.50')
  assert.equal(priceWords(row({ amount: 12500, currency: 'CRC' })), '₡12,500')
  assert.equal(priceWords(row({})), '')
})
test('finding a trip', () => {
  const rows = [row({ what: 'Bus station in Tilarán' }), row({ what: 'Food shop', kind: 'shop', note: 'the big one' })]
  assert.deepEqual(findPrices(rows, 'tilaran BUS').map(r => r.what), ['Bus station in Tilarán'])
  assert.equal(findPrices(rows, 'big shop').length, 1)
  assert.equal(findPrices(rows, ' ').length, 2)
  assert.equal(findPrices(rows, 'beach').length, 0)
})
test('the assistant never gets a guess', () => {
  assert.equal(priceLines([row({}), row({ what: 'Bus', amount: 20, currency: 'USD', per: 'one_way', driver: 'Sam', priced_on: '2027-01-02' })]), '- Airport: price not known yet\n- Bus: $20 one way, Sam, price from 2027-01-02')
})
