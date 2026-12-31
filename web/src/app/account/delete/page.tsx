'use client'
import { useEffect, useState } from 'react'
import Link from 'next/link'
import { createClient } from '@/core/lib/supabase/client'
import { COMMUNITY_NAME } from '@/core/lib/instance'

/** Ask for your account to be deleted. Both app stores require it in the app, and Google also a page that opens without it */
export default function DeleteAccountPage() {
  const [email, setEmail] = useState<string | null | undefined>(undefined)
  const [asked, setAsked] = useState(false)
  const [sure, setSure] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    void createClient().auth.getUser().then(async ({ data }) => {
      if (data.user) {
        const r = await fetch('/api/account/delete').then(x => x.json()).catch(() => null) as { asked?: boolean } | null
        setAsked(r?.asked === true)
      }
      setEmail(data.user?.email ?? null)
    })
  }, [])

  async function send(method: 'POST' | 'DELETE') {
    setBusy(true); setError('')
    try {
      const r = await fetch('/api/account/delete', { method })
      const got = await r.json().catch(() => ({})) as { error?: string }
      if (!r.ok) setError(got.error ?? 'That didn’t work. Try again in a minute.')
      else { setAsked(method === 'POST'); setSure(false) }
    } catch { setError('Couldn’t reach the portal. Check your connection and try again.') }
    setBusy(false)
  }

  const btn: React.CSSProperties = { width: '100%', minHeight: 46, padding: '12px', borderRadius: 10, fontSize: 14, fontWeight: 600, border: 'none', cursor: 'pointer', fontFamily: 'inherit' }
  const text: React.CSSProperties = { fontSize: 14, color: 'var(--ink-2)', lineHeight: 1.6, margin: '0 0 16px' }
  return (
    <div style={{ padding: '40px 16px 60px', display: 'flex', justifyContent: 'center' }}>
      <div style={{ width: '100%', maxWidth: 440 }}>
        <h1 style={{ fontFamily: 'var(--display)', fontSize: 26, fontWeight: 700, color: 'var(--ink)', margin: '0 0 12px' }}>Delete my account</h1>
        <p style={text}>Your {COMMUNITY_NAME} account, your profile and your chat messages are deleted within 30 days. Records of stays and payments are kept for as long as the law asks for them.</p>
        {email === undefined ? null : email === null ? (
          <p style={text}><Link href="/auth/login?next=/account/delete" style={{ color: 'var(--ink)', fontWeight: 600 }}>Sign in</Link> to ask for it.</p>
        ) : asked ? (
          <>
            <p style={text} role="status">We have your request for <strong>{email}</strong>. You can keep using your account until it’s deleted, or change your mind.</p>
            <button type="button" style={{ ...btn, background: 'var(--bg-3)', color: 'var(--ink)' }} disabled={busy} onClick={() => void send('DELETE')}>{busy ? 'One moment…' : 'Keep my account'}</button>
          </>
        ) : sure ? (
          <>
            <p style={text}>Delete the account of <strong>{email}</strong>? Once it’s done, it can’t be brought back.</p>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
              <button type="button" style={{ ...btn, background: 'var(--bg-3)', color: 'var(--ink)' }} disabled={busy} onClick={() => setSure(false)}>Cancel</button>
              <button type="button" style={{ ...btn, background: '#b3261e', color: '#fff' }} disabled={busy} onClick={() => void send('POST')}>{busy ? 'One moment…' : 'Yes, delete it'}</button>
            </div>
          </>
        ) : (
          <button type="button" style={{ ...btn, background: '#b3261e', color: '#fff' }} onClick={() => setSure(true)}>Delete my account</button>
        )}
        {error && <p role="alert" style={{ fontSize: 13, color: '#b3261e', margin: '12px 0 0' }}>{error}</p>}
      </div>
    </div>
  )
}
