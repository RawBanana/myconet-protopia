import { NextResponse, type NextRequest } from 'next/server'
import { createClient } from '@/core/lib/supabase/server'
import { createServiceClient } from '@/core/lib/supabase/service'

/**
 * "Email me a sign-in link": a link that signs someone in without their password (Roux, 21 Dec). Like "Forgot
 * password?" (../forgot), it goes through the portal's server so each request is recorded in auth_email_log. Only
 * existing accounts get one: new people sign up through Join.
 */
export async function POST(request: NextRequest) {
  const body = await request.json().catch(() => null) as { email?: unknown } | null
  const email = typeof body?.email === 'string' ? body.email.trim() : ''
  if (!email || email.length > 320 || !email.includes('@')) {
    return NextResponse.json({ error: 'Enter the email address you signed up with.' }, { status: 400 })
  }

  const supabase = await createClient()
  const origin = new URL(request.url).origin
  // emailRedirectTo is for an email that still carries {{ .ConfirmationURL }}: Supabase sends it on to
  // /auth/callback with a ?code=, which the server trades for a session. The Protopia template links to
  // /auth/magic with the token instead (instance/auth-emails/build.ts)
  const { error } = await supabase.auth.signInWithOtp({
    email,
    options: { shouldCreateUser: false, emailRedirectTo: `${origin}/auth/callback` },
  })
  // No account for this address: Supabase refuses (signups are off for links). Say the same as for an account,
  // so the form doesn't tell anyone which addresses have one; the log shows the team what happened
  const noAccount = !!error && (error.code === 'otp_disabled' || /signups not allowed/i.test(error.message))

  try {
    await createServiceClient().rpc('auth_email_log_add', {
      p_secret: process.env.CALENDAR_SYNC_SECRET ?? null, p_kind: 'magic', p_email: email,
      p_ok: !error, p_error: error ? `${error.status ?? ''} ${error.message}`.trim() : null,
    })
  } catch { /* no service key: nothing logged */ }

  if (error && !noAccount) {
    const message = error.status === 429
      ? 'Too many requests. Wait a minute and try again.'
      : error.message
    return NextResponse.json({ error: message }, { status: error.status && error.status < 500 ? error.status : 502 })
  }
  return NextResponse.json({ ok: true })
}
