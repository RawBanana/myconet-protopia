/**
 * The portal's text, for translation (src/core/i18n/README.md).
 *
 *   node scripts/i18n.mjs                what each language still misses, and what no longer occurs
 *   node scripts/i18n.mjs --todo es      the texts Spanish misses, as JSON to fill in
 *   node scripts/i18n.mjs --add es f.json   put a filled-in file into the dictionary (checked, sorted)
 *   node scripts/i18n.mjs --prune        take out what no longer occurs, in every language
 *
 * It reads the source, not the running portal: JSX text, the text attributes, and every other string that reads like
 * words. A few of those turn out never to be shown; list them in i18n-lists.json (`not`), or leave a whole file out with SKIP below.
 */
import fs from 'node:fs'
import path from 'node:path'
import ts from 'typescript'

const SRC = path.resolve(import.meta.dirname, '../src')
const DICT = path.join(SRC, 'core/i18n/dict')

/** Reads like words but isn't the portal's own text, or stays the same in every language (names, codes) */
const LISTS = JSON.parse(fs.readFileSync(path.join(import.meta.dirname, 'i18n-lists.json'), 'utf8'))
const NOT_TEXT = new Set(LISTS.not)

/** Never on a portal page: machine text, emails and WhatsApp messages, AI instructions, the release notes, demos */
const SKIP = [
  /\.test\.ts$/, /\.d\.ts$/, /core\/types\//, /core\/i18n\//, /app\/changelog\//, /app\/design\//, /circle-land|circle-glyphs|v4\/icons\.ts|lucide-compat|badge-art/,
  /app\/api\/(?!stays|join|calendar|events|chat|laundry|shopping)/, /app\/badge\//, /icon-meanings/,
  /lib\/(messages|email|email-layout|invites|invite-plan|google-calendar|google|second-brain|site-crawl|do-plan|do-actions|draft-tasks|board-review|doc-scan|agreements|fireflies|feeds|brain|smtp|mail)\.ts$/,
  /whatsapp\/ai\/engine|whatsapp\/team\/(engine|anything)|laundry\/whatsapp\.ts|schedule\/voice\.ts|brain\/ai\.ts|chat\/server\.ts/,
]
const ATTRS_SKIP = /^(className|style|href|src|srcSet|key|id|name|type|d|viewBox|fill|stroke|role|rel|target|method|action|inputMode|autoComplete|sizes|media|as|variant|size|htmlFor|value|defaultValue|icon|translate|lang|data-(?!label|tip).*|aria-(?!label|description).*|points|transform|accept|pattern)$/
const ATTRS_TEXT = /^(placeholder|title|alt|label|aria-label|aria-description|subtitle|hint)$/
const CALL_SKIP = /^(select|from|eq|neq|rpc|order|in|is|not|or|filter|match|insert|update|channel|on|require|fetch|querySelector(All)?|closest|getItem|setItem|removeItem|addEventListener|removeEventListener|getElementById|setProperty|getPropertyValue|createElement|startsWith|endsWith|includes|indexOf|split|test|replace|replaceAll|matchMedia|append|set|get|has|RegExp|DateTimeFormat|toLocaleString|toLocaleDateString|toLocaleTimeString|log|warn|error|localeCompare|gte|lte|gt|lt|ilike|contains|overlaps|dispatchEvent|CustomEvent|Event|URL|storage|upload|single|cn|clsx)$/

function files(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap(e => {
    const p = path.join(dir, e.name)
    return e.isDirectory() ? files(p) : /\.tsx?$/.test(e.name) && !SKIP.some(s => s.test(p.replaceAll('\\', '/'))) ? [p] : []
  })
}

const ENTITIES = { amp: '&', apos: "'", quot: '"', lt: '<', gt: '>', nbsp: ' ', rsquo: '’', lsquo: '‘', ldquo: '“', rdquo: '”', mdash: '—', ndash: '–', hellip: '…', middot: '·', larr: '←', rarr: '→', times: '×', bull: '•', uarr: '↑', darr: '↓', check: '✓', eacute: 'é' }
const decode = s => s.replace(/&(#x?[0-9a-f]+|\w+);/gi, (all, e) => e[0] === '#' ? String.fromCodePoint(e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : +e.slice(1)) : ENTITIES[e] ?? all)
/** Same as `normal` in core/i18n/translate.ts */
export const normal = s => s.replace(/[’‘]/g, "'").replace(/[“”]/g, '"').replace(/\s+/g, ' ').trim()
/** JSX's own rule: line breaks and the indentation around them go */
const jsxText = t => { const lines = t.split(/\r?\n/); return decode(lines.map((l, i) => (i ? l.replace(/^[ \t]+/, '') : l)).map((l, i) => i < lines.length - 1 ? l.replace(/[ \t]+$/, '') : l).filter(Boolean).join(' ')) }

const HOLE = '\u0001', ELEMENT = '\u0002'
const unwrap = e => { while (ts.isParenthesizedExpression(e) || ts.isAsExpression(e) || ts.isNonNullExpression(e)) e = e.expression; return e }

/** Every way an expression inside a text can read: its words when they're written there, else a hole */
function ways(e, depth = 0) {
  e = unwrap(e)
  if (ts.isStringLiteral(e) || ts.isNoSubstitutionTemplateLiteral(e)) return [e.text]
  if (depth < 4) {
    if (ts.isTemplateExpression(e)) return template(e, depth + 1)
    if (ts.isConditionalExpression(e)) return [...new Set([...ways(e.whenTrue, depth + 1), ...ways(e.whenFalse, depth + 1)])]
    if (ts.isBinaryExpression(e) && e.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken) {
      const r = ways(e.right, depth + 1)
      return r.length === 1 && r[0] === ELEMENT ? r : ['', ...r]
    }
    if (ts.isBinaryExpression(e) && e.operatorToken.kind === ts.SyntaxKind.PlusToken) return join([ways(e.left, depth + 1), ways(e.right, depth + 1)])
    if (ts.isCallExpression(e) && e.expression.getText() === 'plural' && e.arguments.length > 1 && ts.isStringLiteral(e.arguments[1])) {
      const one = e.arguments[1].text
      return [`${HOLE} ${one}`, `${HOLE} ${e.arguments[2] && ts.isStringLiteral(e.arguments[2]) ? e.arguments[2].text : `${one}s`}`]
    }
  }
  if (ts.isJsxElement(e) || ts.isJsxSelfClosingElement(e) || ts.isJsxFragment(e)) return [ELEMENT]
  let jsx = false
  const look = n => { if (ts.isJsxElement(n) || ts.isJsxSelfClosingElement(n) || ts.isJsxFragment(n)) jsx = true; else ts.forEachChild(n, look) }
  look(e)
  return [jsx ? ELEMENT : HOLE]
}
function join(lists) {
  let out = ['']
  for (const l of lists) { out = out.flatMap(o => l.map(x => o + x)); if (out.length > 12) out = out.slice(0, 12) }
  return [...new Set(out)]
}
const template = (e, depth) => join([[e.head.text], ...e.templateSpans.flatMap(s => [ways(s.expression, depth), [s.literal.text]])])

const WORDS = /\p{L}{2}/u
/** Reads like words, not like code: a sentence, or one capitalised word */
function reads(s) {
  const bare = s.replace(/\{\d+\}/g, ' ').trim()
  if (!WORDS.test(bare) || /^(https?:|\/|\.|#|--|@|data:|mailto:|tel:)/.test(bare) || /[<>{}=]|;(?! \p{L})|\\|::|&&|\|\||\w\(|=>|^\w+\.\w+$/u.test(bare)) return false
  if (/^[a-z0-9_*:.!()-]+(, ?[a-z0-9_*:.!()-]+)*$/.test(bare)) return false                     // columns, ids
  if (/\b(var|rgba?|px|rem|1fr|minmax|calc)\b|\d(px|rem|em|vh|%|fr|ms)\b/.test(bare)) return false   // css
  if (/^[A-Z0-9_]+$/.test(bare) && bare.length > 3 || /^[a-z]+[A-Z]\w*$/.test(bare)) return false
  if (/ /.test(bare)) return /[A-Z’'.,?!…]/.test(bare) || /\{\d+\}/.test(s) || /^[a-z]+( \d+)?( [a-z]+)+$/.test(bare)
  return /^[A-Z\p{Lu}][\p{L}’'-]+[.…:?!]?$/u.test(bare) || /\{\d+\}/.test(s)
}

export function texts() {
  const found = new Map()
  const add = (raw, file, sure) => {
    let s = raw
    // Elements at the ends are around the text, not in it
    s = s.replace(new RegExp(`^(\\s|${ELEMENT})+|(\\s|${ELEMENT})+$`, 'g'), '')
    let i = 0
    s = normal(s.replace(new RegExp(`[${HOLE}${ELEMENT}]`, 'g'), () => `{${i++}}`))
    if (!WORDS.test(s.replace(/\{\d+\}/g, '')) || !(sure ? !/^(https?:|\/)\S*$/.test(s) : reads(s))) return
    if (NOT_TEXT.has(s)) return
    // Our own address and number, which come with the instance (an example's address is translated)
    if (/^\S+@(?!example\.)\S+$/.test(s) || /^WhatsApp \+\d[\d ]+$/.test(s)) return
    if (!found.has(s)) found.set(s, new Set())
    found.get(s).add(path.relative(SRC, file))
  }
  for (const file of files(SRC)) {
    const sf = ts.createSourceFile(file, fs.readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true, file.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS)
    const visit = n => {
      if (ts.isImportDeclaration(n) || ts.isExportDeclaration(n) || ts.isTypeAliasDeclaration(n) || ts.isInterfaceDeclaration(n) || ts.isTypeNode(n)) return
      if (ts.isJsxAttribute(n) && ATTRS_SKIP.test(n.name.getText())) { if (n.initializer) ts.forEachChild(n.initializer, inner => { if (n.name.getText() === 'action') visit(inner); else if (!ts.isStringLiteral(inner)) functionsIn(inner) }); return }
      if (ts.isJsxAttribute(n) && ATTRS_TEXT.test(n.name.getText()) && n.initializer) {
        const e = ts.isStringLiteral(n.initializer) ? n.initializer : n.initializer.expression
        if (e) for (const w of ways(e)) add(w, file, true)
      }
      if (ts.isCallExpression(n)) {
        const f = ts.isPropertyAccessExpression(n.expression) ? n.expression.name.text : n.expression.getText()
        if (CALL_SKIP.test(f)) { visit(n.expression); n.arguments.forEach(a => { if (!ts.isStringLiteralLike(a) && !ts.isTemplateExpression(a)) visit(a) }); return }
        if (f === 'plural') { for (const w of ways(n)) add(w, file, true) }
      }
      if (ts.isJsxElement(n) || ts.isJsxFragment(n)) {
        const parts = n.children.map(c => ts.isJsxText(c) ? [jsxText(c.text)] : ts.isJsxExpression(c) ? c.expression ? ways(c.expression) : [''] : [ELEMENT])
        if (n.children.some(c => ts.isJsxText(c) && WORDS.test(c.text))) for (const w of join(parts)) add(w, file, true)
      }
      if (ts.isStringLiteralLike(n)) {
        const p = n.parent
        const compared = ts.isBinaryExpression(p) && /^[!=]==?$/.test(p.operatorToken.getText())
        if (!(ts.isPropertyAssignment(p) && p.name === n) && !ts.isElementAccessExpression(p) && !ts.isCaseClause(p) && !compared) add(n.text, file, false)
      }
      if (ts.isTemplateExpression(n)) for (const w of template(n, 0)) add(w, file, false)
      ts.forEachChild(n, visit)
    }
    const functionsIn = n => { if (ts.isArrowFunction(n) || ts.isFunctionExpression(n)) visit(n); else ts.forEachChild(n, functionsIn) }
    visit(sf)
  }
  // Pieces of a text the code cuts up itself
  for (const s of LISTS.also) if (!found.has(s)) found.set(s, new Set(['lists']))
  for (const s of NAMES) if (!found.has(s)) found.set(s, new Set(['dates']))
  return found
}
const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
const NAMES = [...new Set([...DAYS, ...MONTHS].flatMap(w => [w, w.slice(0, 3)]), 'to', 'and')]

const read = lang => JSON.parse(fs.readFileSync(path.join(DICT, `${lang}.json`), 'utf8'))
const write = (lang, d) => fs.writeFileSync(path.join(DICT, `${lang}.json`), JSON.stringify(Object.fromEntries(Object.entries(d).sort(([a], [b]) => a < b ? -1 : 1)), null, 0).replace(/","/g, '",\n"') + '\n')
const holes = s => (s.match(/\{\d+\}/g) ?? []).sort().join()

/** What's wrong with a translation, or null */
export function wrong(key, out) {
  if (typeof out !== 'string' || !out.trim()) return 'empty'
  if (holes(key) !== holes(out)) return `has ${holes(out) || 'no holes'}, the English ${holes(key) || 'none'}`
  return null
}

if (process.argv[1] === import.meta.filename) {
  const [cmd, lang, file] = process.argv.slice(2)
  const all = texts()
  const langs = fs.readdirSync(DICT).map(f => f.replace('.json', ''))
  if (cmd === '--todo') {
    const d = read(lang)
    console.log(JSON.stringify(Object.fromEntries([...all.keys()].filter(k => !(k in d)).map(k => [k, ''])), null, 1))
  } else if (cmd === '--add') {
    const d = read(lang), extra = JSON.parse(fs.readFileSync(file, 'utf8'))
    let bad = 0
    for (const [k, v] of Object.entries(extra)) { const w = wrong(k, v); if (w) { bad++; console.log(`left out, ${w}: ${k}`) } else d[normal(k)] = v }
    write(lang, d)
    console.log(`${lang}: ${Object.keys(extra).length - bad} added, ${bad} left out`)
  } else if (cmd === '--prune') {
    for (const l of langs) write(l, Object.fromEntries(Object.entries(read(l)).filter(([k]) => all.has(k))))
  } else {
    console.log(`${all.size} texts in the portal`)
    for (const l of langs) {
      const d = read(l)
      console.log(`${l}: ${[...all.keys()].filter(k => !(k in d)).length} missing, ${Object.keys(d).filter(k => !all.has(k)).length} no longer used, ${Object.entries(d).filter(([k, v]) => wrong(k, v)).length} broken`)
    }
  }
}
