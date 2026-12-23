// Run: cd web && npm test (node --test; Node reads TypeScript itself)
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createHmac } from 'node:crypto'
import { verifyMetaSignature, messagesIn } from './instagram-parse.ts'

test("Meta's webhook signature", async () => {
  const body = '{"object":"instagram","entry":[]}'
  const sig = `sha256=${createHmac('sha256', 'app-secret').update(body).digest('hex')}`
  assert.equal(await verifyMetaSignature('app-secret', sig, body), true)
  assert.equal(await verifyMetaSignature('app-secret', sig.toUpperCase().replace('SHA256=', 'sha256='), body), true)
  assert.equal(await verifyMetaSignature('other', sig, body), false)
  assert.equal(await verifyMetaSignature('app-secret', sig, body + ' '), false)
  assert.equal(await verifyMetaSignature('app-secret', null, body), false)
  assert.equal(await verifyMetaSignature('', sig, body), false)
})

test('messages in a delivery: theirs, our echoes, nothing else', () => {
  const payload = {
    object: 'instagram',
    entry: [{ id: '178400', messaging: [
      { sender: { id: '901' }, recipient: { id: '178400' }, timestamp: 1766340000000, message: { mid: 'm1', text: 'Hi! Do you have dorm beds in January?' } },
      { sender: { id: '178400' }, recipient: { id: '901' }, timestamp: 1766340060000, message: { mid: 'm2', text: 'Yes!', is_echo: true } },
      { sender: { id: '901' }, recipient: { id: '178400' }, timestamp: 1766340070000, message: { mid: 'm3', attachments: [{ type: 'image', payload: { url: 'https://cdn/x.jpg' } }] } },
      { sender: { id: '901' }, recipient: { id: '178400' }, timestamp: 1766340080000, read: { mid: 'm2' } },
      { sender: { id: '178400' }, recipient: { id: '178400' }, timestamp: 1766340090000, message: { mid: 'm4', text: 'test', is_self: true } },
    ] }],
  }
  const got = messagesIn(payload)
  assert.equal(got.length, 3)
  assert.deepEqual(got.map(g => [g.contact, g.direction, g.mid, g.echo]), [['901', 'inbound', 'm1', false], ['901', 'outbound', 'm2', true], ['901', 'inbound', 'm3', false]])
  assert.equal(got[0].at, '2025-12-21T18:00:00.000Z')
  assert.deepEqual(got[2].attachments, [{ type: 'image', url: 'https://cdn/x.jpg' }])
  assert.deepEqual(messagesIn({ object: 'page', entry: [] }), [])
  assert.deepEqual(messagesIn(null), [])
})
