'use client'

import { useCallback, useEffect, useState } from 'react'
import { fmtDate } from '@/core/lib/format'
import type { HubData } from './hub-store'
import TryHub from './TryHub'
import { btn, bad, card, field, h2, hint, label, p, row, small } from './styles'

/**
 * Admin › WhatsApp › Team, "Ask and change anything": who may do that on WhatsApp, what was changed that way with Undo,
 * and keys that give Claude or another AI app the same tools.
 */
const FROM = { whatsapp: 'WhatsApp', mcp: 'AI app', portal: 'Portal' } as const
const STATE = { pending: 'Waits for their yes', done: '', cancelled: 'Dropped', undone: 'Undone' } as const

async function call(init?: RequestInit): Promise<{ body?: HubData & { key?: string }; error?: string }> {
  const res = await fetch('/api/admin/whatsapp/hub', { cache: 'no-store', ...init, headers: { 'Content-Type': 'application/json' } }).catch(() => null)
  const body = res ? await res.json().catch(() => ({})) : {}
  return res?.ok ? { body } : { error: (body as { error?: string }).error ?? 'Something went wrong. Try again.' }
}

export default function HubAdmin({ people }: { /** Changes when someone is added or removed above, so the list is read again */ people: string }) {
  const [data, setData] = useState<HubData | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [name, setName] = useState('')
  const [key, setKey] = useState('')
  const [copied, setCopied] = useState('')

  const load = useCallback(async () => {
    const r = await call()
    if (r.body) { setData(r.body); setError('') } else setError(r.error ?? '')
  }, [])
  useEffect(() => { void Promise.resolve().then(load) }, [load, people])

  const post = async (body: Record<string, unknown>) => {
    setBusy(true)
    const r = await call({ method: 'POST', body: JSON.stringify(body) })
    setBusy(false)
    if (!r.body) { setError(r.error ?? ''); return null }
    setData(r.body); setError('')
    return r.body
  }
  const copy = (what: string) => void navigator.clipboard.writeText(what).then(() => setCopied(what), () => setCopied(''))
  const address = typeof window === 'undefined' ? '' : `${window.location.origin}/api/mcp`
  const line = (what: string, value: string) => (<>
    <label style={label}>{what}</label>
    <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
      <code style={{ ...field, overflowWrap: 'anywhere', userSelect: 'all' }}>{value}</code>
      <button style={small} onClick={() => copy(value)}>{copied === value ? 'Copied' : 'Copy'}</button>
    </div>
  </>)

  return (
    <section style={card} id="anything">
      <h2 style={h2}>Ask and change anything</h2>
      <p style={hint}>People ticked here can write or say anything to the Protopia number: ask about stays, beds, money, tasks, the schedule or messages, and change them. They see and change only what they may in the portal. Deletes, money, bookings and messages to others wait until they reply yes.</p>
      {error && <p role="alert" style={bad}>{error}</p>}
      {data && (<>
        {data.people.length === 0 && <p style={hint}>Add someone with their WhatsApp number under People first.</p>}
        {data.people.map(x => (
          <label key={x.user_id} style={{ ...p, display: 'flex', gap: 8, alignItems: 'center', margin: '0 0 6px' }}>
            <input type="checkbox" checked={x.anything} disabled={busy} onChange={e => void post({ action: 'allow', user_id: x.user_id, on: e.target.checked })} />
            {x.name}
          </label>
        ))}

        {data.members_on !== null && (<>
          <h3 style={{ ...h2, fontSize: 14, marginTop: 16 }}>Everyone who lives or stays here</h3>
          <label style={{ ...p, display: 'flex', gap: 8, alignItems: 'center', margin: '0 0 6px' }}>
            <input type="checkbox" checked={data.members_on} disabled={busy} onChange={e => void post({ action: 'members', on: e.target.checked })} />
            Can ask about life here and look after their own things
          </label>
          <p style={hint}>What’s on, who’s here, their stay, tasks, duties, food, shopping. Circle and project leads can also plan the schedule and give tasks. Known by the phone number on their profile or stay. No one gets phone numbers, other people’s money or messages.</p>
        </>)}
        <TryHub people={data.everyone} />

        <h3 style={{ ...h2, fontSize: 14, marginTop: 16 }}>Changed this way</h3>
        {data.changes.length === 0 && <p style={hint}>Nothing yet.</p>}
        {data.changes.map(c => (
          <div key={c.id} style={{ ...row, opacity: c.status === 'undone' || c.status === 'cancelled' ? 0.55 : 1 }}>
            <div style={{ display: 'flex', gap: 8, alignItems: 'baseline', flexWrap: 'wrap' }}>
              <span style={{ ...hint, margin: 0 }}>{c.name} · {FROM[c.surface]} · {fmtDate(c.created_at)}{STATE[c.status] && ` · ${STATE[c.status]}`}</span>
              {c.can_undo && <button style={{ ...small, marginLeft: 'auto' }} disabled={busy} onClick={() => void post({ action: 'undo', id: c.id })}>Undo</button>}
            </div>
            <p style={{ ...p, margin: '4px 0 0', whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{c.label}</p>
          </div>
        ))}

        <h3 style={{ ...h2, fontSize: 14, marginTop: 16 }}>Claude and other AI apps</h3>
        <p style={hint}>A key gives an AI app the same tools with your rights, so treat it like a password. In Claude: Settings › Connectors › Add custom connector, paste the address, and add the request header below.</p>
        {data.keys.map(k => (
          <div key={k.id} style={{ ...row, display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
            <b style={{ fontSize: 13.5 }}>{k.label}</b>
            <span style={{ ...hint, margin: 0 }}>made {fmtDate(k.created_at)} · {k.used_at ? `last used ${fmtDate(k.used_at)}` : 'not used yet'}</span>
            <button style={{ ...small, marginLeft: 'auto' }} disabled={busy} onClick={() => void post({ action: 'key_stop', id: k.id })}>Stop</button>
          </div>
        ))}
        {key ? (
          <div style={{ ...row, padding: 14 }}>
            <p style={{ ...p, margin: 0 }}>Copy this now: the key isn’t shown again.</p>
            {line('Address', address)}
            {line('Request header Authorization', `Bearer ${key}`)}
            <div style={{ marginTop: 12 }}><button style={btn()} onClick={() => setKey('')}>I copied it</button></div>
          </div>
        ) : (
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <input style={{ ...field, flex: 1, minWidth: 180 }} value={name} maxLength={60} aria-label="Name of the app" placeholder="Name, for example Claude" onChange={e => setName(e.target.value)} />
            <button style={btn(true)} disabled={busy || !name.trim()} onClick={async () => { const r = await post({ action: 'key_make', label: name.trim() }); if (r?.key) { setKey(r.key); setName('') } }}>Make a key</button>
          </div>
        )}
      </>)}
    </section>
  )
}
