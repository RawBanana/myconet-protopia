import { test } from 'node:test'
import assert from 'node:assert/strict'
import { countedAddress, countedReferrer, goodAnalyticsId, saidYes } from './visit-count.ts'

test('only a real measurement id turns counting on', () => {
  assert.equal(goodAnalyticsId('G-ABC1234567'), 'G-ABC1234567')
  for (const bad of ['', 'UA-1-1', "G-1');alert(1)//", null, undefined, 5]) assert.equal(goodAnalyticsId(bad), '')
})

test('nothing is counted without the yes from the website', () => {
  assert.equal(saidYes('?via=website', ''), false)
  assert.equal(saidYes('?_gl=', 'other=yes; x_protopia_count=yes'), false)
  assert.equal(saidYes('?via=website&_gl=1*abc*_ga*MTIz', ''), true)
  assert.equal(saidYes('', 'a=b; protopia_count=yes; c=d'), true)
  assert.equal(saidYes('?_gl=1*abc', 'protopia_count=no'), false)
})

test('the counted address leaves out dates, linker codes, names and anything unknown', () => {
  assert.equal(countedAddress('https://x.test/book?via=website-camping&room=r1&from=2027-01-01&email=a@b.test&_gl=1*a#top'), 'https://x.test/book?via=website-camping&room=r1')
  assert.equal(countedAddress('https://x.test/book?via=member:someone'), 'https://x.test/book?via=member')
  assert.equal(countedAddress('https://x.test/book'), 'https://x.test/book')
})

test('a private link in the page before is never counted', () => {
  assert.equal(countedReferrer('https://x.test/stay/secret-token?a=1'), 'https://x.test/')
  assert.equal(countedReferrer(''), '')
  assert.equal(countedReferrer('nonsense'), '')
})
