/** The portal's languages, each in its own name. Adding one: see README.md in this folder. */
export const LANGUAGES = [
  { code: 'en', name: 'English' },
  { code: 'es', name: 'Español' },
  { code: 'pt', name: 'Português' },
  { code: 'fr', name: 'Français' },
  { code: 'de', name: 'Deutsch' },
  { code: 'it', name: 'Italiano' },
  { code: 'nl', name: 'Nederlands' },
] as const

export type Lang = (typeof LANGUAGES)[number]['code']

export const LANG_COOKIE = 'lang'

export function isLang(x: unknown): x is Lang {
  return LANGUAGES.some(l => l.code === x)
}

/** The language to show: the one chosen (cookie), else the first one the browser asks for that the portal has, else English */
export function pickLang(cookie: string | null | undefined, acceptLanguage: string | null | undefined): Lang {
  if (isLang(cookie)) return cookie
  const wanted = (acceptLanguage ?? '').split(',').map((part, i) => {
    const [tag, ...rest] = part.trim().split(';')
    const q = Number(rest.find(r => r.trim().startsWith('q='))?.trim().slice(2) ?? 1)
    return { code: tag.toLowerCase().split('-')[0], q: Number.isFinite(q) ? q : 0, i }
  }).filter(w => w.q > 0).sort((a, b) => b.q - a.q || a.i - b.i)
  for (const w of wanted) if (isLang(w.code)) return w.code
  return 'en'
}
