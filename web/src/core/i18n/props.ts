import { CLOSE, OPEN, type Translate } from './translate'
import { current } from './current'

type Props = Record<string, unknown>

/** Never touched: code */
const LEAVE = new Set(['script', 'style', 'code', 'pre', 'noscript', 'link', 'meta'])
const HOST_TEXT = ['placeholder', 'title', 'aria-label', 'aria-description', 'alt', 'data-label', 'data-tip', 'label']
/** Always the portal's own sentence, never what someone wrote: a name may be filled in even when it's a short one */
const LOOSE = new Set(['placeholder', 'aria-label'])
const isText = (x: unknown): x is string | number => typeof x === 'string' || typeof x === 'number'
const isNothing = (x: unknown) => x == null || typeof x === 'boolean' || x === ''
const mark = (i: number) => `${OPEN}${i}${CLOSE}`

/**
 * "Ask ", name, "?" says which piece was filled in, so even a short sentence with a name in it can be found: every other
 * piece is a hole. Null when the dictionary has no such sentence.
 */
function byPieces(kids: unknown[], t: Translate): string | null {
  const shown = kids.map((k, i) => ({ k, i })).filter(x => !isNothing(x.k))
  // Elements at the ends are around the text, not in it
  const start: number[] = [], end: number[] = []
  while (shown.length && !isText(shown[0].k)) start.push(shown.shift()!.i)
  while (shown.length && !isText(shown.at(-1)!.k)) end.unshift(shown.pop()!.i)
  if (shown.length < 2 || shown.length > 9) return null
  for (const odd of [1, 0]) {
    if (!shown.every((x, n) => n % 2 === odd || typeof x.k === 'string')) continue
    let holes = 0
    const at: number[] = []
    const key = shown.map((x, n) => { if (n % 2 !== odd) return String(x.k); at.push(x.i); return `{${holes++}}` }).join('')
    const out = t.known(key)
    if (out === undefined) continue
    const [before] = /^\s*/.exec(key)!, [after] = /\s*$/.exec(key)!
    return start.map(mark).join('') + before + out.replace(/\{(\d+)\}/g, (_, n: string) => { const i = at[Number(n)]; const k = kids[i]; return isText(k) ? t(String(k)) : mark(i) }) + after + end.map(mark).join('')
  }
  return null
}

/** A row of children as one text ("Read ", <a>, " first" is one sentence), translated, back as children */
function children(kids: unknown[], t: Translate): unknown[] {
  if (!kids.some(k => typeof k === 'string' && /\p{L}/u.test(k))) return kids
  const text = kids.map((k, i) => isNothing(k) ? '' : isText(k) ? String(k) : mark(i)).join('')
  const done = byPieces(kids, t) ?? t(text)
  if (done === text) return kids
  const seen = new Set<number>()
  const parts = done.split(/\uE000(\d+)\uE001/)
  const order: number[] = []
  parts.forEach((p, i) => { if (i % 2) { order.push(Number(p)); seen.add(Number(p)) } })
  const elements = kids.map((k, i) => isText(k) || isNothing(k) ? -1 : i).filter(i => i >= 0)
  if (elements.length !== order.length || elements.some(i => !seen.has(i))) return kids
  // Elements in the order they had: each child keeps its place, so an open field or a playing video isn't made again
  if (elements.every((e, i) => e === order[i])) {
    const out: unknown[] = kids.map(k => isText(k) ? null : k)
    let ok = true
    parts.forEach((p, i) => {
      if (i % 2 || !p) return
      const from = i === 0 ? 0 : order[(i - 2) / 2] + 1
      const to = i === parts.length - 1 ? kids.length : order[i / 2]
      if (from < to) out[from] = p
      else ok = false
    })
    if (ok) return out
  }
  return parts.map((p, i) => i % 2 ? kids[Number(p)] : p || null)
}

/** An element's props with its text in the reader's language. The same object in English */
export function translated(type: unknown, props: Props): Props {
  const t = current()
  if (!t || !props) return props
  const host = typeof type === 'string'
  if (host && (LEAVE.has(type) || props.contentEditable)) return props
  if (props.translate === 'no') return props
  let out: Props | null = null
  const set = (k: string, v: unknown) => { if (v !== props[k]) (out ??= { ...props })[k] = v }

  // What someone is typing stays theirs; only the field's hint is ours
  const kids = type === 'textarea' ? undefined : props.children
  if (typeof kids === 'string') {
    set('children', t(kids))
    // Without a value of its own an option's value is its text: keep the one the code knows
    if (out && type === 'option' && props.value === undefined) set('value', kids)
  } else if (Array.isArray(kids)) set('children', children(kids, t))

  for (const k of host ? HOST_TEXT : ['aria-label', 'alt', ...(props.href !== undefined ? ['title', 'data-tip'] : [])]) {
    const v = props[k]
    if (typeof v === 'string' && v) set(k, LOOSE.has(k) ? t.loose(v) : t(v))
  }
  return out ?? props
}
