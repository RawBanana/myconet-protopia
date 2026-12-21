'use client'
import { Suspense, useEffect, useState } from 'react'
import { createClient } from '@/core/lib/supabase/client'
import { useRouter, useSearchParams } from 'next/navigation'
import { Loader2 } from '@/core/components/v4/lucide-compat'
import { AuthField, AuthFrame, AuthHead, AuthNotice } from '../AuthReview'
import { CLAIM_KEY } from '@/modules/m05-join/join-now-screens'

// The #part the page was opened with, read as it loads: the Supabase client signs in from an #access_token= by
// itself as it starts and then clears it, which could happen before the page's own effect reads it. Used once
// (only when this page is the one opened, not when its code is fetched ahead for another page)
let arrivalHash = typeof window !== 'undefined' && window.location.pathname === '/auth/reset-password' ? window.location.hash : ''

function ResetPasswordForm() {
  const supabase = createClient()
  const router = useRouter()
  const searchParams = useSearchParams()

  const [ready, setReady] = useState(false)
  const [error, setError] = useState('')
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [loading, setLoading] = useState(false)
  const [done, setDone] = useState(false)
  const [verified, setVerified] = useState(false)

  // A ?token_hash= link (the reset email) is only spent when the new password is sent, so a mail
  // scanner opening the link first can't use it up, and it works in any browser
  const tokenHash = searchParams.get('token_hash')

  useEffect(() => {
    // Links arrive as ?token_hash= (the reset email), ?code= (older emails, asked for on this
    // site) or #access_token= (sent by an admin); a failed link carries error_description instead
    const hash = new URLSearchParams((arrivalHash || window.location.hash).slice(1))
    arrivalHash = ''
    const code = searchParams.get('code')
    const failed = hash.get('error_description') ?? searchParams.get('error_description')
    const expired = 'This reset link has expired or was already used. Links work once, for an hour. Request a new one below.'

    if (failed) { setError(expired); return }
    if (tokenHash) { setReady(true); return }
    if (hash.get('access_token') && hash.get('refresh_token')) {
      supabase.auth.setSession({ access_token: hash.get('access_token')!, refresh_token: hash.get('refresh_token')! })
        .then(({ error }) => {
          window.history.replaceState(null, '', window.location.pathname)
          if (error) setError(expired)
          else setReady(true)
        })
      return
    }
    if (!code) { setError('This page needs the link from your reset email. Request a new one below.'); return }
    // The browser client trades a ?code= for a session by itself as it starts (detectSessionInUrl).
    // Trading it a second time here always failed, which showed "expired" on every fresh link:
    // wait for its start (getSession does), and only trade the code if it didn't
    ;(async () => {
      const { data } = await supabase.auth.getSession()
      if (data.session) { window.history.replaceState(null, '', window.location.pathname); setReady(true); return }
      const { error } = await supabase.auth.exchangeCodeForSession(code)
      if (!error) { setReady(true); return }
      setError(/verifier/i.test(error.message)
        ? 'This link has to be opened in the same browser you asked for it from. Open it there, or request a new one below.'
        : expired)
    })()
  }, [])

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (password !== confirm) { setError("Passwords don't match"); return }
    if (password.length < 6) { setError('Password must be at least 6 characters'); return }
    setError('')
    setLoading(true)
    // Once spent, the link's session stays: a second try (say the password was refused) skips it
    if (tokenHash && !verified) {
      const { error: linkError } = await supabase.auth.verifyOtp({ token_hash: tokenHash, type: 'recovery' })
      if (linkError) {
        setReady(false)
        setError('This reset link has expired or was already used. Links work once, for an hour. Request a new one below.')
        setLoading(false)
        return
      }
      setVerified(true)
    }
    const { error } = await supabase.auth.updateUser({ password })
    if (error) {
      setError(error.message)
    } else {
      setDone(true)
      // Signing up with an address that was already known (a guest who booked) sends this link: it makes the
      // profile theirs, and the onboarding carries on (JoinNow, CLAIM_KEY)
      let claim = false
      try { claim = window.localStorage.getItem(CLAIM_KEY) === '1'; window.localStorage.removeItem(CLAIM_KEY) } catch { /* private mode */ }
      setTimeout(() => router.push(claim ? '/join' : '/members'), 2000)
    }
    setLoading(false)
  }

  // Design review (#65–#67): the same states in the white card; only the look and a few words differ
  if (done) return (
    <AuthNotice icon="check-circle" title="Password updated">
      <p>Taking you on…</p>
    </AuthNotice>
  )
  return (
    <>
      <AuthHead title="Set a new password" />
      {error && !ready ? (
        <>
          <p className="arv__error" role="alert">{error}</p>
          <button type="button" className="arv__btn arv__btn--secondary" onClick={() => router.push('/auth/login?mode=forgot')}>Request a new link</button>
        </>
      ) : !ready ? (
        <div className="arv__spin"><Loader2 className="animate-spin" size={24} /></div>
      ) : (
        <form onSubmit={handleSubmit} className="arv__form">
          <AuthField id="new-password" label="New password">
            <input id="new-password" className="arv__input" type="password" autoComplete="new-password" required value={password} onChange={e => setPassword(e.target.value)} placeholder="At least 6 characters" />
          </AuthField>
          <AuthField id="confirm-password" label="Confirm password">
            <input id="confirm-password" className="arv__input" type="password" autoComplete="new-password" required value={confirm} onChange={e => setConfirm(e.target.value)} placeholder="The same again" />
          </AuthField>
          {error && <p className="arv__error" role="alert">{error}</p>}
          <button type="submit" className="arv__btn" disabled={loading}>{loading ? 'Updating…' : 'Update password'}</button>
        </form>
      )}
    </>
  )
}

export default function ResetPasswordPage() {
  return (
    <AuthFrame about={false}>
      <Suspense fallback={<div className="arv__spin"><Loader2 className="animate-spin" size={24} /></div>}>
        <ResetPasswordForm />
      </Suspense>
    </AuthFrame>
  )
}
