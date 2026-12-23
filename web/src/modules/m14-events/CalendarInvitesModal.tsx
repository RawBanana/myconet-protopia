'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { Button, InlineIcon, Result } from '@/core/components/v4'
import { ModalShell } from '@/core/components/ModalShell'
import { fmtDate } from '@/core/lib/format'
import { KIND_META } from './lib/permissions'
import type { EventKind } from './types'
import type { InviteOverview } from './lib/invite-plan'
import './invites.css'

const KINDS: EventKind[] = ['core', 'community', 'daily']
const WHAT = { new: '', changed: 'Change', cancelled: 'Cancellation' }

/** Admins: which events go out as calendar invites, who gets them, and who can't because we have no email address */
export function CalendarInvitesModal({ onClose }: { onClose: () => void }) {
  const [data, setData] = useState<InviteOverview | null>(null)
  const [error, setError] = useState('')
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [confirm, setConfirm] = useState(false)

  useEffect(() => {
    fetch('/api/calendar/invites').then(async r => {
      const body = await r.json()
      if (r.ok) setData(body); else setError(body.error)
    }).catch(() => setError('That didn’t load. Close this and try again.'))
  }, [])

  async function save(patch: object, done = '') {
    setBusy(true); setError(''); setNote('')
    try {
      const r = await fetch('/api/calendar/invites', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(patch) })
      const body = await r.json()
      if (!r.ok) setError(body.error)
      else { if (!('test' in patch)) setData(body); setNote(body.to ? `Sent to ${body.to}.` : done) }
    } catch { setError('That didn’t save. Try again.') }
    setBusy(false); setConfirm(false)
  }

  const missing = data?.people.filter(p => p.state === 'missing') ?? []
  const reached = data?.people.filter(p => p.state === 'ok').length ?? 0

  return (
    <ModalShell title="Calendar invites" onClose={onClose} maxWidth={600}>
      <div className="inv">
        {error && <p className="inv-error" role="alert"><InlineIcon name="alert" />{error}</p>}
        {!data && !error && <p className="v4-hint">Loading…</p>}
        {data && <>
          <div className="inv-top">
            <div>
              <Result tone={data.enabled ? 'good' : 'neutral'}>{data.enabled ? 'On' : 'Off'}</Result>
              <p className="v4-hint">
                Everyone on site gets events in their own calendar, by email. Changes and cancellations follow by themselves.
                Nobody sees who else was invited.
              </p>
            </div>
            {data.enabled
              ? <Button variant="secondary" size="sm" disabled={busy} onClick={() => save({ enabled: false }, 'Off. Nothing more is sent.')}>Turn off</Button>
              : !confirm && <Button size="sm" disabled={busy} onClick={() => setConfirm(true)}>Turn on</Button>}
          </div>
          {confirm && (
            <div className="inv-confirm">
              <p><strong>{data.emails} {data.emails === 1 ? 'email goes' : 'emails go'} out to {reached} {reached === 1 ? 'person' : 'people'}</strong> once this is on. An email can’t be taken back.</p>
              <Button variant="secondary" size="sm" disabled={busy} onClick={() => setConfirm(false)}>Not yet</Button>
              <Button size="sm" disabled={busy} onClick={() => save({ enabled: true }, data.live ? 'On. The first invites are going out.' : 'On. The live portal sends the first invites within the hour.')}>Turn on and send</Button>
            </div>
          )}
          {data.lastError && <p className="inv-error"><InlineIcon name="alert" />The last run stopped: {data.lastError}</p>}
          {note && <p className="v4-hint" role="status">{note}</p>}

          <section>
            <h3>Which events</h3>
            <div className="inv-kinds">
              {KINDS.map(k => (
                <label key={k}>
                  <input type="checkbox" checked={data.kinds.includes(k)} disabled={busy}
                    onChange={e => save({ kinds: e.target.checked ? [...data.kinds, k] : data.kinds.filter(x => x !== k) })} />
                  <span>{KIND_META[k].label}{k === 'daily' && <small>Meals, movement, focus hours</small>}</span>
                </label>
              ))}
              <label className="inv-days">
                <span>Send</span>
                <select value={data.daysAhead} disabled={busy} onChange={e => save({ daysAhead: Number(e.target.value) })}>
                  {[...new Set([3, 7, 14, 30, data.daysAhead])].sort((a, b) => a - b).map(n => <option key={n} value={n}>{n} days ahead</option>)}
                </select>
              </label>
            </div>
            <p className="v4-hint">An event that repeats is one invite. To leave one event out, open it on the calendar.</p>
          </section>

          <section>
            <h3>Who gets them</h3>
            {missing.length > 0 && (
              <div className="inv-missing">
                <p><InlineIcon name="alert" /><strong>No email for {missing.length} of {data.people.length} people on site</strong></p>
                <p>{missing.map(p => p.name).join(', ')}. <Link href="/data-gaps">Fill the gaps →</Link></p>
              </div>
            )}
            <p className="inv-names">{data.people.filter(p => p.state !== 'missing').map(p => p.state === 'stopped' ? `${p.name} (stopped them)` : p.name).join(', ') || 'Nobody yet.'}</p>
          </section>

          <section>
            <h3>{data.enabled ? 'Waiting to go out' : 'What would go out'}</h3>
            {data.next.length === 0 ? <p className="v4-hint">Nothing: everyone is up to date.</p> : (
              <ul className="inv-next">
                {data.next.map((n, i) => (
                  <li key={i}>
                    <span><strong>{n.title}</strong><small>{WHAT[n.what] && `${WHAT[n.what]} · `}{n.when}</small></span>
                    <span className="inv-n">{n.people} {n.people === 1 ? 'person' : 'people'}</span>
                    {n.what === 'new' && <button type="button" disabled={busy} onClick={() => save({ key: n.key, send: false }, `${n.title} won’t send invites.`)}>Leave out</button>}
                  </li>
                ))}
              </ul>
            )}
          </section>

          <div className="inv-foot">
            <span className="v4-hint">{data.lastRunAt ? `Checked ${fmtDate(data.lastRunAt, 'yearTime')} · ${data.sent24h} sent in the last day` : 'Nothing sent yet'}</span>
            <Button variant="secondary" size="sm" disabled={busy} onClick={() => save({ test: true })}>Send me a test</Button>
          </div>
        </>}
      </div>
    </ModalShell>
  )
}

/** In an event's pop-up, for admins: whether this event (or its series) sends invites */
export function EventInvites({ eventId }: { eventId: string }) {
  const [d, setD] = useState<{ past?: boolean; key: string; repeats: boolean; enabled: boolean; sends: boolean; invited: number } | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  useEffect(() => {
    let gone = false
    fetch(`/api/calendar/invites?event=${eventId}`).then(async r => { if (r.ok && !gone) setD(await r.json()) }).catch(() => {})
    return () => { gone = true }
  }, [eventId])
  if (!d || d.past) return null
  const toggle = async () => {
    setBusy(true); setError('')
    const r = await fetch('/api/calendar/invites', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ key: d.key, send: !d.sends }) }).catch(() => null)
    if (r?.ok) setD({ ...d, sends: !d.sends })
    else setError('That didn’t save. Try again.')
    setBusy(false)
  }
  return (
    <div className="inv-event">
      <label>
        <input type="checkbox" checked={d.sends} disabled={busy} onChange={toggle} />
        <span>Calendar invites to everyone on site
          <small>
            {error || [d.repeats && 'The whole series', !d.enabled && 'invites are off for now', d.invited > 0 && `${d.invited} ${d.invited === 1 ? 'person has' : 'people have'} it`, d.invited > 0 && d.enabled && d.sends && 'unticking sends a cancellation'].filter(Boolean).join(' · ')}
          </small>
        </span>
      </label>
    </div>
  )
}
