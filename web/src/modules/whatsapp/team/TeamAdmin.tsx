'use client'

import { useCallback, useEffect, useState } from 'react'
import { PageHeader } from '@/core/components/v4'
import { fmtDate } from '@/core/lib/format'
import type { InviteGuest, Member, TeamAsk, TeamChange, TeamPerson, TeamSettings } from './store'

/**
 * Admin › WhatsApp › Team: who on the team gets a morning list of their tasks on WhatsApp (number, language, time,
 * days), a box to send someone a question, the recent lists and questions with their answers, and every change a reply
 * made to the board, with Undo (or Apply / Dismiss while replies only propose changes). The Lovable site sends the
 * messages and reads the replies with team/engine.ts.
 */

const card = { border: '1px solid var(--rule)', borderRadius: 12, background: 'var(--surface)', padding: '16px 18px', marginBottom: 16 } as const
const h2 = { margin: '0 0 4px', fontSize: 17, fontWeight: 700, color: 'var(--ink)' } as const
const p = { margin: '0 0 10px', fontSize: 13, lineHeight: 1.55, color: 'var(--ink-2, var(--ink))' } as const
const hint = { ...p, fontSize: 12, color: 'var(--ink-3)' } as const
const field = { padding: '7px 9px', borderRadius: 8, border: '1px solid var(--rule)', background: 'var(--bg, var(--surface))', color: 'var(--ink)', fontSize: 13, fontFamily: 'inherit' } as const
const label = { display: 'block', fontSize: 11.5, fontWeight: 600, color: 'var(--ink-3)', margin: '10px 0 3px', textTransform: 'uppercase', letterSpacing: 0.3 } as const
const btn = (primary = false) => ({ padding: '6px 13px', borderRadius: 999, border: primary ? '1px solid #16a34a' : '1px solid var(--rule)', background: primary ? '#16a34a' : 'var(--surface)', color: primary ? '#fff' : 'var(--ink)', fontSize: 12.5, fontWeight: 600, cursor: 'pointer' }) as const
const small = { ...btn(), padding: '3px 9px', fontSize: 12 } as const
const bad = { ...p, color: 'var(--rv-bad, #b91c1c)' } as const
const row = { border: '1px solid var(--rule)', borderRadius: 10, padding: 10, marginBottom: 8, background: 'var(--bg, var(--surface))' } as const

const DAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const FIELD_LABEL: Record<string, string> = { status: 'Status', due_date: 'Due date', progress: 'Progress', note: 'Note', new_task: 'New task (draft)' }
const STATUS_LABEL: Record<string, string> = { backlog: 'To do', in_progress: 'In progress', review: 'Review', done: 'Done' }

interface Data { settings: TeamSettings; people: TeamPerson[]; asks: TeamAsk[]; changes: TeamChange[]; members: Member[]; invites: InviteGuest[] }

async function call(init?: RequestInit): Promise<{ ok: true; body: Data } | { ok: false; error: string }> {
  const res = await fetch('/api/admin/whatsapp/team', { cache: 'no-store', ...init, headers: { 'Content-Type': 'application/json' } }).catch(() => null)
  const body = res ? await res.json().catch(() => ({})) : {}
  return res?.ok ? { ok: true, body: body as Data } : { ok: false, error: (body as { error?: string }).error ?? 'Something went wrong. Try again.' }
}

const blankPerson = (): TeamPerson => ({ user_id: '', name: '', phone: '', language: 'en', daily_tasks: true, send_at: '08:45', days: [1, 2, 3, 4, 5], how_many: 5 })

function valueText(field: string, v: string | null): string {
  if (v == null || v === '') return '(empty)'
  if (field === 'status') return STATUS_LABEL[v] ?? v
  if (field === 'due_date') return fmtDate(v)
  if (field === 'progress') return `${Math.round(Number(v) * 100)}%`
  return v
}

export default function TeamAdmin() {
  const [data, setData] = useState<Data | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [editing, setEditing] = useState<TeamPerson | null>(null)
  const [askTo, setAskTo] = useState('')
  const [askText, setAskText] = useState('')
  const [done, setDone] = useState('')

  const load = useCallback(async () => {
    const r = await call()
    if (r.ok) { setData(r.body); setError('') } else setError(r.error)
  }, [])
  useEffect(() => { void Promise.resolve().then(load) }, [load])

  const post = async (body: Record<string, unknown>, ok = '') => {
    setBusy(true); setDone('')
    const r = await call({ method: 'POST', body: JSON.stringify(body) })
    setBusy(false)
    if (!r.ok) { setError(r.error); return false }
    setData(r.body); setError(''); setDone(ok)
    return true
  }

  const s = data?.settings
  const onList = new Set(data?.people.map(x => x.user_id))

  return (
    <div style={{ maxWidth: 900, margin: '0 auto', padding: '0 16px 40px' }}>
      <PageHeader eyebrow="Admin › WhatsApp" title="Team check-ins"
        subtitle="Send people their top tasks each morning and ask the team questions on WhatsApp. Their replies, typed or spoken, update the board."
        actions={<a href="/admin/inbox" style={btn()}>Back to the inbox</a>} />

      {error && <p role="alert" style={bad}>{error}</p>}
      {done && <p role="status" style={{ ...p, color: '#15803d' }}>{done}</p>}
      {!data && !error && <p style={hint}>Loading…</p>}

      {s && data && (<>
        <section style={card}>
          <h2 style={h2}>Morning lists</h2>
          <p style={hint}>Each person below with “Morning list” ticked gets their open tasks from Operations (assigned to them, highest priority first, then in progress before to do; due dates only break ties) at their time, {s.timezone.replace('_', ' ')} time. While WhatsApp test mode is on, only numbers on its test list get anything.</p>
          <label style={{ ...p, display: 'flex', gap: 8, alignItems: 'center' }}>
            <input type="checkbox" checked={s.daily_on} disabled={busy}
              onChange={e => post({ action: 'settings', ...s, daily_on: e.target.checked }, e.target.checked ? 'Morning lists are on.' : 'Morning lists are off.')} />
            Send morning lists
          </label>
          <label style={label}>When someone replies</label>
          <select style={field} value={s.apply_mode} disabled={busy}
            onChange={e => post({ action: 'settings', ...s, apply_mode: e.target.value }, 'Saved.')}>
            <option value="apply">Update the board straight away (you can undo below)</option>
            <option value="confirm">Only suggest changes; an admin applies them below</option>
          </select>
          <label style={label}>Template when their 24-hour window is closed</label>
          <input style={field} defaultValue={s.template_name} disabled={busy}
            onBlur={e => e.target.value !== s.template_name && post({ action: 'settings', ...s, template_name: e.target.value.trim() }, 'Saved.')} />
          <p style={hint}>An approved WhatsApp template in English and Spanish. Its text has {'{{1}}'} for their first name and {'{{2}}'} for the tasks (or the question) on one line.</p>
        </section>

        <section style={card}>
          <h2 style={h2}>Automatic questions</h2>
          <p style={hint}>The portal asks the right lead when something needs checking. Today: the day before guests arrive, each lead of Hospitality or Cleaning who is on the list below is asked whether the beds are ready. Their answer shows under “Sent lists and questions”.</p>
          {s.auto_asks_on === undefined ? <p style={hint}>Not set up in the database yet.</p> : (<>
            <label style={{ ...p, display: 'flex', gap: 8, alignItems: 'center' }}>
              <input type="checkbox" checked={!!s.auto_asks_on} disabled={busy}
                onChange={e => post({ action: 'settings', ...s, auto_asks_on: e.target.checked }, e.target.checked ? 'Automatic questions are on.' : 'Automatic questions are off.')} />
              Ask about tomorrow’s arrivals
            </label>
            <label style={label}>At</label>
            <input type="time" style={field} defaultValue={String(s.arrivals_ask_at ?? '16:00').slice(0, 5)} disabled={busy}
              onBlur={e => post({ action: 'settings', ...s, arrivals_ask_at: e.target.value }, 'Saved.')} />
          </>)}
        </section>

        <section style={card}>
          <h2 style={h2}>Guest community invite</h2>
          <p style={hint}>The day before guests arrive, each adult on a confirmed or paid stay with a phone number gets the link to the Protopia WhatsApp community, with an invitation to say hello. Once per stay, from the time below until midnight, so stays confirmed later in the day still get it.</p>
          {s.community_invite_on === undefined ? <p style={hint}>Not set up in the database yet.</p> : (<>
            <label style={label}>Community link</label>
            <input style={{ ...field, width: '100%', maxWidth: 460 }} defaultValue={s.community_invite_link ?? ''} disabled={busy}
              placeholder="https://chat.whatsapp.com/…"
              onBlur={e => e.target.value.trim() !== (s.community_invite_link ?? '') && post({ action: 'settings', ...s, community_invite_link: e.target.value }, 'Link saved.')} />
            <p style={hint}>In WhatsApp: the community › Invite members › Copy link. Paste it as it is; the part after “?” is dropped.</p>
            <label style={{ ...p, display: 'flex', gap: 8, alignItems: 'center', marginTop: 10 }}>
              <input type="checkbox" checked={!!s.community_invite_on} disabled={busy || !s.community_invite_link}
                onChange={e => post({ action: 'settings', ...s, community_invite_on: e.target.checked }, e.target.checked ? 'Guests arriving tomorrow will get the invite.' : 'Community invites are off.')} />
              Send the invite the day before they arrive
            </label>
            <div style={{ display: 'flex', gap: 14, flexWrap: 'wrap', alignItems: 'flex-end' }}>
              <div><label style={label}>From</label>
                <input type="time" style={field} defaultValue={String(s.community_invite_at ?? '10:00').slice(0, 5)} disabled={busy}
                  onBlur={e => post({ action: 'settings', ...s, community_invite_at: e.target.value }, 'Saved.')} /></div>
              <div><label style={label}>Language</label>
                <select style={field} value={s.community_invite_lang ?? 'en'} disabled={busy}
                  onChange={e => post({ action: 'settings', ...s, community_invite_lang: e.target.value }, 'Saved.')}>
                  <option value="en">English</option><option value="es">Spanish</option>
                </select></div>
              <div><label style={label}>Template</label>
                <input style={field} defaultValue={s.community_invite_template ?? 'protopia_community_invite'} disabled={busy}
                  onBlur={e => e.target.value.trim() !== s.community_invite_template && post({ action: 'settings', ...s, community_invite_template: e.target.value.trim() }, 'Saved.')} /></div>
            </div>
            <p style={hint}>The template is used when a guest hasn’t written to us in the last 24 hours. Its text has {'{{1}}'} for their first name and {'{{2}}'} for the link, so changing the link needs no new template.</p>
            <label style={label}>Arriving tomorrow</label>
            {data.invites.length === 0 ? <p style={hint}>Nobody with a phone number on a confirmed stay.</p> : data.invites.map(g => (
              <div key={g.phone + g.check_in} style={{ ...hint, margin: '2px 0' }}>{g.first_name} · +{g.phone} · {g.already_sent ? 'invite sent' : 'not sent yet'}</div>
            ))}
          </>)}
        </section>

        <section style={card}>
          <h2 style={h2}>People</h2>
          {data.people.length === 0 && <p style={hint}>Nobody yet. Add someone with their WhatsApp number.</p>}
          {data.people.map(x => (
            <div key={x.user_id} style={{ ...row, display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
              <b style={{ fontSize: 13.5 }}>{x.name}</b>
              <span style={hint}>+{x.phone} · {x.language === 'es' ? 'Spanish' : 'English'} · {x.daily_tasks ? `top ${x.how_many} at ${x.send_at}, ${x.days.length === 7 ? 'every day' : x.days.map(d => DAY_NAMES[d]).join(' ')}` : 'questions only'}</span>
              <span style={{ marginLeft: 'auto', display: 'flex', gap: 6 }}>
                <button style={small} onClick={() => setEditing({ ...x })}>Edit</button>
                <button style={small} disabled={busy} onClick={() => post({ action: 'remove_person', user_id: x.user_id }, `${x.name} removed.`)}>Remove</button>
              </span>
            </div>
          ))}
          {!editing && <button style={btn()} onClick={() => setEditing(blankPerson())}>Add someone</button>}
          {editing && (
            <div style={{ ...row, padding: 14 }}>
              <label style={label}>Person</label>
              <select style={field} value={editing.user_id} disabled={!!data.people.find(x => x.user_id === editing.user_id && editing.name)}
                onChange={e => setEditing({ ...editing, user_id: e.target.value })}>
                <option value="">Choose…</option>
                {data.members.filter(m => !onList.has(m.id) || m.id === editing.user_id).map(m => <option key={m.id} value={m.id}>{m.name}</option>)}
              </select>
              <label style={label}>WhatsApp number</label>
              <input style={field} value={editing.phone ? (editing.phone.startsWith('+') ? editing.phone : `+${editing.phone}`) : ''} placeholder="+506 8888 1111"
                onChange={e => setEditing({ ...editing, phone: e.target.value })} />
              <label style={label}>Language</label>
              <select style={field} value={editing.language} onChange={e => setEditing({ ...editing, language: e.target.value === 'es' ? 'es' : 'en' })}>
                <option value="en">English</option><option value="es">Spanish</option>
              </select>
              <label style={{ ...p, display: 'flex', gap: 8, alignItems: 'center', marginTop: 12 }}>
                <input type="checkbox" checked={editing.daily_tasks} onChange={e => setEditing({ ...editing, daily_tasks: e.target.checked })} />
                Morning list of their tasks
              </label>
              {editing.daily_tasks && (<div style={{ display: 'flex', gap: 14, flexWrap: 'wrap', alignItems: 'flex-end' }}>
                <div><label style={label}>Time</label>
                  <input type="time" style={field} value={editing.send_at} onChange={e => setEditing({ ...editing, send_at: e.target.value })} /></div>
                <div><label style={label}>How many tasks</label>
                  <input type="number" min={1} max={10} style={{ ...field, width: 70 }} value={editing.how_many} onChange={e => setEditing({ ...editing, how_many: Number(e.target.value) })} /></div>
                <div><label style={label}>Days</label>
                  <div style={{ display: 'flex', gap: 4 }}>{DAY_NAMES.map((d, i) => (
                    <button key={d} type="button" style={{ ...small, background: editing.days.includes(i) ? 'var(--ink)' : 'var(--surface)', color: editing.days.includes(i) ? 'var(--surface)' : 'var(--ink)' }}
                      onClick={() => setEditing({ ...editing, days: editing.days.includes(i) ? editing.days.filter(x => x !== i) : [...editing.days, i].sort() })}>{d}</button>
                  ))}</div></div>
              </div>)}
              <div style={{ display: 'flex', gap: 8, marginTop: 14 }}>
                <button style={btn(true)} disabled={busy} onClick={async () => { if (await post({ action: 'person', ...editing }, 'Saved.')) setEditing(null) }}>Save</button>
                <button style={btn()} onClick={() => setEditing(null)}>Cancel</button>
              </div>
            </div>
          )}
        </section>

        <section style={card}>
          <h2 style={h2}>Ask someone</h2>
          <p style={hint}>For example: “3 people arrive tomorrow, are the beds ready?”. Their answer shows below. Outside their 24-hour window it goes as the template, so keep it to one line.</p>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <select style={field} value={askTo} onChange={e => setAskTo(e.target.value)}>
              <option value="">To…</option>
              {data.people.map(x => <option key={x.user_id} value={x.user_id}>{x.name}</option>)}
            </select>
            <input style={{ ...field, flex: 1, minWidth: 220 }} value={askText} maxLength={1000} placeholder="Your question" onChange={e => setAskText(e.target.value)} />
            <button style={btn(true)} disabled={busy || !askTo || askText.trim().length < 2}
              onClick={async () => { if (await post({ action: 'ask', user_id: askTo, text: askText.trim() }, 'Question queued. The website sends it in a few seconds.')) setAskText('') }}>Send</button>
          </div>
        </section>

        <section style={card}>
          <h2 style={h2}>What replies changed</h2>
          {data.changes.length === 0 && <p style={hint}>Nothing yet.</p>}
          {data.changes.map(c => (
            <div key={c.id} style={{ ...row, opacity: c.state === 'undone' || c.state === 'dismissed' ? 0.55 : 1 }}>
              <div style={{ display: 'flex', gap: 8, alignItems: 'baseline', flexWrap: 'wrap' }}>
                <b style={{ fontSize: 13 }}>{c.task_title ?? (c.field === 'new_task' ? c.new_value : 'A task that was deleted')}</b>
                <span style={hint}>{c.name ? `${c.name}, ` : ''}{fmtDate(c.created_at)}</span>
                <span style={{ marginLeft: 'auto', display: 'flex', gap: 6 }}>
                  {c.state === 'applied' && <button style={small} disabled={busy} onClick={() => post({ action: 'undo', id: c.id }, 'Undone.')}>Undo</button>}
                  {c.state === 'proposed' && <>
                    <button style={small} disabled={busy} onClick={() => post({ action: 'apply', id: c.id }, 'Applied.')}>Apply</button>
                    <button style={small} disabled={busy} onClick={() => post({ action: 'dismiss', id: c.id }, 'Dismissed.')}>Dismiss</button>
                  </>}
                  {(c.state === 'undone' || c.state === 'dismissed') && <span style={hint}>{c.state === 'undone' ? 'Undone' : 'Dismissed'}</span>}
                </span>
              </div>
              <p style={{ ...p, margin: '4px 0 0' }}>
                {FIELD_LABEL[c.field] ?? c.field}: {c.field === 'note' || c.field === 'new_task' ? valueText(c.field, c.new_value) : `${valueText(c.field, c.old_value)} → ${valueText(c.field, c.new_value)}`}
                {c.state === 'proposed' && <span style={hint}> (suggested)</span>}
              </p>
              {c.deliverable_id && <a href={c.task_project ? `/operations/${c.task_project}?task=${c.deliverable_id}` : `/operations?task=${c.deliverable_id}`} style={{ ...hint, textDecoration: 'underline' }}>Open on the board</a>}
            </div>
          ))}
        </section>

        <section style={card}>
          <h2 style={h2}>Sent lists and questions</h2>
          {data.asks.length === 0 && <p style={hint}>Nothing sent yet.</p>}
          {data.asks.map(a => (
            <details key={a.id} style={row}>
              <summary style={{ cursor: 'pointer', fontSize: 13 }}>
                <b>{a.name}</b> · {a.kind === 'daily_tasks' ? 'Morning list' : a.kind === 'on_demand' ? 'They wrote first' : 'Question'} · {fmtDate(a.created_at)} · {a.status === 'sent' ? 'no answer yet' : a.status}
                {a.answer_summary && <span style={hint}> · {a.answer_summary}</span>}
              </summary>
              <pre style={{ ...p, whiteSpace: 'pre-wrap', fontFamily: 'inherit', marginTop: 8 }}>{a.body}</pre>
              {a.answer && <><b style={{ fontSize: 12 }}>Their reply</b><pre style={{ ...p, whiteSpace: 'pre-wrap', fontFamily: 'inherit' }}>{a.answer}</pre></>}
            </details>
          ))}
        </section>
      </>)}
    </div>
  )
}
