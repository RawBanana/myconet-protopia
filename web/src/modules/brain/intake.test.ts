import { test } from 'node:test'
import assert from 'node:assert/strict'
import { deflateRawSync } from 'node:zlib'
import { cuts, forTeam, grounded, isNote, parts, portalWrote, silent, unzip, wav, wordText } from './intake.ts'

test('long text is cut where a paragraph or sentence ends, and nothing is lost', () => {
  assert.deepEqual(parts('  short '), ['short'])
  assert.deepEqual(parts(''), [])
  assert.deepEqual(parts('aaaa bbbb.\n\ncccc', 13), ['aaaa bbbb.', 'cccc'])
  const long = Array.from({ length: 900 }, (_, i) => `word${i}`).join(' ')
  const cut = parts(long, 500)
  assert.ok(cut.every(p => p.length <= 500))
  assert.equal(cut.join(' '), long)
  assert.equal(parts('x'.repeat(25), 10).join(''), 'x'.repeat(25))
})

test('a long recording is cut in a pause', () => {
  const rate = 100, s = new Float32Array(25 * rate).fill(0.5)
  s.fill(0, 7 * rate, 7.4 * rate)
  const c = cuts(s, 10, rate)
  assert.equal(c[0][0], 0)
  assert.ok(c[0][1] >= 7 * rate && c[0][1] <= 7.4 * rate, String(c[0][1]))
  assert.equal(c.at(-1)![1], s.length)
  c.forEach(([a, b], i) => { assert.ok(b - a <= 10 * rate); if (i) assert.equal(a, c[i - 1][1]) })
  assert.deepEqual(cuts(new Float32Array(0), 10, rate), [])
})

test('a WAV file says its own length and rate', () => {
  const v = new DataView(wav(new Float32Array([0, 1, -1, 2])))
  assert.equal(v.byteLength, 52)
  assert.equal(v.getUint32(24, true), 16_000)
  assert.equal(v.getUint32(40, true), 8)
  assert.deepEqual([44, 46, 48, 50].map(i => v.getInt16(i, true)), [0, 32767, -32767, 32767])
  assert.ok(silent(new Float32Array(100)))
  assert.ok(!silent(new Float32Array([0, 0.2])))
})

/** A zip with a packed and an unpacked file, as phones and Word make them */
function zip(files: [string, string, boolean][]): ArrayBuffer {
  const bodies: Buffer[] = [], dir: Buffer[] = []
  let at = 0
  for (const [name, text, pack] of files) {
    const n = Buffer.from(name), raw = Buffer.from(text), d = pack ? deflateRawSync(raw) : raw
    const h = Buffer.alloc(30); h.writeUInt32LE(0x04034b50, 0); h.writeUInt16LE(pack ? 8 : 0, 8); h.writeUInt32LE(d.length, 18); h.writeUInt32LE(raw.length, 22); h.writeUInt16LE(n.length, 26)
    const c = Buffer.alloc(46); c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(pack ? 8 : 0, 10); c.writeUInt32LE(d.length, 20); c.writeUInt32LE(raw.length, 24); c.writeUInt16LE(n.length, 28); c.writeUInt32LE(at, 42)
    bodies.push(h, n, d); dir.push(c, n); at += 30 + n.length + d.length
  }
  const cd = Buffer.concat(dir), e = Buffer.alloc(22)
  e.writeUInt32LE(0x06054b50, 0); e.writeUInt16LE(files.length, 8); e.writeUInt16LE(files.length, 10); e.writeUInt32LE(cd.length, 12); e.writeUInt32LE(at, 16)
  const all = Buffer.concat([...bodies, cd, e])
  return new Uint8Array(all).buffer
}

test('notes come out of a zip, the app’s own files stay in it', async () => {
  const z = zip([['Notes/Kitchen.md', 'Soup on Mondays – ñ', true], ['Notes/.obsidian/app.json', '{}', false], ['Notes/plan.txt', 'Plant beans', false], ['__MACOSX/Notes/x.md', '?', false]])
  assert.deepEqual(await unzip(z, isNote), [{ name: 'Notes/Kitchen.md', text: 'Soup on Mondays – ñ' }, { name: 'Notes/plan.txt', text: 'Plant beans' }])
  await assert.rejects(unzip(new ArrayBuffer(40), isNote))
})

test('a Word document is read as its words', () => {
  assert.equal(wordText('<w:p><w:r><w:t>Beds &amp; rooms</w:t></w:r></w:p><w:p><w:t>Second</w:t></w:p>'), 'Beds & rooms\nSecond')
})

test('of the community’s notes, the portal’s own pages and a circle’s private notes stay out', () => {
  assert.ok(portalWrote('ops/living-brain.md', []))
  assert.ok(portalWrote('ops/board/kitchen.md', ['ops/board', undefined]))
  assert.ok(!portalWrote('ops/boardgames.md', ['ops/board']))
  assert.ok(forTeam(null) && forTeam('leads') && forTeam('members'))
  assert.ok(!forTeam('circle') && !forTeam('admins'))
})

test('only what a note really says is kept', () => {
  const note = '# Kitchen\n- **Soup** is on Mondays, so nobody cooks twice.\n- La leña está detrás del taller.'
  const kept = grounded({ notes: [
    { quote: 'soup is on mondays', kind: 'fact', body: 'Mondays are soup days.' },
    { quote: 'La lena está detrás del taller', kind: 'fact', body: 'Firewood is behind the workshop.' },
    { quote: 'artists agree a zone on the land', kind: 'fact', body: 'Artists agree a zone.' },
    { quote: 'soup', kind: 'fact', body: 'Too short to prove anything.' },
    { kind: 'fact', body: 'No quote at all.' }, null,
  ] }, note)
  assert.deepEqual(kept.map(k => k.body), ['Mondays are soup days.', 'Firewood is behind the workshop.'])
  assert.deepEqual(grounded('?', note), [])
})
