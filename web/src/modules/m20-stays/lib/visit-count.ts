/**
 * Counting visits to the portal's public pages (/book, /join, /coming-up) in the community website's Google Analytics
 * (`stays.googleAnalyticsId` in the instance config; empty = off, nothing is loaded). The website asks each visitor.
 * Their yes arrives in one of two ways: `_gl` in the link, when the website is on another domain, or the website's own
 * `protopia_count=yes` cookie, when it shares this domain. Without a yes nothing loads and no cookie is set.
 * What's counted: the page, how it was reached (`via`) and that a request was sent. Never a name, email, phone or date.
 */
const KEPT = ['via', 'apprentice', 'room']

export const goodAnalyticsId = (id: unknown): string => (typeof id === 'string' && /^G-[A-Z0-9]{6,14}$/.test(id) ? id : '')

/** This visitor said yes on the website. A no in the cookie wins over an old link */
export function saidYes(search: string, cookies: string): boolean {
  const said = /(?:^|;\s*)protopia_count=(yes|no)(?:;|$)/.exec(cookies)?.[1]
  return said ? said === 'yes' : !!new URLSearchParams(search).get('_gl')
}

/** The address as it's counted: only the parts that say which page this is. A member's name in `via` stays out */
export function countedAddress(href: string): string {
  const url = new URL(href)
  const kept = new URLSearchParams()
  for (const k of KEPT) {
    const v = url.searchParams.get(k)
    if (v) kept.set(k, k === 'via' && v.toLowerCase().startsWith('member:') ? 'member' : v)
  }
  const q = kept.toString()
  return url.origin + url.pathname + (q ? `?${q}` : '')
}

/** Where they came from, as the website only (`https://x.test`): a page inside the portal can have a private link in it */
export function countedReferrer(referrer: string): string {
  try { return referrer ? new URL(referrer).origin + '/' : '' } catch { return '' }
}
