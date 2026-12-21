// Run: cd web && npm test (node --test; Node reads TypeScript itself)
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createHmac } from 'node:crypto'
import { parseAddress, replySubject, baseSubject, splitQuoted, htmlToText, bodyOf, referencesFor, quoteBelow, textToHtml, verifySvix } from './email-parse.ts'

test('addresses with and without a display name', () => {
  assert.deepEqual(parseAddress('Ana Ruiz <Ana@Example.com>'), { name: 'Ana Ruiz', email: 'ana@example.com' })
  assert.deepEqual(parseAddress('"Ruiz, Ana" <ana@example.com>'), { name: 'Ruiz, Ana', email: 'ana@example.com' })
  assert.deepEqual(parseAddress('ana@example.com'), { name: null, email: 'ana@example.com' })
  assert.equal(parseAddress('not an address'), null)
  assert.equal(parseAddress(null), null)
})

test('reply subjects keep one Re:', () => {
  assert.equal(replySubject('Booking in January'), 'Re: Booking in January')
  assert.equal(replySubject('RE: Booking'), 'RE: Booking')
  assert.equal(replySubject(''), 'Re: your message')
  assert.equal(baseSubject('Re: Fwd: RE: Booking'), 'Booking')
})

test('quoted earlier messages fold away', () => {
  const gmail = 'Yes, the 5th works!\n\nOn Mon, 21 Dec 2026 at 10:00, Protopia <info@protopia.community> wrote:\n> Would the 5th work?\n'
  assert.deepEqual(splitQuoted(gmail), { main: 'Yes, the 5th works!', quoted: 'On Mon, 21 Dec 2026 at 10:00, Protopia <info@protopia.community> wrote:\n> Would the 5th work?' })
  const wrapped = 'Thanks\n\nOn Mon, 21 Dec 2026 at 10:00, Protopia\n<info@protopia.community> wrote:\n> Hi'
  assert.equal(splitQuoted(wrapped).main, 'Thanks')
  const outlook = 'See below\n\nFrom: Protopia <info@protopia.community>\nSent: Monday\nTo: Ana\nSubject: Hi\n\nHello'
  assert.equal(splitQuoted(outlook).main, 'See below')
  const spanish = 'Perfecto\n\nEl lun, 21 dic 2026 a las 10:00, Protopia escribió:\n> Hola'
  assert.equal(splitQuoted(spanish).main, 'Perfecto')
  assert.deepEqual(splitQuoted('Just text\nwith > inside'), { main: 'Just text\nwith > inside', quoted: '' })
  // A message that is only a quote stays whole
  assert.equal(splitQuoted('> all quoted').main, '> all quoted')
})

test('HTML-only emails read as text, never as HTML', () => {
  const html = '<html><head><style>p{}</style></head><body><p>Hi&nbsp;there</p><p>See <a href="https://x.org/a">our page</a><br>Thanks &amp; bye</p><script>alert(1)</script></body></html>'
  assert.equal(htmlToText(html), 'Hi there\nSee our page (https://x.org/a)\nThanks & bye')
  assert.equal(bodyOf({ body_text: '  ', body_html: '<b>Hello</b>' }), 'Hello')
  assert.equal(bodyOf({ body_text: 'Plain', body_html: '<b>Hello</b>' }), 'Plain')
})

test('replies thread with References and quote the earlier email', () => {
  assert.equal(referencesFor({ message_id: '<b@x>', references: '<a@x>' }), '<a@x> <b@x>')
  assert.equal(referencesFor({ message_id: '<b@x>', references: null }), '<b@x>')
  assert.equal(referencesFor(null), null)
  const q = quoteBelow('Sure!', { from: 'Ana <ana@example.com>', when: '21 Dec 2026', body: 'Can I come?\n\nOn Sun… wrote:\n> old' })
  assert.equal(q, 'Sure!\n\nOn 21 Dec 2026, Ana <ana@example.com> wrote:\n> Can I come?\n')
  const html = textToHtml('Hi <you>\nhttps://protopia.community/book.\n> old line')
  assert.match(html, /Hi &lt;you&gt;<br>/)
  assert.match(html, /<a href="https:\/\/protopia.community\/book">https:\/\/protopia.community\/book<\/a>\.<br>/)
  assert.match(html, /<blockquote[^>]*>old line<\/blockquote>/)
})

test('the webhook signature: right secret and fresh only', async () => {
  const key = Buffer.from('0123456789abcdef0123456789abcdef')
  const secret = `whsec_${key.toString('base64')}`
  const body = '{"type":"email.received","data":{"email_id":"e1"}}'
  const ts = '1766340000'
  const sig = createHmac('sha256', key).update(`msg_1.${ts}.${body}`).digest('base64')
  const now = Number(ts) * 1000 + 10_000
  assert.equal(await verifySvix(secret, { id: 'msg_1', timestamp: ts, signature: `v1,${sig}` }, body, now), true)
  assert.equal(await verifySvix(secret, { id: 'msg_1', timestamp: ts, signature: `v1,bad v1,${sig}` }, body, now), true)
  assert.equal(await verifySvix(secret, { id: 'msg_1', timestamp: ts, signature: `v1,${sig}` }, body + ' ', now), false)
  assert.equal(await verifySvix(secret, { id: 'msg_2', timestamp: ts, signature: `v1,${sig}` }, body, now), false)
  assert.equal(await verifySvix(secret, { id: 'msg_1', timestamp: ts, signature: `v1,${sig}` }, body, now + 600_000), false)
  assert.equal(await verifySvix('', { id: 'msg_1', timestamp: ts, signature: `v1,${sig}` }, body, now), false)
  assert.equal(await verifySvix(secret, { id: 'msg_1', timestamp: ts, signature: null }, body, now), false)
})
