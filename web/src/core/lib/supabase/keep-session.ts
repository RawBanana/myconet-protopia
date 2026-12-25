/**
 * Stays signed in when Supabase Auth has a bad moment.
 *
 * An access token lasts an hour; the next visit trades the refresh token for a new one. Supabase's client reads any
 * answer but 502–504 as "this session is over" and deletes its cookies, also when the answer only means "not now": too
 * busy (429), two pages asking at once (409), the database not answering (500). The session was still good, but the
 * person had to sign in again (Roux, 25 Dec 2026).
 */

/** "Not now", as opposed to "this session is over" (400, 401, 403) */
export const isTemporary = (status: number) => status === 408 || status === 409 || status === 429 || status >= 500

const isRefresh = (input: RequestInfo | URL) => {
  const url = input instanceof Request ? input.url : String(input)
  return url.includes('/auth/v1/token') && url.includes('grant_type=refresh_token')
}

/** In the browser: "not now" reads as 503, which Supabase's client tries again by itself and never signs out for */
export const browserFetch: typeof fetch = async (input, init) => {
  const res = await fetch(input, init)
  return isRefresh(input) && isTemporary(res.status) ? new Response(null, { status: 503 }) : res
}

/**
 * On the server, one per request: tries a refresh again twice, quickly, then gives up. `unsure()` is then true: whoever
 * writes the cookies leaves them as they are, so the next visit can try again. (Not 503 here: Supabase's client would
 * keep trying for half a minute with the person waiting.)
 */
export function serverAuth(waits: number[] = [250, 750], ask: typeof fetch = (input, init) => fetch(input, init)) {
  let unsure = false
  const steady: typeof fetch = async (input, init) => {
    if (!isRefresh(input)) return ask(input, init)
    for (const wait of [...waits, null]) {
      const res = await ask(input, { ...init, signal: AbortSignal.timeout(8000) }).catch(() => null)
      if (res && !isTemporary(res.status)) { unsure = false; return res }
      if (wait !== null) await new Promise(r => setTimeout(r, wait))
    }
    unsure = true
    return Response.json({ error_code: 'unexpected_failure', msg: 'Sign-in check unavailable' }, { status: 500 })
  }
  return { fetch: steady, unsure: () => unsure }
}

/** Supabase's session cookies (in pieces .0, .1… when long), not the short-lived code of a sign-in under way */
export const isSessionCookie = (name: string) => /^sb-.+-auth-token(\.\d+)?$/.test(name)
