import { createServerClient } from '@supabase/ssr'
import type { Database } from '@/core/types/supabase'
import type { User } from '@supabase/supabase-js'
import { cache } from 'react'
import { cookies } from 'next/headers'
import { serverAuth } from './keep-session'

/**
 * The signed-in person's client. One per page render (React's cache), so the layout and the page share it, and with it
 * everything loaded once per request (circles, branding, their tier and stay). API routes get a new one each call.
 *
 * `auth.getUser()` reads the person from their session token after checking its signature here (getClaims: the project
 * signs with an ES256 key), instead of asking Supabase Auth over the network each time; the layout, the middleware and
 * the page each asked. The difference: someone signed out or deleted elsewhere counts as signed in until their token
 * ends (an hour at most), as the database itself already treats it. What they may do is still read from their profile
 * each time. `getUser(token)` asks Supabase Auth as before.
 */
export const createClient = cache(async () => {
  const cookieStore = await cookies()
  const auth = serverAuth()
  const client = createServerClient<Database>(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      global: { fetch: auth.fetch },
      cookies: {
        getAll() { return cookieStore.getAll() },
        setAll(cookiesToSet) {
          if (auth.unsure()) return // couldn't check the session: keep it
          try {
            cookiesToSet.forEach(({ name, value, options }) =>
              cookieStore.set(name, value, options)
            )
          } catch {}
        },
      },
    }
  )
  const ask = client.auth.getUser.bind(client.auth)
  client.auth.getUser = async (jwt?: string) => {
    if (jwt) return ask(jwt)
    const { data } = await client.auth.getClaims()
    // No valid session: Supabase's own answer (no user, and the reason) without a trip when there's no session at all
    return data?.claims ? { data: { user: userOf(data.claims) }, error: null } : ask()
  }
  return client
})

/** What the token says about the person: id, email and metadata (not their sign-in history, which only Auth knows) */
function userOf(c: { sub: string } & Record<string, unknown>): User {
  return {
    id: c.sub, aud: String(c.aud ?? ''), role: c.role as string | undefined, email: c.email as string | undefined, phone: c.phone as string | undefined,
    app_metadata: (c.app_metadata ?? {}) as User['app_metadata'], user_metadata: (c.user_metadata ?? {}) as User['user_metadata'],
    is_anonymous: c.is_anonymous === true, created_at: '',
  }
}
