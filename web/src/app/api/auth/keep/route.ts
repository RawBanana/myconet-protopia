import { NextResponse, type NextRequest } from 'next/server'
import { DEFAULT_COOKIE_OPTIONS } from '@supabase/ssr'
import { isSessionCookie } from '@/core/lib/supabase/keep-session'

/** Writes the browser's own session cookies again, unchanged, from the server: Safari then keeps them for as long as
 *  they say instead of seven days. Gives nothing the browser didn't send (core/lib/supabase/client.ts calls it) */
export function GET(request: NextRequest) {
  const res = new NextResponse(null, { status: 204, headers: { 'Cache-Control': 'no-store' } })
  for (const { name, value } of request.cookies.getAll()) {
    if (value && isSessionCookie(name)) res.cookies.set(name, value, DEFAULT_COOKIE_OPTIONS)
  }
  return res
}
