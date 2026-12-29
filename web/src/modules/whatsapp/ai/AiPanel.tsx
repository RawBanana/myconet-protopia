'use client'

import { useEffect, useState } from 'react'
import { fmtDate } from '@/core/lib/format'
import { ADMIN_STOP, INTENT_LABEL, STAGE_LABEL, type AiSettings, type Conversation, type HandoffTeam, type Intent, type Place } from './engine'
import type { AiRun } from './store'

/**
 * Admin › WhatsApp › AI assistant (right-hand column): this conversation's place in the funnel with Stop / Hand back,
 * and a link to the full AI page (Admin › WhatsApp › AI assistant, AiAdmin.tsx) with the open questions' count. The Lovable
 * site runs the assistant; this only reads and writes its tables.
 */

const p = { margin: '0 0 8px', fontSize: 13, lineHeight: 1.55, color: 'var(--ink-2, var(--ink))' } as const
const pill = (on: boolean) => ({ padding: '5px 12px', borderRadius: 999, border: on ? '1px solid #16a34a' : '1px solid var(--rule)', background: on ? '#16a34a' : 'var(--surface)', color: on ? '#fff' : 'var(--ink)', fontSize: 12.5, fontWeight: 600, cursor: 'pointer' }) as const
const badge = { marginLeft: 6, fontSize: 10.5, fontWeight: 700, padding: '1px 7px', borderRadius: 999, background: '#16a34a1f', color: '#15803d', verticalAlign: 'middle' } as const

export const TEAM_LABEL: Record<HandoffTeam, string> = {
  bookings: 'Bookings (prices, dates, changes)', partnerships: 'Partnerships, press, suppliers', events: 'Events and retreats',
  guests: 'Guests here now, complaints', admin: 'Everything else (and any team left empty)',
}
export const PLACE_LABEL: Record<Place, string> = { cabin: 'Cabin', private_room: 'Private room', dorm: 'Dorm bed', any: 'No preference' }
export const ACTION_LABEL: Record<string, string> = {
  reply: 'Replied', send_booking_link: 'Sent the booking link', send_program_link: 'Sent the application link', laundry: 'Passed to laundry',
  ask_team: 'Asked the team one question', send_link: 'Sent an approved link', wait_for_team: 'Waited for a person (eyes reaction)', hand_off: 'Handed to the team', stay_quiet: 'Stayed quiet', fallback: 'Held back its reply, told the team', capped: 'Daily limit, handed off',
  paused: 'Quiet (the team has it)', error: 'Couldn’t reach Claude',
}

function Section({ title, open, children }: { title: React.ReactNode; open?: boolean; children: React.ReactNode }) {
  return (
    <details open={open} style={{ borderBottom: '1px solid var(--rule)', padding: '10px 14px' }}>
      <summary style={{ cursor: 'pointer', fontSize: 13.5, fontWeight: 700, color: 'var(--ink)', listStyle: 'revert' }}>{title}</summary>
      <div style={{ marginTop: 8 }}>{children}</div>
    </details>
  )
}

export function RunLine({ r, withPhone }: { r: AiRun; withPhone?: boolean }) {
  const flags = [...r.flags, ...r.problems]
  return (
    <div style={{ fontSize: 12, padding: '5px 0', borderBottom: '1px solid var(--rule)' }}>
      <b>{ACTION_LABEL[r.action] ?? r.action}</b>{withPhone && <> · +{r.contact_phone}</>}{r.intent && <> · {INTENT_LABEL[r.intent as Intent] ?? r.intent}</>} · {fmtDate(r.created_at, 'dayTime')}
      {flags.length > 0 && <div style={{ color: '#b45309' }}>{flags.map(f => f === 'injection_suspected' ? 'Tried to change the assistant’s instructions' : f).join(' · ')}</div>}
      {r.error && <div style={{ color: 'var(--ink-3)' }}>{r.error}</div>}
    </div>
  )
}

export default function AiPanel({ phone, name }: { phone: string | null; name: string | null }) {
  return (
    <>
      {phone && <ThisConversation phone={phone} name={name} />}
      <AiSettingsSection />
    </>
  )
}

function ThisConversation({ phone, name }: { phone: string; name: string | null }) {
  const [conv, setConv] = useState<Conversation | null>(null)
  const [runs, setRuns] = useState<AiRun[]>([])
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    let live = true
    fetch(`/api/admin/whatsapp/ai/conversation?phone=${encodeURIComponent(phone)}`, { cache: 'no-store' })
      .then(async res => ({ ok: res.ok, body: await res.json().catch(() => ({})) }))
      .catch(() => ({ ok: false, body: { error: 'Could not read the AI’s notes.' } }))
      .then(({ ok, body }) => {
        if (!live) return
        if (!ok) { setError(body.error ?? 'Could not read the AI’s notes.'); return }
        setError(''); setConv(body.conversation ?? null); setRuns(body.runs ?? [])
      })
    return () => { live = false }
  }, [phone])

  const setStatus = async (to: 'ai' | 'handed_off') => {
    if (to === 'handed_off' && !confirm(`Stop the AI for ${name ?? phone}? It stays quiet for this number until you hand it back.`)) return
    setBusy(true)
    const res = await fetch('/api/admin/whatsapp/ai/conversation', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ phone, to }) }).catch(() => null)
    const body = res ? await res.json().catch(() => ({})) : {}
    setBusy(false)
    if (!res?.ok) { setError(body.error ?? 'Not saved.'); return }
    setConv(body.conversation ?? null); setRuns(body.runs ?? [])
  }

  const s = conv?.slots
  const known = s ? [
    s.name, s.program?.replace('_', ' '), s.place ? PLACE_LABEL[s.place] : null, s.guests ? `${s.guests} ${s.guests === 1 ? 'person' : 'people'}` : null,
    s.arrival && s.departure ? `${fmtDate(s.arrival, 'day')} → ${fmtDate(s.departure, 'day')}` : s.arrival ? `from ${fmtDate(s.arrival, 'day')}` : null,
  ].filter(Boolean) : []
  return (
    <Section title={<>AI assistant · this conversation{conv && <span style={badge}>{STAGE_LABEL[conv.stage]}</span>}</>} open>
      {error && <p style={{ ...p, color: 'var(--rv-bad, #b91c1c)' }}>{error}</p>}
      {!error && !conv && <p style={p}>The AI hasn&rsquo;t talked with {name ?? 'this number'} yet.</p>}
      {conv && (
        <>
          {conv.status === 'handed_off' ? (
            <p style={p}><b style={{ color: '#b45309' }}>The team has this one.</b> {conv.handoff_reason ?? ''}{conv.handoff_team ? ` (${TEAM_LABEL[conv.handoff_team].split(' (')[0].toLowerCase()})` : ''}. {conv.handoff_reason === ADMIN_STOP ? <>The AI stays quiet for this number until you hand it back.</> : <>The AI still answers general questions and leaves the rest to you.</>}</p>
          ) : conv.waiting_since ? (
            <p style={p}><b style={{ color: '#b45309' }}>Waiting for you.</b> {conv.handoff_reason ?? ''} Until someone replies to them (from here or the phone), the AI only answers general questions.</p>
          ) : (
            <p style={p}><b style={{ color: '#15803d' }}>The AI is answering.</b> {conv.intent ? `${INTENT_LABEL[conv.intent]}.` : ''} When you reply yourself, it gives you 30 minutes for each new message, then answers what’s general.</p>
          )}
          {known.length > 0 && <p style={p}><b>Known:</b> {known.join(' · ')}</p>}
          {conv.summary && <p style={{ ...p, color: 'var(--ink-3)' }}>{conv.summary}</p>}
        </>
      )}
      <div style={{ display: 'flex', gap: 8 }}>
        {conv?.status === 'handed_off'
          ? <button disabled={busy} onClick={() => setStatus('ai')} style={pill(true)}>Hand back to the AI</button>
          : <button disabled={busy} onClick={() => setStatus('handed_off')} style={pill(false)}>Stop the AI for this number</button>}
      </div>
      {runs.length > 0 && (
        <details style={{ marginTop: 10 }}>
          <summary style={{ cursor: 'pointer', fontSize: 12.5, color: 'var(--ink-3)' }}>What the AI did ({runs.length})</summary>
          {runs.map(r => <RunLine key={r.id} r={r} />)}
        </details>
      )}
    </Section>
  )
}

function AiSettingsSection() {
  const [s, setS] = useState<AiSettings | null>(null)
  const [open, setOpen] = useState<number | null>(null)
  useEffect(() => {
    let live = true
    fetch('/api/admin/whatsapp/ai', { cache: 'no-store' }).then(r => r.json()).then(b => { if (live && b.settings) setS(b.settings) }).catch(() => {})
    fetch('/api/admin/whatsapp/ai/questions?show=open', { cache: 'no-store' }).then(r => r.json()).then(b => { if (live && typeof b.open === 'number') setOpen(b.open) }).catch(() => {})
    return () => { live = false }
  }, [])
  return (
    <Section title={<>AI assistant{s?.enabled && <span style={badge}>On</span>}{!!open && <span style={{ ...badge, background: '#b453091f', color: '#b45309' }}>{open} questions</span>}</>} open>
      <p style={p}>What it knows, the flow it follows, its approved links, the questions it couldn&rsquo;t answer, and a box to try it out.</p>
      <a href="/admin/whatsapp/ai" style={{ ...pill(true), display: 'inline-block', textDecoration: 'none' }}>Open AI settings and questions</a>
    </Section>
  )
}
