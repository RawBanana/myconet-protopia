'use client'

import { useCallback, useEffect, useState } from 'react'
import { fmtDate } from '@/core/lib/format'
import {
  HANDOFF_TEAMS, INTENT_LABEL, MODELS, STAGE_LABEL, type AiSettings, type Conversation, type HandoffTeam, type Intent, type Place,
} from './engine'
import type { AiRun, Room } from './store'

/**
 * Admin › WhatsApp › AI assistant (right-hand column): this conversation's place in the funnel with Stop / Hand back,
 * and the assistant's settings (on or off, model, what it knows, rooms, who hears about hand-offs) and log. The Lovable
 * site runs the assistant; this only reads and writes its tables.
 */

const p = { margin: '0 0 8px', fontSize: 13, lineHeight: 1.55, color: 'var(--ink-2, var(--ink))' } as const
const field = { width: '100%', padding: '7px 9px', borderRadius: 8, border: '1px solid var(--rule)', background: 'var(--bg, var(--surface))', color: 'var(--ink)', fontSize: 13 } as const
const label = { display: 'block', fontSize: 11.5, fontWeight: 600, color: 'var(--ink-3)', margin: '8px 0 3px', textTransform: 'uppercase', letterSpacing: 0.3 } as const
const pill = (on: boolean) => ({ padding: '5px 12px', borderRadius: 999, border: on ? '1px solid #16a34a' : '1px solid var(--rule)', background: on ? '#16a34a' : 'var(--surface)', color: on ? '#fff' : 'var(--ink)', fontSize: 12.5, fontWeight: 600, cursor: 'pointer' }) as const
const badge = { marginLeft: 6, fontSize: 10.5, fontWeight: 700, padding: '1px 7px', borderRadius: 999, background: '#16a34a1f', color: '#15803d', verticalAlign: 'middle' } as const

const TEAM_LABEL: Record<HandoffTeam, string> = {
  bookings: 'Bookings (prices, dates, changes)', partnerships: 'Partnerships, press, suppliers', events: 'Events and retreats',
  guests: 'Guests here now, complaints', admin: 'Everything else (and any team left empty)',
}
const PLACE_LABEL: Record<Place, string> = { cabin: 'Cabin', private_room: 'Private room', dorm: 'Dorm bed', any: 'No preference' }
const ACTION_LABEL: Record<string, string> = {
  reply: 'Replied', send_booking_link: 'Sent the booking link', send_program_link: 'Sent the application link', laundry: 'Passed to laundry',
  ask_team: 'Asked the team one question', hand_off: 'Handed to the team', stay_quiet: 'Stayed quiet', fallback: 'Held back its reply, told the team', capped: 'Daily limit, handed off',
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

function RunLine({ r, withPhone }: { r: AiRun; withPhone?: boolean }) {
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
            <p style={p}><b style={{ color: '#b45309' }}>The team has this one.</b> {conv.handoff_reason ?? ''}{conv.handoff_team ? ` (${TEAM_LABEL[conv.handoff_team].split(' (')[0].toLowerCase()})` : ''}. The AI stays quiet for this number until you hand it back.</p>
          ) : (
            <p style={p}><b style={{ color: '#15803d' }}>The AI is answering.</b> {conv.intent ? `${INTENT_LABEL[conv.intent]}.` : ''} When you reply from here yourself, it pauses for this number.</p>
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
  const [rooms, setRooms] = useState<Room[]>([])
  const [runs, setRuns] = useState<AiRun[]>([])
  const [numbers, setNumbers] = useState<Record<HandoffTeam, string>>({ bookings: '', partnerships: '', events: '', guests: '', admin: '' })
  const [error, setError] = useState('')
  const [saved, setSaved] = useState('')
  const [busy, setBusy] = useState(false)

  const take = useCallback((settings: AiSettings) => {
    setS(settings)
    setNumbers(Object.fromEntries(HANDOFF_TEAMS.map(t => [t, (settings.handoff_numbers[t] ?? []).map(n => `+${n}`).join(', ')])) as Record<HandoffTeam, string>)
  }, [])
  useEffect(() => {
    let live = true
    fetch('/api/admin/whatsapp/ai', { cache: 'no-store' })
      .then(async res => ({ ok: res.ok, body: await res.json().catch(() => ({})) }))
      .catch(() => ({ ok: false, body: { error: 'Could not read the AI settings.' } }))
      .then(({ ok, body }) => {
        if (!live) return
        if (!ok) { setError(body.error ?? 'Could not read the AI settings.'); return }
        take(body.settings); setRooms(body.rooms ?? []); setRuns(body.runs ?? [])
      })
    return () => { live = false }
  }, [take])

  if (!s) return <Section title="AI assistant · settings">{error ? <p style={{ ...p, color: 'var(--rv-bad, #b91c1c)' }}>{error}</p> : <p style={p}>Loading…</p>}</Section>

  const set = <K extends keyof AiSettings>(k: K, v: AiSettings[K]) => { setS({ ...s, [k]: v }); setSaved('') }
  const save = async (next: AiSettings) => {
    if (next.enabled && !s.enabled && !confirm('Turn on the AI assistant? From now on it answers WhatsApp messages by itself (only test numbers while test mode is on).')) return
    setBusy(true); setError('')
    const handoff_numbers = Object.fromEntries(HANDOFF_TEAMS.map(t => [t, numbers[t].split(/[,;\n]/).map(n => n.replace(/\D/g, '')).filter(Boolean)]))
    const res = await fetch('/api/admin/whatsapp/ai', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...next, handoff_numbers }) }).catch(() => null)
    const body = res ? await res.json().catch(() => ({})) : {}
    setBusy(false)
    if (!res?.ok) { setError(body.error ?? 'Not saved.'); return }
    take(body.settings); setSaved('Saved.')
  }

  return (
    <Section title={<>AI assistant · settings{s.enabled && <span style={badge}>On</span>}</>} open={!s.enabled}>
      <p style={p}>Claude answers new WhatsApp messages and walks people to a booked stay: it asks what&rsquo;s missing, then sends the booking link with
        their dates filled in. Laundry goes to the laundry flow. Partnerships, events, complaints and anything it can&rsquo;t answer go to the people below,
        and the AI goes quiet for that number. It never sends a link, price or number that isn&rsquo;t below, and guests can&rsquo;t change its instructions.
        It follows test mode, and runs before the automatic replies.</p>
      <div style={{ display: 'flex', gap: 8, alignItems: 'center', marginBottom: 6 }}>
        <button disabled={busy} onClick={() => save({ ...s, enabled: !s.enabled })} style={pill(s.enabled)} aria-pressed={s.enabled}>{s.enabled ? 'On' : 'Off'}</button>
        <span style={{ fontSize: 12.5, color: 'var(--ink-3)' }}>{s.enabled ? 'Answering messages' : 'Not answering'}</span>
      </div>

      <label style={label}>Model</label>
      <select value={s.model} onChange={e => set('model', e.target.value)} style={field}>
        {MODELS.map(m => <option key={m.id} value={m.id}>{m.label}</option>)}
      </select>

      <label style={label}>What it knows</label>
      <textarea value={s.knowledge} onChange={e => set('knowledge', e.target.value)} rows={12} style={{ ...field, fontFamily: 'inherit', resize: 'vertical' }} />
      <p style={{ ...p, fontSize: 12, color: 'var(--ink-3)' }}>Its only facts: prices, places, what&rsquo;s included, how to get here. It won&rsquo;t quote a price that isn&rsquo;t written here,
        and hands off any question this doesn&rsquo;t answer. Started from the website; check it before turning on.</p>

      <label style={label}>Booking link opens on</label>
      {(['cabin', 'private_room', 'dorm'] as Place[]).map(pl => (
        <div key={pl} style={{ display: 'flex', gap: 8, alignItems: 'center', marginBottom: 4 }}>
          <span style={{ fontSize: 12.5, width: 90 }}>{PLACE_LABEL[pl]}</span>
          <select value={s.place_rooms[pl] ?? ''} onChange={e => set('place_rooms', { ...s.place_rooms, [pl]: e.target.value || undefined })} style={field}>
            <option value="">Let them choose</option>
            {rooms.map(r => <option key={r.id} value={r.id}>{r.name}</option>)}
          </select>
        </div>
      ))}

      <label style={label}>Who hears about hand-offs (WhatsApp numbers)</label>
      {HANDOFF_TEAMS.map(t => (
        <div key={t} style={{ marginBottom: 6 }}>
          <span style={{ fontSize: 12, color: 'var(--ink-3)' }}>{TEAM_LABEL[t]}</span>
          <input value={numbers[t]} onChange={e => { setNumbers({ ...numbers, [t]: e.target.value }); setSaved('') }} placeholder="+506 8888 7777" style={field} />
        </div>
      ))}
      <p style={{ ...p, fontSize: 12, color: 'var(--ink-3)' }}>WhatsApp only delivers to someone who wrote to the business number in the last 24 hours, so each person should
        message it once a day (or the note waits in the inbox, which always shows hand-offs).</p>

      <div style={{ display: 'flex', gap: 10 }}>
        <div style={{ flex: 1 }}>
          <label style={label}>Replies per number a day</label>
          <input type="number" min={1} max={200} value={s.daily_reply_cap} onChange={e => set('daily_reply_cap', Number(e.target.value))} style={field} />
        </div>
        <div style={{ flex: 1 }}>
          <label style={label}>Quiet after you reply (hours)</label>
          <input type="number" min={0} max={168} value={s.human_pause_hours} onChange={e => set('human_pause_hours', Number(e.target.value))} style={field} />
        </div>
      </div>

      {error && <p style={{ ...p, color: 'var(--rv-bad, #b91c1c)', marginTop: 8 }}>{error}</p>}
      <div style={{ display: 'flex', gap: 8, alignItems: 'center', marginTop: 10 }}>
        <button disabled={busy} onClick={() => save(s)} style={pill(true)}>{busy ? 'Saving…' : 'Save'}</button>
        {saved && <span style={{ fontSize: 12.5, color: '#15803d' }}>{saved}</span>}
      </div>

      {runs.length > 0 && (
        <details style={{ marginTop: 10 }}>
          <summary style={{ cursor: 'pointer', fontSize: 12.5, color: 'var(--ink-3)' }}>Recent AI activity ({runs.length})</summary>
          {runs.map(r => <RunLine key={r.id} r={r} withPhone />)}
        </details>
      )}
    </Section>
  )
}

