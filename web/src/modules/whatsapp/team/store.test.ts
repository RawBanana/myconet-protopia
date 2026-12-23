import { test } from 'node:test'
import assert from 'node:assert/strict'
import { cleanCommunityLink } from './store.ts'

test('community link: keeps a plain invite link', () => {
  assert.equal(cleanCommunityLink(' https://chat.whatsapp.com/CaBZ3GQpKJ331Xripjg7qJ '), 'https://chat.whatsapp.com/CaBZ3GQpKJ331Xripjg7qJ')
})

test('community link: drops the ?mode=… WhatsApp adds when sharing', () => {
  assert.equal(cleanCommunityLink('https://chat.whatsapp.com/CaBZ3GQpKJ331Xripjg7qJ?mode=gi_t'), 'https://chat.whatsapp.com/CaBZ3GQpKJ331Xripjg7qJ')
})

test('community link: empty clears it', () => {
  assert.equal(cleanCommunityLink(''), null)
})

test('community link: refuses anything that is not a WhatsApp invite', () => {
  assert.throws(() => cleanCommunityLink('https://example.com/join'))
  assert.throws(() => cleanCommunityLink('chat.whatsapp.com/abc'))
})
