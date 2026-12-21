'use client'
import { Suspense, useState } from 'react'
import { createClient } from '@/core/lib/supabase/client'
import { useRouter, useSearchParams } from 'next/navigation'
import { Loader2 } from '@/core/components/v4/lucide-compat'
import { COMMUNITY_NAME } from '@/core/lib/instance'
import { AuthFrame, AuthHead } from '../AuthReview'
import { MAGIC_NEXT_KEY } from './next'

/**
 * Where the sign-in link from the email lands (?token_hash=, instance/auth-emails/build.ts). The link is spent only
 * when the button is pressed, so a mail scanner opening it first can't use it up, and it works in any browser.
 */
function MagicSignIn() {
  const supabase = createClient()
  const router = useRouter()
  const searchParams = useSearchParams()
  const tokenHash = searchParams.get('token_hash')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState(tokenHash ? '' : 'This page needs the link from your sign-in email. Ask for a new one below.')

  async function signIn() {
    if (!tokenHash) return
    setLoading(true)
    setError('')
    const { error } = await supabase.auth.verifyOtp({ token_hash: tokenHash, type: 'email' })
    if (error) {
      setError('This sign-in link has expired or was already used. Links work once, for an hour. Ask for a new one below.')
      setLoading(false)
      return
    }
    let next = '/home'
    try {
      const kept = window.localStorage.getItem(MAGIC_NEXT_KEY)
      window.localStorage.removeItem(MAGIC_NEXT_KEY)
      if (kept && kept.startsWith('/') && !kept.startsWith('//') && !kept.startsWith('/\\') && !kept.startsWith('/auth')) next = kept
    } catch { /* private mode: Home */ }
    router.push(next)
    router.refresh()
  }

  return (
    <>
      <AuthHead title="Sign in" sub={`Welcome back to ${COMMUNITY_NAME}.`} />
      {error ? (
        <>
          <p className="arv__error" role="alert">{error}</p>
          <button type="button" className="arv__btn arv__btn--secondary" onClick={() => router.push('/auth/login?mode=magic')}>Get a new link</button>
        </>
      ) : (
        <button type="button" className="arv__btn" onClick={signIn} disabled={loading}>{loading ? 'Signing in…' : 'Sign me in'}</button>
      )}
    </>
  )
}

export default function MagicPage() {
  return (
    <AuthFrame about={false}>
      <Suspense fallback={<div className="arv__spin"><Loader2 className="animate-spin" size={24} /></div>}>
        <MagicSignIn />
      </Suspense>
    </AuthFrame>
  )
}
