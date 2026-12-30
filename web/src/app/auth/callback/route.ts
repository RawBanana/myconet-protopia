import { createClient } from '@/core/lib/supabase/server'
import { NextResponse } from 'next/server'
import type { NextRequest } from 'next/server'
import { JOIN_AT_ONCE } from '@/core/lib/instance'
import { inviteCode } from '@/modules/chat/lib'
import { safePath } from '@/core/lib/secret'
import { createServiceClient } from '@/core/lib/supabase/service'
import { justConfirmed, noticeNewAccount } from '@/modules/m20-stays/lib/signup-notice'

export async function GET(request: NextRequest) {
  const { searchParams, origin } = new URL(request.url)
  const code = searchParams.get('code')
  const onboarding = searchParams.get('onboarding')
  // Only a path on this site: anything else ("@other.site", "//other.site") would send a signed-in person away
  const redirectTo = safePath(searchParams.get('redirectTo'))

  if (code) {
    const supabase = await createClient()
    const { data, error } = await supabase.auth.exchangeCodeForSession(code)
    if (!error) {
      // A sign-up's confirmation link: the team hears about the new account (stays.signupEmail)
      if (onboarding && data.user && justConfirmed(data.user)) {
        try { noticeNewAccount(createServiceClient(), data.user, false) } catch { /* no service key: no email */ }
      }
      // New signups set up their profile in the real editor; with the design review they land on
      // My dashboard, whose next step is Start joining (design/decisions.md #25, #68)
      // Joining at once: back to the onboarding, at the photo screen (decision #107)
      // Signed up from a chat group's link: back to that group, not into the onboarding (modules/chat/InvitePage.tsx)
      const group = onboarding ? inviteCode(data.user?.user_metadata?.chat_invite) : null
      const dest = group ? `/chat/invite/${group}` : onboarding ? (JOIN_AT_ONCE ? '/join?step=photo' : '/dashboard') : redirectTo
      return NextResponse.redirect(`${origin}${dest}`)
    }
    return NextResponse.redirect(`${origin}/auth/login?error=auth_failed`)
  }

  // No ?code=: a link Supabase sent without PKCE (a resent confirmation) carries
  // #access_token= instead, which only the browser sees. The browser keeps the #part
  // across this redirect, and the sign-in page finishes signing in from it.
  return NextResponse.redirect(`${origin}/auth/login${onboarding ? '?onboarding=1' : ''}`)
}
