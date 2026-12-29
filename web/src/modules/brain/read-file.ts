/**
 * Turns a voice note or a file into text, in the browser. Sound and pictures go to /api/brain/read, which passes them to
 * the AI and keeps nothing; everything else is read right here.
 */
import { cuts, isNote, MAX_PARTS, PART, RATE, silent, unzip, wav, wordText } from './intake'

export interface Taken { name: string; text: string; /** only the first part of a long file was read */ cut: boolean }
type Say = (text: string) => void

export const ACCEPT = 'audio/*,image/*,.md,.markdown,.txt,.csv,.pdf,.docx,.zip,.m4a,.mp3,.wav,.ogg,.opus'
const AUDIO = /\.(m4a|mp3|wav|ogg|oga|opus|aac|flac|webm)$/i
const MAX_MINUTES = 60

async function ask(body: Blob): Promise<string> {
  const res = await fetch('/api/brain/read', { method: 'POST', headers: { 'content-type': body.type }, body })
  const r = await res.json().catch(() => ({})) as { text?: string; error?: string }
  if (!res.ok || typeof r.text !== 'string') throw new Error(r.error ?? 'It couldn’t be read just now. Try again.')
  return r.text.trim()
}

/** The words of a recording. It goes over in pieces, one after another, so a long one works too */
export async function hear(sound: Blob, say: Say): Promise<string> {
  let audio: AudioBuffer
  try { audio = await new OfflineAudioContext(1, 1, RATE).decodeAudioData(await sound.arrayBuffer()) } catch { throw new Error('This recording couldn’t be opened.') }
  if (audio.duration > MAX_MINUTES * 60) throw new Error('This recording is longer than an hour. Meetings has a place for those.')
  const mix = new Float32Array(audio.length)
  for (let c = 0; c < audio.numberOfChannels; c++) audio.getChannelData(c).forEach((s, i) => { mix[i] += s / audio.numberOfChannels })
  if (silent(mix)) throw new Error('There’s no sound in this recording. Check the microphone.')
  const pieces = cuts(mix), out: string[] = []
  for (const [i, [a, b]] of pieces.entries()) {
    say(pieces.length > 1 ? `Writing it down, ${i + 1} of ${pieces.length}…` : 'Writing it down…')
    const piece = mix.subarray(a, b)
    if (!silent(piece)) out.push(await ask(new Blob([wav(piece)], { type: 'audio/wav' })))
  }
  const text = out.filter(Boolean).join(' ')
  if (!text) throw new Error('No words were heard in this recording.')
  return text
}

async function picture(file: File): Promise<string> {
  const img = await createImageBitmap(file).catch(() => { throw new Error('This picture couldn’t be opened. Try a screenshot of it.') })
  const k = Math.min(1, 1800 / Math.max(img.width, img.height)), c = document.createElement('canvas')
  c.width = Math.round(img.width * k); c.height = Math.round(img.height * k)
  c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height)
  const small = await new Promise<Blob | null>(done => c.toBlob(done, 'image/jpeg', 0.85))
  if (!small) throw new Error('This picture couldn’t be opened.')
  return ask(small)
}

const take = (name: string, text: string): Taken => ({ name, text: text.trim().slice(0, PART * MAX_PARTS), cut: text.trim().length > PART * MAX_PARTS })

/** One file as text; a zip gives every note in it. Throws in plain words when it can't be read */
export async function readFile(file: File, say: Say): Promise<Taken[]> {
  if (file.size > 80_000_000) throw new Error('This file is too big (80 MB at most).')
  const name = file.webkitRelativePath || file.name
  if (file.type.startsWith('audio/') || AUDIO.test(file.name)) return [take(name, await hear(file, say))]
  say('Reading it…')
  if (file.type.startsWith('image/')) return [take(name, await picture(file))]
  if (/\.zip$/i.test(file.name)) {
    const all = (await unzip(await file.arrayBuffer(), isNote).catch(() => { throw new Error('This zip couldn’t be opened.') })).filter(f => f.text.trim())
    if (!all.length) throw new Error('There are no notes in this zip.')
    return all.map(f => take(f.name, f.text))
  }
  let text: string
  if (/\.pdf$/i.test(file.name)) {
    const { extractPdfText } = await import('@/modules/m04-blueprint/lib/pdf-text')
    text = await extractPdfText(file).catch(() => { throw new Error('This PDF couldn’t be opened.') })
    if (!text.replace(/\[Page \d+\]/g, '').trim()) throw new Error('This PDF holds only pictures. Add photos of its pages instead.')
  } else if (/\.docx$/i.test(file.name)) {
    text = wordText((await unzip(await file.arrayBuffer(), n => n === 'word/document.xml').catch(() => { throw new Error('This document couldn’t be opened.') }))[0]?.text ?? '')
  } else if (/\.(md|markdown|txt|csv)$/i.test(file.name) || file.type.startsWith('text/')) text = await file.text()
  else throw new Error('This kind of file can’t be read. Text, PDF, Word, pictures, sound and zip work.')
  if (!text.trim()) throw new Error('There are no words in this file.')
  return [take(name, text)]
}
