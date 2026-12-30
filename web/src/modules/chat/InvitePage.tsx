'use client'
import { useState } from 'react'
import { AuthField, AuthFrame, AuthNotice } from '@/app/auth/AuthReview'
import { createClient } from '@/core/lib/supabase/client'
import { COMMUNITY_NAME } from '@/core/lib/instance'
import { chatDb } from './live'

export interface Invite { name: string; about: string; outside: boolean; slug: string | null; may: boolean }

/**
 * Where a chat group's link lands. Someone from outside makes an account with a name, an email and a password and comes back
 * here from the confirmation email (the code travels in the sign-up itself, so it works in any browser); they aren't joined to
 * the community by it. An open group's link is for people who are in the community already.
 */
export default function InvitePage({ code, invite, signedIn }: { code: string; invite: Invite | null; signedIn: boolean }) {
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [sent, setSent] = useState<false | 'sent' | 'again'>(false)
  const here = `/chat/invite/${code}`
  const login = `/auth/login?next=${encodeURIComponent(here)}`
  const supabase = createClient()
  const options = { emailRedirectTo: typeof window === 'undefined' ? '' : `${window.location.origin}/auth/callback?onboarding=1` }

  const enter = async () => {
    setBusy(true); setError('')
    const { data, error: e } = await chatDb().rpc('chat_invite_enter', { p_invite: code })
    if (e) { setError(e.message); setBusy(false); return }
    window.location.assign(`/chat?t=${data as string}`)
  }
  const signUp = async (e: React.FormEvent) => {
    e.preventDefault()
    const [first, ...rest] = name.trim().split(/\s+/)
    if (!first) { setError('Add your name.'); return }
    if (password.length < 6) { setError('Use at least 6 characters for the password.'); return }
    setBusy(true); setError('')
    const { data, error: err } = await supabase.auth.signUp({ email: email.trim(), password, options: { ...options, data: { first_name: first, last_name: rest.join(' '), chat_invite: code } } })
    if (err) { setBusy(false); setError(err.status === 429 ? 'Too many tries just now. Wait a minute and try again.' : err.message); return }
    if (data.session) { await enter(); return }
    setBusy(false)
    if (data.user?.identities?.length === 0) setError('That email already has an account. Sign in below.')
    else setSent('sent')
  }
  const again = async () => {
    setError('')
    const { error: err } = await supabase.auth.resend({ type: 'signup', email: email.trim(), options })
    if (err) setError(err.status === 429 ? 'Too many emails just now. Wait a minute and try again.' : err.message); else setSent('again')
  }

  if (!invite) return (
    <AuthFrame><AuthNotice icon="link" title="This link doesn’t work any more">
      <p>Ask the person who sent it for a new one.</p>
      <a className="arv__btn arv__btn--secondary" href={signedIn ? '/chat' : '/'}>{signedIn ? 'Open the chat' : `About ${COMMUNITY_NAME}`}</a>
    </AuthNotice></AuthFrame>
  )
  if (sent) return (
    <AuthFrame><AuthNotice icon="mail" title="Check your email">
      <p>We sent a link to <strong translate="no">{email}</strong>. Open it and you’re back at this group.</p>
      <p className="arv__meta">Nothing after a few minutes? Check spam. {sent === 'again' ? 'We sent it again.' : <button type="button" className="arv__link" onClick={() => void again()}>Send it again</button>}</p>
      {error && <p className="arv__error" role="alert">{error}</p>}
    </AuthNotice></AuthFrame>
  )
  return (
    <AuthFrame>
      <div className="arv__head">
        <p className="arv__sub">You’re invited to a group in the {COMMUNITY_NAME} chat</p>
        <h1 className="arv__title" translate="no">{invite.name}</h1>
        {invite.about && <p className="arv__sub" translate="no">{invite.about}</p>}
      </div>
      {signedIn ? (invite.may ? <>
        {error && <p className="arv__error" role="alert">{error}</p>}
        <button type="button" className="arv__btn" disabled={busy} onClick={() => void enter()}>{busy ? 'One moment…' : 'Join the group'}</button>
      </> : <Community />)
        : invite.outside ? <>
          <form onSubmit={signUp} className="arv__form">
            <AuthField id="inv-name" label="Name"><input id="inv-name" className="arv__input" autoComplete="name" required maxLength={120} value={name} onChange={e => setName(e.target.value)} /></AuthField>
            <AuthField id="inv-email" label="Email"><input id="inv-email" className="arv__input" type="email" autoComplete="email" required value={email} onChange={e => setEmail(e.target.value)} placeholder="you@example.com" /></AuthField>
            <AuthField id="inv-password" label="Password"><input id="inv-password" className="arv__input" type="password" autoComplete="new-password" required value={password} onChange={e => setPassword(e.target.value)} placeholder="At least 6 characters" /></AuthField>
            {error && <p className="arv__error" role="alert">{error}</p>}
            <button type="submit" className="arv__btn" disabled={busy}>{busy ? 'One moment…' : 'Come in'}</button>
          </form>
          <p className="arv__switch">Already have an account? <a className="arv__link" href={login}>Sign in</a></p>
        </> : <><Community /><p className="arv__switch">Already have an account? <a className="arv__link" href={login}>Sign in</a></p></>}
    </AuthFrame>
  )
}

const Community = () => <>
  <p className="arv__sub" style={{ textAlign: 'center', marginBottom: 16 }}>This group is for people in the community. Join first, then open this link again.</p>
  <a className="arv__btn" href="/join?step=signup">Join {COMMUNITY_NAME}</a>
</>
