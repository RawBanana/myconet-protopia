// Run: cd web && npm test
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { generateKeyPairSync, createVerify } from 'node:crypto'
import { accessFor, assertion, messageFor, readAccount, sendToApp } from './fcm.ts'

const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 })
const account = { project_id: 'demo', client_email: 'sender@demo.example', private_key: privateKey.export({ type: 'pkcs8', format: 'pem' }) as string }
const note = { title: 'Oli in General', body: 'Dinner at 7', url: '/chat?t=general', tag: 'chat-general', badge: 3 }

test('the request for access is signed with the key', async () => {
  const jwt = await assertion(account)
  const [h, b, s] = jwt.split('.')
  assert.ok(createVerify('RSA-SHA256').update(`${h}.${b}`).verify(publicKey, s, 'base64url'))
  assert.equal(JSON.parse(Buffer.from(b, 'base64url').toString()).iss, account.client_email)
})

test('a key that is missing or not a key counts as none', () => {
  assert.equal(readAccount(undefined), null)
  assert.equal(readAccount('not json'), null)
  assert.equal(readAccount('{"project_id":"x"}'), null)
})

test('the message carries the page to open and the number on the icon', () => {
  const m = (messageFor('tok', note) as { message: Record<string, any> }).message
  assert.equal(m.data.url, '/chat?t=general')
  assert.equal(m.apns.payload.aps.badge, 3)
  assert.equal(m.android.notification.notification_count, 3)
  const none = (messageFor('tok', { ...note, badge: undefined }) as { message: Record<string, any> }).message
  assert.ok(!('badge' in none.apns.payload.aps))
})

test('only a phone Google no longer knows is forgotten; access is asked for once', async t => {
  let asked = 0, answer = { status: 200, body: '{}' }
  t.mock.method(globalThis, 'fetch', async (url: string) => {
    if (String(url).includes('oauth2')) { asked++; return new Response('{"access_token":"a","expires_in":3600}') }
    return new Response(answer.body, { status: answer.status })
  })
  t.mock.method(console, 'warn', () => {})
  await accessFor(account)
  assert.equal(await sendToApp('fcm:tok', note, account), 'sent')
  answer = { status: 404, body: '{"error":{"details":[{"errorCode":"UNREGISTERED"}]}}' }
  assert.equal(await sendToApp('fcm:tok', note, account), 'gone')
  answer = { status: 404, body: '{"error":{"status":"NOT_FOUND","message":"project"}}' }
  assert.equal(await sendToApp('fcm:tok', note, account), 'failed')
  assert.equal(await sendToApp('fcm:tok', note, null), 'failed')
  assert.equal(asked, 1)
})
