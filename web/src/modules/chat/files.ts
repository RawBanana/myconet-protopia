/** What the server makes of a photo or a voice note before it's kept. Pure, so it can be tested */

export const MAX_BYTES = 4 * 1024 * 1024
export const MAX_SECONDS = 5 * 60
export type AudioType = 'audio/mp4' | 'audio/webm' | 'audio/ogg'

/**
 * A JPEG with nothing in it but the picture: where and with what it was taken, a preview and comments go. The browser makes
 * the picture anew before it's sent (media.ts), and some write such notes again. Null when it isn't a JPEG
 */
export function cleanJpeg(b: Uint8Array): { bytes: Uint8Array<ArrayBuffer>; w: number; h: number } | null {
  if (b.length < 4 || b[0] !== 0xff || b[1] !== 0xd8) return null
  const keep: [number, number][] = [[0, 2]]
  let at = 2, w = 0, h = 0
  for (;;) {
    if (at + 4 > b.length || b[at] !== 0xff) return null
    const kind = b[at + 1]
    if (kind === 0xff) { at++; continue }
    const size = (b[at + 2] << 8) | b[at + 3], end = at + 2 + size
    if (size < 2 || end > b.length) return null
    // The size of the picture
    if (kind >= 0xc0 && kind <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(kind) && size >= 7) { h = (b[at + 5] << 8) | b[at + 6]; w = (b[at + 7] << 8) | b[at + 8] }
    // The picture itself starts: everything up to its end mark
    if (kind === 0xda) { keep.push([at, lastMark(b, end)]); break }
    // Kept: the format's own mark, the colours (ICC), Adobe's colour mark. Left out: every other note, and comments
    const note = (kind >= 0xe0 && kind <= 0xef && ![0xe0, 0xe2, 0xee].includes(kind)) || kind === 0xfe
    if (!note) keep.push([at, end])
    at = end
  }
  if (!w || !h) return null
  const bytes = new Uint8Array(keep.reduce((n, [from, to]) => n + to - from, 0))
  let to = 0
  for (const [from, end] of keep) { bytes.set(b.subarray(from, end), to); to += end - from }
  return { bytes, w, h }
}
/** Just after the picture's end mark: phones hide a second picture or a film behind it */
function lastMark(b: Uint8Array, from: number): number {
  for (let i = from; i + 1 < b.length; i++) if (b[i] === 0xff && b[i + 1] === 0xd9) return i + 2
  return b.length
}

/** What kind of sound a file really is, whatever it says; null when a voice note can't be that */
export function audioType(b: Uint8Array): AudioType | null {
  const is = (at: number, ...x: number[]) => x.every((v, i) => b[at + i] === v)
  if (is(4, 0x66, 0x74, 0x79, 0x70)) return 'audio/mp4'
  if (is(0, 0x1a, 0x45, 0xdf, 0xa3)) return 'audio/webm'
  if (is(0, 0x4f, 0x67, 0x67, 0x53)) return 'audio/ogg'
  return null
}

/** Many loudness readings (0 to 1) as `bars` digits, the loudest a 9 */
export function wave(levels: number[], bars = 40): string {
  if (!levels.length) return ''
  const top = Math.max(...levels, 0.02)
  return Array.from({ length: Math.min(bars, levels.length) }, (_, i, all = Math.min(bars, levels.length)) => {
    const part = levels.slice(Math.floor(i * levels.length / all), Math.max(Math.floor((i + 1) * levels.length / all), Math.floor(i * levels.length / all) + 1))
    return Math.round(Math.max(...part) / top * 9)
  }).join('')
}

export const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`

/** The part of a file a player asks for ("bytes=0-", as an iPhone does before it plays anything), or null for all of it */
export function range(header: string | null): string | null {
  return header && /^bytes=\d*-\d*$/.test(header) ? header : null
}
