/**
 * The language of what's being drawn right now. On the server that's the request's (cookie, else what the browser asks
 * for); in the browser it's what the server put on <html data-lang>, so both draw the same words.
 *
 * On the server Next's own request store is read, because drawing can't wait for `await cookies()`. If a Next update
 * moves it, the portal falls back to English and i18n's test says so.
 */
import { workUnitAsyncStorage } from 'next/dist/server/app-render/work-unit-async-storage.external'
import { translator, type Dict, type Translate } from './translate'
import { COMMUNITY_NAME } from '@/core/lib/instance'
import { LANG_COOKIE, pickLang, type Lang } from './languages'

declare global { interface Window { __dict?: Dict } }

const ready = new Map<Lang, Translate>()

export function currentLang(): Lang {
  if (typeof window !== 'undefined') return pickLang(document.documentElement.dataset.lang, null)
  try {
    const store = workUnitAsyncStorage.getStore() as { cookies?: { get?: (n: string) => { value: string } | undefined }; headers?: { get?: (n: string) => string | null } } | undefined
    if (typeof store?.cookies?.get !== 'function') return 'en'
    return pickLang(store.cookies.get(LANG_COOKIE)?.value, store.headers?.get?.('accept-language'))
  } catch { return 'en' }
}

/** In the browser: the script in <head> brought it. If that hasn't run yet, wait for it: drawing in English first would
 *  not match what the server sent */
function browserDict(lang: Lang): Dict {
  if (window.__dict) return window.__dict
  try {
    const src = document.documentElement.dataset.dict
    const req = new XMLHttpRequest()
    req.open('GET', src || `/api/i18n/${lang}`, false)
    req.send()
    if (req.status === 200) window.__dict = JSON.parse(req.responseText.slice(req.responseText.indexOf('{'), req.responseText.lastIndexOf('}') + 1))
  } catch { /* no dictionary: English */ }
  return (window.__dict ??= {})
}

/** The translator for what's being drawn, or null in English */
export function current(): Translate | null {
  const lang = currentLang()
  if (lang === 'en') return null
  let t = ready.get(lang)
  if (!t) {
    let dict: Dict
    if (typeof window !== 'undefined') dict = browserDict(lang)
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    else dict = (require('./dicts') as typeof import('./dicts')).DICTS[lang]
    t = translator(dict, [COMMUNITY_NAME])
    ready.set(lang, t)
  }
  return t
}

/** For text that isn't drawn by React: a browser dialog, a file's name. On the page itself nobody needs this */
export function tr(text: string): string {
  return current()?.(text) ?? text
}
