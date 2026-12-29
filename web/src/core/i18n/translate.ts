/**
 * English text in, the reader's language out. No page asks for a translation: the JSX runtime in this folder calls this
 * for every piece of text the portal draws (README.md). What isn't in the dictionary (names, what people wrote) stays as it is.
 *
 * A dictionary's keys are the English text as the code has it, with {0}, {1}… where the code fills something in:
 * "Take {0} off {1}". `translator` finds those too, and translates what was filled in when it's portal text itself.
 */
export type Dict = Record<string, string>

/** Around the number of an element inside a text ("Read \uE000 0 \uE001 first"), so a sentence with a link in it is one text */
export const OPEN = '\uE000'
export const CLOSE = '\uE001'

const LETTER = /\p{L}/u
const EDGES = /^((?:\s|\uE000\d+\uE001)*)([\s\S]*?)((?:\s|\uE000\d+\uE001)*)$/
const MARK = /\uE000\d+\uE001/
/** Counts, times, prices, a drawn element, or nothing: safe to put in even a very short pattern ("{0} days") */
const PLAIN = /^(?:[\s\d.,:/+$%€–-]|\uE000\d+\uE001)*$/

/** A room or a reference (GH2, PROTO-3306): the same in every language */
const CODE = /^\s*[A-Z][A-Z\d]*(?:-?\d+)\s*$/

const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
const DATE_WORDS = [...DAYS, ...MONTHS].flatMap(w => [w, w.slice(0, 3)]).concat('to', 'and').filter((w, i, a) => a.indexOf(w) === i)
const DATE_TEXT = new RegExp(`^(?:\\b(?:${DATE_WORDS.join('|')})\\b|[\\s\\d:,–—-])+$`)
const DATE_NAME = new RegExp(`\\b(?:${DATE_WORDS.join('|')})\\b`, 'g')

/** One spelling for keys and look-ups: straight quotes, single spaces */
export function normal(s: string): string {
  return s.replace(/[’‘]/g, "'").replace(/[“”]/g, '"').replace(/\s+/g, ' ').trim()
}

type Pattern = { re: RegExp; order: number[]; out: string; anchor: string; size: number; weak: boolean }

function toPattern(key: string, out: string): Pattern {
  const parts = key.split(/\{(\d+)\}/)
  const fixed = parts.filter((_, i) => i % 2 === 0)
  const order = parts.filter((_, i) => i % 2 === 1).map(Number)
  const source = parts.map((p, i) => i % 2 ? '([\\s\\S]*?)' : p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('')
  const letters = fixed.join('').replace(/[^\p{L}]/gu, '').length
  return {
    re: new RegExp(`^${source}$`), order, out,
    anchor: fixed.reduce((a, b) => b.length > a.length ? b : a, ''),
    size: letters, weak: letters < 10,
  }
}

const CACHE_MAX = 5000

/** `known`: the translation of a key as the dictionary has it, holes and all, for text that comes in pieces */
export type Translate = ((text: string) => string) & {
  known: (key: string) => string | undefined
  /** For a field's hint and what a screen reader says: a name in a short sentence is no reason to leave it in English */
  loose: (text: string) => string
}

/** `names` never change and may be filled in anywhere: the community's own */
export function translator(dict: Dict, names: string[] = []): Translate {
  const exact = new Map<string, string>()
  const patterns: Pattern[] = []
  const templates = new Map<string, string>()
  for (const [key, out] of Object.entries(dict)) {
    const k = normal(key)
    if (/\{\d+\}/.test(k)) { patterns.push(toPattern(k, out)); templates.set(k, out) }
    else exact.set(k, out)
  }
  // A piece put after something else ("· {0} more waiting", ". Ask them by phone") is also known without what joins it
  for (const [key, out] of Object.entries(dict)) {
    const k = normal(key), join = /^[·.,:;] +/.exec(k)?.[0]
    if (!join || !out.startsWith(join)) continue
    const rest = k.slice(join.length), said = out.slice(join.length)
    if (exact.has(rest) || templates.has(rest)) continue
    if (/\{\d+\}/.test(rest)) patterns.push(toPattern(rest, said))
    else exact.set(rest, said)
  }
  // The most specific first: "{0} people here" before "{0} people"
  patterns.sort((a, b) => b.size - a.size)
  const cache = new Map<string, string>()

  // Most languages write months and days small, except at the start of a line; German writes them big
  const small = /^\p{Ll}/u.test(exact.get('Jan') ?? 'X')
  const dates = (s: string, first: boolean) => s.replace(DATE_NAME, (w, at: number) => {
    const name = exact.get(w)
    if (name === undefined) return w
    return first && at === 0 ? name.charAt(0).toUpperCase() + name.slice(1) : small ? name.toLowerCase() : name
  })

  /** The text between its edges (spaces and elements), or null when it isn't portal text */
  function core(s: string, depth: number): string | null {
    const k = normal(s)
    const hit = exact.get(k)
    if (hit !== undefined && !(depth > 0 && DATE_TEXT.test(k))) return hit
    if (DATE_TEXT.test(k)) return dates(s, depth === 0)
    if (depth > 3) return null
    for (const p of patterns) {
      if (!k.includes(p.anchor)) continue
      // A short pattern doesn't swallow the pieces after a dot: "Arrives {0}" in "Arrives Fri 1 Jan · R4"
      if (p.weak && !p.out.includes('·') && k.includes(' · ')) continue
      const m = p.re.exec(k)
      if (!m) continue
      if (p.weak && !m.slice(1).every(v => PLAIN.test(v) || names.includes(v) || core(v, depth + 1) !== null)) continue
      const vals: string[] = []
      p.order.forEach((n, i) => { vals[n] = whole(m[i + 1], depth + 1) })
      return p.out.replace(/\{(\d+)\}/g, (_, n: string) => vals[Number(n)] ?? '')
    }
    // Pieces joined with a dot between ("Kitchen · 3 tasks · due 5 Dec"), or line by line
    for (const sep of ['\n', ' · ', ' — ', '. ', ': ', ', ']) {
      if (!s.includes(sep)) continue
      const bits = s.split(sep)
      const done = bits.map(b => LETTER.test(b) ? edges(b, depth + 1) : b)
      // A comma or a sentence also occurs in what people write: only when every piece is ours
      if (done.some((d, i) => d === null && !CODE.test(bits[i])) && sep !== '\n' && sep !== ' · ') continue
      if (done.every(d => d === null)) continue
      return done.map((d, i) => d ?? bits[i]).join(sep)
    }
    // What's around the words: "Meals (3)", "+ Add a page", "Loading…"
    const around = /^([^\p{L}\uE000]*)([\s\S]*?)([^\p{L}\uE001]*)$/u.exec(s)!
    if (around[2] && around[2] !== s) {
      const t = core(around[2], depth + 1)
      if (t !== null) return around[1] + t + around[3]
    }
    return null
  }

  function edges(s: string, depth: number): string | null {
    const [, before, middle, after] = EDGES.exec(s)!
    if (!LETTER.test(middle)) return null
    const t = core(middle, depth)
    return t === null ? null : before + t + after
  }

  function whole(s: string, depth: number): string {
    if (!LETTER.test(s)) return s
    const t = edges(s, depth)
    if (t !== null) return t
    if (!MARK.test(s)) return s
    // Not one text: each run between the elements on its own
    return s.split(/(\uE000\d+\uE001)/).map(b => MARK.test(b) || !LETTER.test(b) ? b : edges(b, depth) ?? b).join('')
  }

  const translate = (text: string) => {
    // Long texts are what people wrote (a note, a page of the Playbook)
    if (text.length > 1200 || !LETTER.test(text)) return text
    const known = cache.get(text)
    if (known !== undefined) return known
    const t = whole(text, 0)
    if (cache.size >= CACHE_MAX) cache.clear()
    cache.set(text, t)
    return t
  }
  const loose = (text: string) => {
    const t = translate(text)
    if (t !== text) return t
    const k = normal(text)
    for (const p of patterns) {
      const m = p.weak && k.includes(p.anchor) && /\p{L}{3}/u.test(p.anchor) ? p.re.exec(k) : null
      if (m) { const vals: string[] = []; p.order.forEach((n, i) => { vals[n] = whole(m[i + 1], 1) }); return p.out.replace(/\{(\d+)\}/g, (_, n: string) => vals[Number(n)] ?? '') }
    }
    return text
  }
  return Object.assign(translate, { known: (key: string) => templates.get(normal(key)), loose })
}
