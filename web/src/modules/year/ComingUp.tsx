'use client'

import { useState } from 'react'
import { Button, Result } from '@/core/components/v4'
import { fmtDateRange } from '@/core/lib/format'
import { Turnstile } from '@/modules/m20-stays/book/BookFlow'
import type { ComingItem } from './lib'
import './year.css'
import './coming-up.css'

export function ComingUp({ items, email, siteKey, canAnswer }: {
  items: ComingItem[]
  /** Their own email when signed in: one tap is enough */
  email: string | null
  siteKey: string; canAnswer: boolean
}) {
  const set = items.filter(i => i.status === 'confirmed'), ideas = items.filter(i => i.status === 'idea')
  return (
    <>
      {set.length > 0 && <div className="cu-list">
        {set.map(i => (
          <section key={i.id} className="v4-card">
            <p className="cu-when">{fmtDateRange(i.starts_on, i.ends_on)}</p>
            <h2 className="yr-h2">{i.title}</h2>
            {i.blurb && <p className="cu-blurb">{i.blurb}</p>}
            <Button size="sm" href="/book">Stay with us</Button>
          </section>
        ))}
      </div>}
      {ideas.length > 0 && <>
        <h2 className="cu-h">Would you come?</h2>
        <div className="cu-list">{ideas.map(i => <Idea key={i.id} item={i} email={email} siteKey={siteKey} canAnswer={canAnswer} />)}</div>
      </>}
    </>
  )
}

function Idea({ item, email, siteKey, canAnswer }: { item: ComingItem; email: string | null; siteKey: string; canAnswer: boolean }) {
  const [state, setState] = useState<'idle' | 'form' | 'busy' | 'done'>('idle')
  const [mine, setMine] = useState('')
  const [name, setName] = useState('')
  const [token, setToken] = useState('')
  const [error, setError] = useState('')

  async function send() {
    if (!email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(mine.trim())) return setError('That email doesn’t look right.')
    if (!email && siteKey && !token) return setError('One moment: checking you are not a robot.')
    setState('busy'); setError('')
    const res = await fetch('/api/coming-up', {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ item: item.id, email: mine, name, turnstile: token }),
    }).catch(() => null)
    if (res?.ok) return setState('done')
    const out = await res?.json().catch(() => null) as { error?: string } | null
    setError(out?.error ?? 'That didn’t go through. Please try again.')
    setState(email ? 'idle' : 'form')
  }

  return (
    <section className="v4-card">
      {item.when_text && <p className="cu-when">{item.when_text}, if enough people want it</p>}
      <h3 className="yr-h2">{item.title}</h3>
      {item.blurb && <p className="cu-blurb">{item.blurb}</p>}
      {state === 'done' ? <Result tone="good">Thank you. We’ll email you if it goes ahead.</Result>
        : !canAnswer ? <Button size="sm" variant="secondary" href="/auth/login?next=/coming-up">Sign in to say you’re interested</Button>
        : state === 'idle' ? <Button size="sm" variant="secondary" onClick={() => (email ? void send() : setState('form'))}>I’m interested</Button>
        : email ? <Button size="sm" variant="secondary" disabled>Sending…</Button>
        : (
          <form className="cu-form" onSubmit={e => { e.preventDefault(); void send() }}>
            <label>Your email<input className="v4-input" type="email" autoComplete="email" required maxLength={200} value={mine} onChange={e => setMine(e.target.value)} /></label>
            <label>Your name (optional)<input className="v4-input" autoComplete="name" maxLength={80} value={name} onChange={e => setName(e.target.value)} /></label>
            {siteKey && <Turnstile siteKey={siteKey} onToken={setToken} />}
            <button type="submit" className="v4-btn v4-btn--primary v4-btn--sm" disabled={state === 'busy'}><span>{state === 'busy' ? 'Sending…' : 'Send'}</span></button>
            <p className="v4-hint">We use your email only to tell you about this event.</p>
          </form>
        )}
      {error && <p className="yr-error" role="alert">{error}</p>}
    </section>
  )
}
