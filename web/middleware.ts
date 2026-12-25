import { createServerClient } from '@supabase/ssr'
import { NextResponse, type NextRequest } from 'next/server'
import { serverAuth } from '@/core/lib/supabase/keep-session'

/** Shown for the few seconds the session can't be checked, instead of the signed-out pages; tries again by itself */
const ONE_MOMENT = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>One moment</title></head><body style="margin:0;min-height:100vh;display:grid;place-items:center;font:16px system-ui,sans-serif;background:#f8f9fd;color:#333"><p>One moment, reconnecting…</p></body></html>`

export async function middleware(request: NextRequest) {
  let supabaseResponse = NextResponse.next({ request })
  const auth = serverAuth()

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      global: { fetch: auth.fetch },
      cookies: {
        getAll() { return request.cookies.getAll() },
        setAll(cookiesToSet) {
          if (auth.unsure()) return // couldn't check the session: keep it
          cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value))
          supabaseResponse = NextResponse.next({ request })
          cookiesToSet.forEach(({ name, value, options }) =>
            supabaseResponse.cookies.set(name, value, options)
          )
        },
      },
    }
  )

  // Checks the session's signature here (and refreshes it when it's about to end) instead of asking Supabase Auth on
  // every request, prefetches included. Only decides a redirect; the database checks the session again on every read
  const { data } = await supabase.auth.getClaims()
  const user = data?.claims ?? null

  if (auth.unsure() && request.method === 'GET' && request.headers.get('sec-fetch-dest') === 'document') {
    return new NextResponse(ONE_MOMENT, {
      status: 503, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'Retry-After': '4', Refresh: '4' },
    })
  }

  // A redirect carries the session's new cookies too, or the browser would keep the ones just used up
  const redirect = (url: URL) => {
    const res = NextResponse.redirect(url)
    supabaseResponse.cookies.getAll().forEach(c => res.cookies.set(c))
    return res
  }

  const path = request.nextUrl.pathname
  const isProtected = ['/profile', '/onboarding'].some(p => path.startsWith(p))
  const isAuthPage = path.startsWith('/auth')

  if (isProtected && !user) {
    const url = request.nextUrl.clone()
    url.pathname = '/auth/login'
    url.searchParams.set('redirectTo', path)
    return redirect(url)
  }

  if (isAuthPage && user) {
    const url = request.nextUrl.clone()
    // Already signed in: the sign-in page isn't needed
    url.pathname = path === '/auth/login' ? '/dashboard' : '/profile/edit'
    if (path === '/auth/login') url.search = ''
    return redirect(url)
  }

  return supabaseResponse
}

export const config = {
  matcher: ['/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)'],
}
