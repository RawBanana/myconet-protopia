/** Every dictionary, on the server only (current.ts); a browser gets just its own, from /api/i18n/<language> */
import type { Dict } from './translate'
import type { Lang } from './languages'
import es from './dict/es.json'
import pt from './dict/pt.json'
import fr from './dict/fr.json'
import de from './dict/de.json'
import it from './dict/it.json'
import nl from './dict/nl.json'

export const DICTS: Record<Exclude<Lang, 'en'>, Dict> = { es, pt, fr, de, it, nl }

const versions = new Map<Lang, string>()
/** Changes when the dictionary does, so a browser can keep its copy for good */
export function dictVersion(lang: Exclude<Lang, 'en'>): string {
  let v = versions.get(lang)
  if (!v) {
    let h = 5381
    for (const [k, t] of Object.entries(DICTS[lang])) { const s = k + t; for (let i = 0; i < s.length; i++) h = ((h * 33) ^ s.charCodeAt(i)) >>> 0 }
    v = h.toString(36)
    versions.set(lang, v)
  }
  return v
}
