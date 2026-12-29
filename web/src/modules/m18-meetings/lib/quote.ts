/**
 * What was really said about a task: the lines of the meeting's transcript that fit it best, in the speakers' own words.
 * The transcript is "[mm:ss] Speaker: text", one line per sentence (lib/fireflies.ts). Null when nothing fits well enough,
 * so a page can fall back to the meeting's notes and never shows a line that has nothing to do with the task.
 */
export interface SaidLine { at: string | null; speaker: string | null; text: string }

const COMMON = new Set(('about after again also because been before being could does doing done down each every find from give going have help here into just know '
  + 'like look make maybe more much need needs only other over really should some something still task that their them then there these they thing things this '
  + 'those time today want well were what when where which while will with would yeah your').split(' '))

const words = (s: string) => [...new Set((s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').match(/[a-z0-9]{4,}/g) ?? [])
  .filter(w => !COMMON.has(w)).map(w => w.replace(/(ing|ed|es|s)$/, '')).filter(w => w.length > 2))]
const plain = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()

export function readTranscript(transcript: string): SaidLine[] {
  return transcript.split('\n').map(l => l.trim()).filter(Boolean).map(l => {
    const m = l.match(/^\[(\d+:\d\d)\]\s*([^:]{1,60}):\s*(.*)$/)
    return m ? { at: m[1], speaker: m[2].trim(), text: m[3].trim() } : { at: null, speaker: null, text: l }
  }).filter(l => l.text)
}

export function quoteFor(transcript: string | null | undefined, title: string, line?: string | null): SaidLine[] | null {
  const lines = readTranscript(transcript ?? '')
  if (!lines.length) return null
  const said = plain(line ?? '')
  let best = said.split(' ').length > 3 ? lines.findIndex(l => plain(l.text).includes(said)) : -1
  if (best < 0) {
    const want = words(`${title} ${line ?? ''}`)
    if (want.length < 2) return null
    const has = lines.map(l => { const w = new Set(words(l.text)); return want.filter(x => w.has(x)) })
    // A word said all the time says less than one said once
    const weight = new Map(want.map(w => [w, 1 / Math.sqrt(has.filter(h => h.includes(w)).length || 1)]))
    let top = 0
    lines.forEach((_, i) => {
      const near = new Set([...(has[i - 1] ?? []), ...has[i], ...(has[i + 1] ?? [])])
      if (!has[i].length || near.size < 2 || near.size < want.length * 0.3) return
      const score = [...near].reduce((n, w) => n + weight.get(w)!, 0) + has[i].length * 0.1
      if (score > top) { top = score; best = i }
    })
  }
  return best < 0 ? null : lines.slice(Math.max(0, best - 1), best + 2)
}
