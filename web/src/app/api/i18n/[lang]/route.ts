import { DICTS } from '@/core/i18n/dicts'
import { isLang } from '@/core/i18n/languages'

/** One language's dictionary, as the script a page loads before it wakes up (layout.tsx). Its address changes with it */
export async function GET(_req: Request, { params }: { params: Promise<{ lang: string }> }) {
  const { lang } = await params
  if (!isLang(lang) || lang === 'en') return new Response('Not found', { status: 404 })
  const json = JSON.stringify(DICTS[lang]).replace(/</g, '\\u003c').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029')
  return new Response(`window.__dict=${json};`, {
    headers: { 'Content-Type': 'text/javascript; charset=utf-8', 'Cache-Control': 'public, max-age=31536000, immutable' },
  })
}
