import { test } from 'node:test'
import assert from 'node:assert/strict'
import { audioType, cleanJpeg, clock, range, wave } from './files.ts'

const text = (s: string) => [...s].map(c => c.charCodeAt(0))
const part = (kind: number, ...body: number[]) => [0xff, kind, (body.length + 2) >> 8, (body.length + 2) & 255, ...body]
const size = part(0xc0, 8, 0, 90, 0, 120, 3, 1, 0x22, 0, 2, 0x11, 1, 3, 0x11, 1)
const scan = [...part(0xda, 3, 1, 0, 2, 0x11, 3, 0x11, 0, 0x3f, 0), 1, 2, 0xff, 0, 3]

test('a photo keeps its picture and colours, and nothing about where it was taken', () => {
  const b = new Uint8Array([0xff, 0xd8, ...part(0xe0, ...text('JFIF')), ...part(0xe1, ...text('Exif\0\0GPS 1.0 2.0')), ...part(0xe2, ...text('ICC_PROFILE')),
    ...part(0xed, ...text('Photoshop')), ...part(0xfe, ...text('a comment')), ...size, ...scan, 0xff, 0xd9, ...text('a film behind it')])
  const got = cleanJpeg(b)!
  const words = String.fromCharCode(...got.bytes)
  assert.deepEqual([got.w, got.h], [120, 90])
  assert.ok(/JFIF/.test(words) && /ICC_PROFILE/.test(words))
  assert.ok(!/GPS|Photoshop|comment|film/.test(words))
  assert.deepEqual([...got.bytes.slice(-2)], [0xff, 0xd9])
  assert.deepEqual(cleanJpeg(got.bytes)!.bytes, got.bytes)
})
test('what isn’t a whole JPEG is refused', () => {
  assert.equal(cleanJpeg(new Uint8Array(text('<svg onload=x>'))), null)
  assert.equal(cleanJpeg(new Uint8Array([0xff, 0xd8, 0xff, 0xe1, 0xff, 0xff, 1])), null)
  assert.equal(cleanJpeg(new Uint8Array([0xff, 0xd8, ...scan])), null)
  assert.equal(cleanJpeg(new Uint8Array()), null)
})
test('a sound is known by its first bytes', () => {
  assert.equal(audioType(new Uint8Array([0, 0, 0, 28, ...text('ftypiso5')])), 'audio/mp4')
  assert.equal(audioType(new Uint8Array([0x1a, 0x45, 0xdf, 0xa3, 1])), 'audio/webm')
  assert.equal(audioType(new Uint8Array(text('OggS'))), 'audio/ogg')
  assert.equal(audioType(new Uint8Array(text('<html>'))), null)
})
test('bars, times and parts of a file', () => {
  assert.equal(wave([]), '')
  assert.equal(wave([0, 0.5, 1]), '059')
  assert.match(wave(Array.from({ length: 3000 }, (_, i) => i / 3000)), /^\d{40}$/)
  assert.equal(clock(65.9), '1:05')
  assert.equal(range('bytes=0-1'), 'bytes=0-1')
  assert.equal(range('bytes=0-1, 5-6'), null)
})
