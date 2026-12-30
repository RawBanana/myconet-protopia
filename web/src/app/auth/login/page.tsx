'use client'
import { useEffect, useState } from 'react'
import { createClient } from '@/core/lib/supabase/client'
import { usePathname, useRouter } from 'next/navigation'
import { COMMUNITY_NAME, JOIN_AT_ONCE } from '@/core/lib/instance'
import { AuthField, AuthFrame, AuthHead, AuthNotice } from '../AuthReview'
import { knownGuest } from '@/modules/m20-stays/lib/known-guest'
import { MAGIC_NEXT_KEY } from '../magic/next'
import { inviteCode } from '@/modules/chat/lib'

// The #part the page was opened with, read as it loads: the Supabase client signs in from an #access_token= by
// itself as it starts and then clears it, which could happen before the page's own effect reads it. Used once
// (only when this page is the one opened, not when its code is fetched ahead for another page)
let arrivalHash = typeof window !== 'undefined' && window.location.pathname === '/auth/login' ? window.location.hash : ''

type Mode = 'login' | 'register' | 'forgot' | 'magic'

/**
 * Where to go once signed in: the page that sent them here (?next= from a page that needs the team, ?redirectTo= from
 * the middleware), only when it's a path on this site, else Home (the review of 9 Dec: a stay link from an email lost
 * its way at sign-in)
 */
function afterSignIn(): string {
  const q = new URLSearchParams(window.location.search)
  const to = q.get('next') ?? q.get('redirectTo') ?? ''
  return to.startsWith('/') && !to.startsWith('//') && !to.startsWith('/\\') && !to.startsWith('/auth') ? to : '/home'
}

export default function AuthPage() {
  // Design review: /auth/signup opens Create account here (#65); without it /auth/signup still redirects to sign in
  const pathname = usePathname()
  const [mode, setMode] = useState<Mode>(pathname === '/auth/signup' ? 'register' : 'login')
  // ?mode=forgot (from the reset page), ?mode=magic (from the sign-in link page) or ?mode=register (from a public profile)
  useEffect(() => {
    const m = new URLSearchParams(window.location.search).get('mode')
    if (m === 'register' && JOIN_AT_ONCE) { window.location.replace('/join?step=signup'); return }
    if (m === 'forgot' || m === 'magic' || m === 'register') setMode(m)
  }, [])
  // Sent here by a link to the chat (from the WhatsApp group, say): many of them have no account yet
  const [forChat, setForChat] = useState(false)
  useEffect(() => { setForChat(/^\/chat(\?|$)/.test(afterSignIn())) }, []) // eslint-disable-line react-hooks/set-state-in-effect -- only the browser knows the address
  const supabase = createClient()
  const router = useRouter()

  const [loginEmail, setLoginEmail] = useState('')
  const [loginPassword, setLoginPassword] = useState('')
  const [loginError, setLoginError] = useState('')
  const [loginLoading, setLoginLoading] = useState(false)
  // Someone who opened their stay's private link on this device: their email is filled in (m20-stays/lib/known-guest.ts)
  useEffect(() => { const g = knownGuest(); if (g) setLoginEmail(e => e || g.email) }, [])

  const [regEmail, setRegEmail] = useState('')
  const [regPassword, setRegPassword] = useState('')
  const [regConfirm, setRegConfirm] = useState('')
  const [regFirstName, setRegFirstName] = useState('')
  const [regError, setRegError] = useState('')
  const [regLoading, setRegLoading] = useState(false)
  const [regSent, setRegSent] = useState(false)
  // Supabase answers a sign-up for an address that already has an account with a
  // user and no error, but sends nothing: say so instead of "Check your inbox"
  const [regExists, setRegExists] = useState(false)

  // Sending the confirmation email again (after sign-up, or when sign-in says it isn't confirmed)
  const [loginUnconfirmed, setLoginUnconfirmed] = useState(false)
  const [resendState, setResendState] = useState<'idle' | 'sending' | 'sent'>('idle')
  const [resendError, setResendError] = useState('')

  const [forgotEmail, setForgotEmail] = useState('')
  const [forgotError, setForgotError] = useState('')
  const [forgotLoading, setForgotLoading] = useState(false)
  const [forgotSent, setForgotSent] = useState(false)

  // Sign in with a link by email instead of a password (Roux, 21 Dec: for people who don't know their password)
  const [magicEmail, setMagicEmail] = useState('')
  const [magicError, setMagicError] = useState('')
  const [magicLoading, setMagicLoading] = useState(false)
  const [magicSent, setMagicSent] = useState(false)
  const toMagic = (email: string) => { setMagicEmail(m => m || email); setMode('magic') }

  // A resent confirmation link lands here (via /auth/callback) as #access_token=:
  // Supabase's resend has no PKCE code. The address is confirmed by now, so sign in
  // and carry on as a normal confirmation would.
  useEffect(() => {
    const hash = new URLSearchParams((arrivalHash || window.location.hash).slice(1))
    arrivalHash = ''
    const onboarding = new URLSearchParams(window.location.search).get('onboarding')
    const expired = 'That link has expired or was already used. Sign in with your email and password; if your email isn’t confirmed yet, you can ask for a new link here, or get a sign-in link by email.'
    const access_token = hash.get('access_token'), refresh_token = hash.get('refresh_token')
    const failed = hash.get('error_description')
    if (!failed && !(access_token && refresh_token)) return
    const signIn = failed
      ? Promise.resolve({ data: null, error: true })
      : supabase.auth.setSession({ access_token: access_token!, refresh_token: refresh_token! })
    signIn.then(({ data, error }) => {
      window.history.replaceState(null, '', window.location.pathname)
      if (error) setLoginError(expired)
      // Design review: a new account lands on My dashboard, whose next step is Start joining (#25, #68)
      else { const group = onboarding ? inviteCode(data?.user?.user_metadata?.chat_invite) : null; router.push(group ? `/chat/invite/${group}` : onboarding ? (JOIN_AT_ONCE ? '/join?step=photo' : '/dashboard') : afterSignIn()); router.refresh() }
    })
  }, []) // eslint-disable-line react-hooks/exhaustive-deps -- once, on arrival

  async function handleLogin(e: React.FormEvent) {
    e.preventDefault()
    setLoginError('')
    setLoginUnconfirmed(false)
    setResendState('idle'); setResendError('')
    setLoginLoading(true)
    const { error } = await supabase.auth.signInWithPassword({ email: loginEmail, password: loginPassword })
    if (error) {
      setLoginError(error.message)
      setLoginUnconfirmed(error.code === 'email_not_confirmed')
    } else { router.push(afterSignIn()); router.refresh() }
    setLoginLoading(false)
  }

  async function resendConfirmation(email: string) {
    setResendError('')
    setResendState('sending')
    const { error } = await supabase.auth.resend({
      type: 'signup',
      email,
      options: { emailRedirectTo: `${location.origin}/auth/callback?onboarding=1` },
    })
    if (error) {
      setResendError(error.status === 429 ? 'Too many emails just now. Wait a minute and try again.' : error.message)
      setResendState('idle')
    } else setResendState('sent')
  }

  async function handleRegister(e: React.FormEvent) {
    e.preventDefault()
    setRegError('')
    setRegExists(false)
    setResendState('idle'); setResendError('')
    if (regPassword !== regConfirm) { setRegError("Passwords don't match"); return }
    if (regPassword.length < 6) { setRegError('Password must be at least 6 characters'); return }
    setRegLoading(true)
    const { data, error } = await supabase.auth.signUp({
      email: regEmail,
      password: regPassword,
      options: {
        data: { first_name: regFirstName },
        emailRedirectTo: `${location.origin}/auth/callback?onboarding=1`,
      },
    })
    if (error) { setRegError(error.message) }
    else if (data.user && data.user.identities?.length === 0) { setRegExists(true) }
    else if (data.user && !data.session) { setRegSent(true) }
    else { router.push('/home'); router.refresh() }
    setRegLoading(false)
  }

  async function handleForgot(e: React.FormEvent) {
    e.preventDefault()
    setForgotError('')
    setForgotLoading(true)
    // Through the portal's server, which records the request for admins (auth_email_log)
    try {
      const resp = await fetch('/api/auth/forgot', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: forgotEmail }) })
      const data = await resp.json().catch(() => ({})) as { error?: string }
      if (!resp.ok) setForgotError(data.error || 'The reset email couldn’t be sent. Try again in a minute.')
      else setForgotSent(true)
    } catch {
      setForgotError('Couldn’t reach the portal. Check your connection and try again.')
    }
    setForgotLoading(false)
  }

  async function handleMagic(e: React.FormEvent) {
    e.preventDefault()
    setMagicError('')
    setMagicLoading(true)
    // Where to land once the link is followed; kept in this browser, the link itself carries no page
    try { window.localStorage.setItem(MAGIC_NEXT_KEY, afterSignIn()) } catch { /* private mode: Home */ }
    try {
      const resp = await fetch('/api/auth/magic', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: magicEmail }) })
      const data = await resp.json().catch(() => ({})) as { error?: string }
      if (!resp.ok) setMagicError(data.error || 'The sign-in email couldn’t be sent. Try again in a minute.')
      else setMagicSent(true)
    } catch {
      setMagicError('Couldn’t reach the portal. Check your connection and try again.')
    }
    setMagicLoading(false)
  }

  // Design review (#65–#68): one job per page in a white card, the community's sentence under it, no feature
  // lists or side panel. Same state, handlers and messages as below; only the look and a few words differ.
  const backToSignIn = (reset: () => void) => (
    <button type="button" className="arv__btn arv__btn--secondary" onClick={() => { reset(); setMode('login') }}>Back to sign in</button>
  )
  return (
    <AuthFrame>
      {mode === 'login' && (
        <>
          {forChat && JOIN_AT_ONCE
            ? <>
                <AuthHead title="Come into the chat" sub="It’s for everyone in the community. New here? Join first, it takes a few minutes." />
                <a className="arv__btn" href="/join?step=signup">Join and come in</a>
                <p className="arv__switch" style={{ marginBottom: 16 }}>Already have an account? Sign in:</p>
              </>
            : <AuthHead title="Sign in" sub={`Welcome back to ${COMMUNITY_NAME}.`} />}
          <form onSubmit={handleLogin} className="arv__form">
            <AuthField id="login-email" label="Email">
              <input id="login-email" className="arv__input" type="email" autoComplete="email" required value={loginEmail} onChange={e => setLoginEmail(e.target.value)} placeholder="you@example.com" />
            </AuthField>
            <AuthField id="login-password" label="Password"
              aside={<button type="button" className="arv__link arv__link--quiet" onClick={() => setMode('forgot')}>Forgot password?</button>}>
              <input id="login-password" className="arv__input" type="password" autoComplete="current-password" required value={loginPassword} onChange={e => setLoginPassword(e.target.value)} placeholder="Your password" />
            </AuthField>
            {loginError && <p className="arv__error" role="alert">{loginError}</p>}
            {loginUnconfirmed && (
              <p className="arv__note">
                {resendState === 'sent'
                  ? <>A new confirmation link is on its way to <strong>{loginEmail}</strong>. Open it in this browser, then sign in.</>
                  : <>This account’s email isn’t confirmed yet.{' '}
                      <button type="button" className="arv__link" onClick={() => resendConfirmation(loginEmail)} disabled={resendState === 'sending'}>
                        {resendState === 'sending' ? 'Sending…' : 'Send the confirmation link again'}
                      </button></>}
                {resendError && <span className="arv__error" style={{ display: 'block', marginTop: 4 }}>{resendError}</span>}
              </p>
            )}
            <button type="submit" className="arv__btn" disabled={loginLoading}>{loginLoading ? 'Signing in…' : 'Sign in'}</button>
          </form>
          <p className="arv__switch">Don’t know your password? <button type="button" className="arv__link" onClick={() => toMagic(loginEmail)}>Email me a sign-in link</button></p>
          {!(forChat && JOIN_AT_ONCE) && <p className="arv__switch">New here? {JOIN_AT_ONCE
            ? <a className="arv__link" href="/join?step=signup">Sign up</a>
            : <button type="button" className="arv__link" onClick={() => setMode('register')}>Create account</button>}</p>}
        </>
      )}

      {mode === 'register' && (regSent ? (
        <AuthNotice icon="mail" title="Check your inbox">
          <p>We sent a confirmation link to <strong>{regEmail}</strong>. Open it to activate your account.</p>
          <p className="arv__meta">
            Nothing after a few minutes? Check spam, and that the address is right.{' '}
            {resendState === 'sent'
              ? 'We sent it again.'
              : <button type="button" className="arv__link" onClick={() => resendConfirmation(regEmail)} disabled={resendState === 'sending'}>
                  {resendState === 'sending' ? 'Sending…' : 'Send it again'}
                </button>}
          </p>
          {resendError && <p className="arv__error">{resendError}</p>}
          {backToSignIn(() => { setRegSent(false); setResendState('idle'); setResendError('') })}
        </AuthNotice>
      ) : (
        <>
          <AuthHead title="Create account" />
          <form onSubmit={handleRegister} className="arv__form">
            <AuthField id="reg-first" label="First name">
              <input id="reg-first" className="arv__input" autoComplete="given-name" required value={regFirstName} onChange={e => setRegFirstName(e.target.value)} placeholder="Jane" />
            </AuthField>
            <AuthField id="reg-email" label="Email">
              <input id="reg-email" className="arv__input" type="email" autoComplete="email" required value={regEmail} onChange={e => setRegEmail(e.target.value)} placeholder="you@example.com" />
            </AuthField>
            <AuthField id="reg-password" label="Password">
              <input id="reg-password" className="arv__input" type="password" autoComplete="new-password" required value={regPassword} onChange={e => setRegPassword(e.target.value)} placeholder="At least 6 characters" />
            </AuthField>
            <AuthField id="reg-confirm" label="Confirm password">
              <input id="reg-confirm" className="arv__input" type="password" autoComplete="new-password" required value={regConfirm} onChange={e => setRegConfirm(e.target.value)} placeholder="The same again" />
            </AuthField>
            {regError && <p className="arv__error" role="alert">{regError}</p>}
            {regExists && (
              <div className="arv__note">
                <strong>{regEmail}</strong> already has an account, so no email was sent. Sign in instead, or get a reset link if you don’t remember the password.
                <div className="arv__actions">
                  <button type="button" className="arv__link" onClick={() => { setLoginEmail(regEmail); setRegExists(false); setMode('login') }}>Sign in</button>
                  <button type="button" className="arv__link" onClick={() => { setForgotEmail(regEmail); setRegExists(false); setMode('forgot') }}>Send me a reset link</button>
                </div>
              </div>
            )}
            <button type="submit" className="arv__btn" disabled={regLoading}>{regLoading ? 'Creating account…' : 'Create account'}</button>
          </form>
          <p className="arv__switch">Already have an account? <button type="button" className="arv__link" onClick={() => setMode('login')}>Sign in</button></p>
        </>
      ))}

      {mode === 'forgot' && (forgotSent ? (
        <AuthNotice icon="mail" title="Check your inbox">
          <p>If <strong>{forgotEmail}</strong> has an account, a reset link is on its way.</p>
          <p className="arv__meta">Nothing after a few minutes? Check spam, and that this is exactly the address you signed up with (for Gmail, dots count here). Open the link in this same browser.</p>
          {backToSignIn(() => setForgotSent(false))}
        </AuthNotice>
      ) : (
        <>
          <AuthHead title="Reset your password" sub="We’ll email you a link to choose a new one." />
          <form onSubmit={handleForgot} className="arv__form">
            <AuthField id="forgot-email" label="Email">
              <input id="forgot-email" className="arv__input" type="email" autoComplete="email" required value={forgotEmail} onChange={e => setForgotEmail(e.target.value)} placeholder="you@example.com" />
            </AuthField>
            {forgotError && <p className="arv__error" role="alert">{forgotError}</p>}
            <button type="submit" className="arv__btn" disabled={forgotLoading}>{forgotLoading ? 'Sending…' : 'Send reset link'}</button>
          </form>
          <p className="arv__switch">Remembered it? <button type="button" className="arv__link" onClick={() => setMode('login')}>Sign in</button></p>
          <p className="arv__switch">Or skip the password: <button type="button" className="arv__link" onClick={() => toMagic(forgotEmail)}>email me a sign-in link</button></p>
        </>
      ))}

      {mode === 'magic' && (magicSent ? (
        <AuthNotice icon="mail" title="Check your inbox">
          <p>If <strong>{magicEmail}</strong> has an account, a sign-in link is on its way. It works once, for one hour.</p>
          <p className="arv__meta">Nothing after a few minutes? Check spam, and that this is exactly the address you signed up with (for Gmail, dots count here).</p>
          {backToSignIn(() => setMagicSent(false))}
        </AuthNotice>
      ) : (
        <>
          <AuthHead title="Sign in with a link" sub="We’ll email you a link that signs you in, no password needed." />
          <form onSubmit={handleMagic} className="arv__form">
            <AuthField id="magic-email" label="Email">
              <input id="magic-email" className="arv__input" type="email" autoComplete="email" required value={magicEmail} onChange={e => setMagicEmail(e.target.value)} placeholder="you@example.com" />
            </AuthField>
            {magicError && <p className="arv__error" role="alert">{magicError}</p>}
            <button type="submit" className="arv__btn" disabled={magicLoading}>{magicLoading ? 'Sending…' : 'Email me a sign-in link'}</button>
          </form>
          <p className="arv__switch">Know your password? <button type="button" className="arv__link" onClick={() => { setLoginEmail(l => l || magicEmail); setMode('login') }}>Sign in</button></p>
        </>
      ))}
    </AuthFrame>
  )
}
