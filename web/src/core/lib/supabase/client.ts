import { createBrowserClient } from '@supabase/ssr'
import type { Database } from '@/core/types/supabase'
import { browserFetch } from './keep-session'

let watching = false

export function createClient() {
  const client = createBrowserClient<Database>(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    { global: { fetch: browserFetch } }
  )
  // One client per browser page (createBrowserClient keeps it), so one watcher
  if (!watching && typeof window !== 'undefined') {
    watching = true
    // iPhones and Safari drop a cookie written by the page after seven days, but keep one written by the server. Each
    // new session is written by the page, so the server writes the same one again (app/api/auth/keep)
    let kept = ''
    client.auth.onAuthStateChange((event, session) => {
      if ((event !== 'SIGNED_IN' && event !== 'TOKEN_REFRESHED') || !session || session.refresh_token === kept) return
      kept = session.refresh_token
      void fetch('/api/auth/keep', { cache: 'no-store', keepalive: true }).catch(() => { /* the next one does it */ })
    })
  }
  return client
}
