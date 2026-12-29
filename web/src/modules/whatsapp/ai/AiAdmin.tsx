'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { PageHeader } from '@/core/components/v4'
import { fmtDate } from '@/core/lib/format'
import {
  DEFAULT_STEPS, HANDOFF_TEAMS, MODELS, TAUGHT_TITLE,
  type AiSettings, type ApprovedLink, type Fact, type FunnelStep, type HandoffTeam, type Place, type StepFinish,
} from './engine'
import { ACTION_LABEL, RunLine, TEAM_LABEL, PLACE_LABEL } from './AiPanel'
import GuestQuestions from './GuestQuestions'
import type { AiQuestion, AiRun, Room, SettingsChange } from './store'

/**
 * Admin › WhatsApp › AI assistant: the questions people asked (answer the open ones, teach the AI), everything the AI
 * works from (facts, funnel steps, approved links, tone and rules, who hears about what, the second brain), a box to
 * try a message before saving, and the history of saves. The Lovable site runs the assistant; this reads and writes
 * its tables. The safety checks in engine.ts work from these settings, whatever they say.
 */

const card = { border: '1px solid var(--rule)', borderRadius: 12, background: 'var(--surface)', padding: '16px 18px', marginBottom: 16 } as const
const h2 = { margin: '0 0 4px', fontSize: 17, fontWeight: 700, color: 'var(--ink)' } as const
const p = { margin: '0 0 10px', fontSize: 13, lineHeight: 1.55, color: 'var(--ink-2, var(--ink))' } as const
const hint = { ...p, fontSize: 12, color: 'var(--ink-3)' } as const
const field = { width: '100%', padding: '7px 9px', borderRadius: 8, border: '1px solid var(--rule)', background: 'var(--bg, var(--surface))', color: 'var(--ink)', fontSize: 13, fontFamily: 'inherit' } as const
const label = { display: 'block', fontSize: 11.5, fontWeight: 600, color: 'var(--ink-3)', margin: '10px 0 3px', textTransform: 'uppercase', letterSpacing: 0.3 } as const
const btn = (primary = false) => ({ padding: '6px 13px', borderRadius: 999, border: primary ? '1px solid #16a34a' : '1px solid var(--rule)', background: primary ? '#16a34a' : 'var(--surface)', color: primary ? '#fff' : 'var(--ink)', fontSize: 12.5, fontWeight: 600, cursor: 'pointer' }) as const
const small = { ...btn(), padding: '3px 9px', fontSize: 12 } as const
const bad = { ...p, color: 'var(--rv-bad, #b91c1c)' } as const
const row = { border: '1px solid var(--rule)', borderRadius: 10, padding: 10, marginBottom: 8, background: 'var(--bg, var(--surface))' } as const

async function call<T>(url: string, init?: RequestInit): Promise<{ ok: true; body: T } | { ok: false; error: string }> {
  const res = await fetch(url, { cache: 'no-store', ...init, headers: { 'Content-Type': 'application/json', ...(init?.headers ?? {}) } }).catch(() => null)
  const body = res ? await res.json().catch(() => ({})) : {}
  return res?.ok ? { ok: true, body: body as T } : { ok: false, error: (body as { error?: string }).error ?? 'Something went wrong. Try again.' }
}

const move = <T,>(list: T[], i: number, by: number): T[] => {
  const j = i + by
  if (j < 0 || j >= list.length) return list
  const next = [...list]; [next[i], next[j]] = [next[j], next[i]]
  return next
}

export default function AiAdmin() {
  const [s, setS] = useState<AiSettings | null>(null)
  const [rooms, setRooms] = useState<Room[]>([])
  const [runs, setRuns] = useState<AiRun[]>([])
  const [numbers, setNumbers] = useState<Record<HandoffTeam, string>>({ bookings: '', partnerships: '', events: '', guests: '', admin: '' })
  const [error, setError] = useState('')
  const [saved, setSaved] = useState('')
  const [dirty, setDirty] = useState(false)
  const [busy, setBusy] = useState(false)
  const [historyKey, setHistoryKey] = useState(0)

  const unsaved = useRef(false)
  useEffect(() => { unsaved.current = dirty }, [dirty])

  const take = useCallback((settings: AiSettings) => {
    setS(settings); setDirty(false)
    setNumbers(Object.fromEntries(HANDOFF_TEAMS.map(t => [t, (settings.handoff_numbers[t] ?? []).map(n => `+${n}`).join(', ')])) as Record<HandoffTeam, string>)
  }, [])
  const load = useCallback(async () => {
    const r = await call<{ settings: AiSettings; rooms: Room[]; runs: AiRun[] }>('/api/admin/whatsapp/ai')
    if (!r.ok) { setError(r.error); return }
    setError(''); take(r.body.settings); setRooms(r.body.rooms ?? []); setRuns(r.body.runs ?? [])
  }, [take])
  useEffect(() => {
    void Promise.resolve().then(load)
  }, [load])

  // An answer was taught above: unsaved changes stay, with the new answers in them, so saving them doesn't take those out
  const afterTaught = async () => {
    setHistoryKey(k => k + 1)
    const r = await call<{ settings: AiSettings }>('/api/admin/whatsapp/ai')
    if (!r.ok) { setError(r.error); return }
    // Asked after the answer came in: someone may have started typing meanwhile
    if (!unsaved.current) { take(r.body.settings); return }
    const team = (f: Fact) => f.title.startsWith(TAUGHT_TITLE)
    setS(d => d && { ...d, facts: [...d.facts.filter(f => !team(f)), ...r.body.settings.facts.filter(team)] })
  }

  // Leaving with unsaved changes asks first
  useEffect(() => {
    if (!dirty) return
    const stop = (e: BeforeUnloadEvent) => { e.preventDefault() }
    window.addEventListener('beforeunload', stop)
    return () => window.removeEventListener('beforeunload', stop)
  }, [dirty])

  const draft = (): AiSettings | null => s && {
    ...s,
    handoff_numbers: Object.fromEntries(HANDOFF_TEAMS.map(t => [t, numbers[t].split(/[,;\n]/).map(n => n.replace(/\D/g, '')).filter(Boolean)])),
  }
  const set = <K extends keyof AiSettings>(k: K, v: AiSettings[K]) => { if (s) { setS({ ...s, [k]: v }); setSaved(''); setDirty(true) } }
  const save = async (next: AiSettings | null) => {
    if (!next || !s) return
    if (next.enabled && !s.enabled && !confirm('Turn on the AI assistant? From now on it answers WhatsApp messages by itself (only test numbers while test mode is on).')) return
    setBusy(true); setError('')
    const r = await call<{ settings: AiSettings }>('/api/admin/whatsapp/ai', { method: 'PUT', body: JSON.stringify(next) })
    setBusy(false)
    if (!r.ok) { setError(r.error); return }
    take(r.body.settings); setSaved('Saved. The AI uses it from the next message.'); setHistoryKey(k => k + 1)
  }

  return (
    <div style={{ maxWidth: 980, margin: '0 auto', padding: '48px 20px 80px' }}>
      <PageHeader eyebrow="Admin › Inbox" title="AI assistant"
        subtitle="What the AI knows and how it guides people to a booking, the questions it couldn’t answer, and a place to try it before you save."
        actions={<a href="/admin/inbox" style={btn()}>Back to the inbox</a>} />

      {error && <p role="alert" style={bad}>{error}</p>}

      <GuestQuestions onTaught={() => void afterTaught()} />
      <Questions onTaught={() => void afterTaught()} />

      {!s ? (!error && <p style={p}>Loading…</p>) : (
        <>
          <section style={card}>
            <h2 style={h2}>On or off</h2>
            <p style={p}>When it&rsquo;s on, Claude answers new WhatsApp messages and walks people to a booked stay. It follows test mode and runs before the automatic replies.
              Whatever you write below, it can only reply, send the booking or program link or an approved link, pass a question to the team, or hand the chat over.
              It never sends a link, phone number or price that isn&rsquo;t in these settings.</p>
            <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
              <button disabled={busy} onClick={() => save({ ...draft()!, enabled: !s.enabled })} style={btn(s.enabled)} aria-pressed={s.enabled}>{s.enabled ? 'On' : 'Off'}</button>
              <span style={{ fontSize: 12.5, color: 'var(--ink-3)' }}>{s.enabled ? 'Answering messages' : 'Not answering'}</span>
              <select value={s.model} onChange={e => set('model', e.target.value)} style={{ ...field, width: 'auto', marginLeft: 'auto' }} aria-label="Model">
                {MODELS.map(m => <option key={m.id} value={m.id}>{m.label}</option>)}
              </select>
            </div>
          </section>

          <FactsEditor facts={s.facts} onChange={f => set('facts', f)} />
          <StepsEditor steps={s.steps} links={s.links} onChange={st => set('steps', st)} />
          <LinksEditor links={s.links} onChange={l => set('links', l)} />

          <section style={card}>
            <h2 style={h2}>Tone and rules</h2>
            <label style={label}>How it should sound</label>
            <textarea value={s.tone} onChange={e => set('tone', e.target.value)} rows={2} style={field} placeholder="Warm and relaxed, like a friend who lives here. A bit of jungle humour." />
            <label style={label}>Always or never</label>
            <textarea value={s.rules} onChange={e => set('rules', e.target.value)} rows={4} style={field}
              placeholder={'Never promise a specific room.\nAlways mention the rainy season (May to November) to people coming then.'} />
            <p style={hint}>It already keeps replies short, asks one thing at a time and answers in the guest&rsquo;s language. Its safety rules always win over these.</p>
          </section>

          <section style={card}>
            <h2 style={h2}>Who hears about what</h2>
            <p style={hint}>When the AI passes a question on or hands a chat over, these WhatsApp numbers get a note. A team left empty goes to &ldquo;Everything else&rdquo;.
              WhatsApp only delivers to someone who wrote to the business number in the last 24 hours.</p>
            {HANDOFF_TEAMS.map(t => (
              <div key={t} style={{ marginBottom: 6 }}>
                <span style={{ fontSize: 12, color: 'var(--ink-3)' }}>{TEAM_LABEL[t]}</span>
                <input value={numbers[t]} onChange={e => { setNumbers({ ...numbers, [t]: e.target.value }); setSaved(''); setDirty(true) }} placeholder="+506 8888 7777" style={field} />
              </div>
            ))}
          </section>

          <section style={card}>
            <h2 style={h2}>Booking link and limits</h2>
            <label style={label}>The booking link opens on</label>
            {(['cabin', 'private_room', 'dorm'] as Place[]).map(pl => (
              <div key={pl} style={{ display: 'flex', gap: 8, alignItems: 'center', marginBottom: 4 }}>
                <span style={{ fontSize: 12.5, width: 110 }}>{PLACE_LABEL[pl]}</span>
                <select value={s.place_rooms[pl] ?? ''} onChange={e => set('place_rooms', { ...s.place_rooms, [pl]: e.target.value || undefined })} style={field}>
                  <option value="">Let them choose</option>
                  {rooms.map(r => <option key={r.id} value={r.id}>{r.name}</option>)}
                </select>
              </div>
            ))}
            <div style={{ display: 'flex', gap: 10 }}>
              <div style={{ flex: 1 }}>
                <label style={label}>Replies per number a day</label>
                <input type="number" min={1} max={200} value={s.daily_reply_cap} onChange={e => set('daily_reply_cap', Number(e.target.value))} style={field} />
              </div>
              <div style={{ flex: 1 }}>
                <label style={label}>Quiet after you reply (hours)</label>
                <input type="number" min={0} max={168} value={s.human_pause_hours} onChange={e => set('human_pause_hours', Number(e.target.value))} style={field} />
              </div>
              <div style={{ flex: 1 }}>
                <label style={label}>Step back in if nobody answers (minutes, 0 = never)</label>
                <input type="number" min={0} max={1440} value={s.human_step_in_minutes} onChange={e => set('human_step_in_minutes', Number(e.target.value))} style={field} />
              </div>
            </div>
          </section>

          <section style={card}>
            <h2 style={h2}>Knowledge sources</h2>
            <p style={p}>Besides the facts above, the AI can read from the community&rsquo;s second brain once it&rsquo;s connected. Only notes written for the public are used,
              because someone on WhatsApp isn&rsquo;t a member.</p>
            <label style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: 13 }}>
              <input type="checkbox" checked={s.second_brain.enabled} onChange={e => set('second_brain', { ...s.second_brain, enabled: e.target.checked })} />
              Use the second brain
            </label>
            <label style={label}>Folder</label>
            <input value={s.second_brain.folder} onChange={e => set('second_brain', { ...s.second_brain, folder: e.target.value })} placeholder="guests" style={field} />
            <p style={hint}>Not connected yet: the setting is saved now and used as soon as the second brain is.</p>
          </section>

          <TryIt settings={draft()!} />

          {/* In sight only while there is something to save: the questions above have buttons of their own */}
          <div style={{ position: dirty ? 'sticky' : 'static', bottom: 12, display: 'flex', gap: 10, alignItems: 'center', padding: '10px 14px', borderRadius: 12, border: '1px solid var(--rule)',
            background: 'var(--surface)', boxShadow: '0 4px 18px #0000001a', marginBottom: 16 }}>
            <button disabled={busy || !dirty} onClick={() => save(draft())} style={btn(true)}>{busy ? 'Saving…' : 'Save'}</button>
            <span style={{ fontSize: 12.5, color: dirty ? '#b45309' : '#15803d' }}>{dirty ? 'Unsaved changes' : saved || 'All saved'}</span>
            {dirty && <button onClick={() => void load()} style={{ ...small, marginLeft: 'auto' }}>Undo changes</button>}
          </div>

          <History key={historyKey} onRestore={st => { take(st); setDirty(true); setSaved('') }} />

          {runs.length > 0 && (
            <section style={card}>
              <h2 style={h2}>Recent activity</h2>
              {runs.map(r => <RunLine key={r.id} r={r} withPhone />)}
            </section>
          )}
        </>
      )}
    </div>
  )
}

/* ---------- Questions ---------- */

function Questions({ onTaught }: { onTaught: () => void }) {
  const [list, setList] = useState<AiQuestion[]>([])
  const [error, setError] = useState('')
  const [opened, setOpened] = useState(false)
  const [loaded, setLoaded] = useState(false)

  const load = useCallback(async () => {
    const r = await call<{ questions: AiQuestion[] }>('/api/admin/whatsapp/ai/questions?show=all')
    setLoaded(true)
    if (!r.ok) { setError(r.error); return }
    setError(''); setList(r.body.questions)
  }, [])

  return (
    <details style={card} onToggle={e => { if (e.currentTarget.open && !opened) { setOpened(true); void load() } }}>
      <summary style={{ ...h2, margin: 0, cursor: 'pointer' }}>Every question, one by one</summary>
      <p style={{ ...hint, marginTop: 8 }}>The last 100, with the ones the AI answered itself.</p>
      {error && <p style={bad}>{error}</p>}
      {opened && !loaded && <p style={p}>Loading…</p>}
      {loaded && !error && list.length === 0 && <p style={p}>No questions yet.</p>}
      {list.map(q => <QuestionRow key={q.id} q={q} onDone={() => { void load(); onTaught() }} />)}
    </details>
  )
}

function QuestionRow({ q, onDone }: { q: AiQuestion; onDone: () => void }) {
  const [answer, setAnswer] = useState('')
  // Off until someone chooses it: saving an answer never writes to a guest by itself
  const [send, setSend] = useState(false)
  const [teach, setTeach] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [ref] = useState(() => crypto.randomUUID())

  const act = async (what: 'answer' | 'dismiss' | 'reopen') => {
    setBusy(true); setError('')
    const r = await call('/api/admin/whatsapp/ai/questions', { method: 'POST', body: JSON.stringify({ id: q.id, do: what, answer, send, teach, client_ref: ref }) })
    setBusy(false)
    if (!r.ok) { setError(r.error); return }
    onDone()
  }
  const who = q.contact_name ? `${q.contact_name} (+${q.contact_phone})` : `+${q.contact_phone}`
  return (
    <div style={row}>
      <div style={{ fontSize: 14, fontWeight: 600, color: 'var(--ink)' }}>&ldquo;{q.question}&rdquo;</div>
      <div style={{ fontSize: 12, color: 'var(--ink-3)', marginTop: 2 }}>
        {who} · {fmtDate(q.created_at, 'dayTime')} · {q.status === 'open' ? 'Waiting' : q.status === 'dismissed' ? 'Dismissed' : q.answered && !q.answer ? 'The AI answered' : 'Answered by the team'}
        {q.taught && ' · taught to the AI'}
      </div>
      {q.answer && <p style={{ ...p, margin: '6px 0 0' }}>{q.answer}</p>}
      {q.status === 'open' && (
        <div style={{ marginTop: 8 }}>
          <textarea value={answer} onChange={e => setAnswer(e.target.value)} rows={2} style={field} placeholder="Your answer" aria-label={`Answer to ${q.question}`} />
          <div style={{ display: 'flex', gap: 14, alignItems: 'center', flexWrap: 'wrap', marginTop: 6, fontSize: 12.5 }}>
            <label style={{ display: 'flex', gap: 5, alignItems: 'center' }}><input type="checkbox" checked={send} onChange={e => setSend(e.target.checked)} /> Send to {q.contact_name ?? 'them'} on WhatsApp</label>
            <label style={{ display: 'flex', gap: 5, alignItems: 'center' }}><input type="checkbox" checked={teach} onChange={e => setTeach(e.target.checked)} /> Teach the AI (adds it to &ldquo;{TAUGHT_TITLE}&rdquo;)</label>
            <span style={{ marginLeft: 'auto', display: 'flex', gap: 6 }}>
              <button disabled={busy} onClick={() => act('dismiss')} style={small}>Dismiss</button>
              <button disabled={busy || !answer.trim()} onClick={() => act('answer')} style={btn(true)}>{busy ? 'Saving…' : 'Answer'}</button>
            </span>
          </div>
        </div>
      )}
      {q.status === 'dismissed' && <button disabled={busy} onClick={() => act('reopen')} style={{ ...small, marginTop: 6 }}>Reopen</button>}
      {error && <p style={{ ...bad, margin: '6px 0 0' }}>{error}</p>}
    </div>
  )
}

/* ---------- Facts ---------- */

function FactsEditor({ facts, onChange }: { facts: Fact[]; onChange: (f: Fact[]) => void }) {
  const edit = (i: number, f: Partial<Fact>) => onChange(facts.map((x, j) => (j === i ? { ...x, ...f } : x)))
  return (
    <section style={card}>
      <h2 style={h2}>What it knows</h2>
      <p style={hint}>Its only facts, one section per topic. It won&rsquo;t quote a price that isn&rsquo;t written here, and it passes on any question these don&rsquo;t answer.</p>
      {facts.map((f, i) => (
        <div key={i} style={row}>
          <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
            <input value={f.title} onChange={e => edit(i, { title: e.target.value })} style={{ ...field, fontWeight: 600 }} aria-label="Section title" />
            <button onClick={() => onChange(move(facts, i, -1))} style={small} aria-label="Move up">↑</button>
            <button onClick={() => onChange(move(facts, i, 1))} style={small} aria-label="Move down">↓</button>
            <button onClick={() => confirm(`Remove “${f.title}”?`) && onChange(facts.filter((_, j) => j !== i))} style={small}>Remove</button>
          </div>
          <textarea value={f.text} onChange={e => edit(i, { text: e.target.value })} rows={Math.min(12, Math.max(3, f.text.split('\n').length + 1))} style={{ ...field, marginTop: 6 }} aria-label={`${f.title} text`} />
        </div>
      ))}
      <button onClick={() => onChange([...facts, { title: 'New section', text: '' }])} style={btn()}>Add a section</button>
    </section>
  )
}

/* ---------- Funnel ---------- */

function StepsEditor({ steps, links, onChange }: { steps: FunnelStep[]; links: ApprovedLink[]; onChange: (s: FunnelStep[]) => void }) {
  const edit = (i: number, st: Partial<FunnelStep>) => onChange(steps.map((x, j) => (j === i ? { ...x, ...st } : x)))
  return (
    <section style={card}>
      <h2 style={h2}>The flow</h2>
      <p style={hint}>The steps it walks people through, in order. It reads where each conversation is and moves it one step forward.</p>
      {steps.map((st, i) => (
        <div key={i} style={row}>
          <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
            <b style={{ fontSize: 13, color: 'var(--ink-3)', width: 18 }}>{i + 1}.</b>
            <input value={st.title} onChange={e => edit(i, { title: e.target.value })} style={{ ...field, fontWeight: 600 }} aria-label="Step name" />
            <button onClick={() => onChange(move(steps, i, -1))} style={small} aria-label="Move up">↑</button>
            <button onClick={() => onChange(move(steps, i, 1))} style={small} aria-label="Move down">↓</button>
            <button onClick={() => confirm(`Remove “${st.title}”?`) && onChange(steps.filter((_, j) => j !== i))} style={small}>Remove</button>
          </div>
          <label style={label}>What it does or finds out</label>
          <textarea value={st.goal} onChange={e => edit(i, { goal: e.target.value })} rows={2} style={field} />
          <label style={label}>Move on when</label>
          <input value={st.next_when} onChange={e => edit(i, { next_when: e.target.value })} style={field} />
          <label style={label}>Then</label>
          <select value={st.finish} onChange={e => edit(i, { finish: e.target.value as StepFinish })} style={field}>
            <option value="none">Go on to the next step</option>
            <option value="booking_link">Send the booking link (dates and room filled in)</option>
            <option value="program_link">Send the volunteer or apprentice link</option>
            {links.map(l => <option key={l.key} value={`link:${l.key}`}>Send the link &ldquo;{l.label}&rdquo;</option>)}
          </select>
        </div>
      ))}
      <div style={{ display: 'flex', gap: 8 }}>
        <button onClick={() => onChange([...steps, { title: 'New step', goal: '', next_when: '', finish: 'none' }])} style={btn()}>Add a step</button>
        <button onClick={() => confirm('Put back the starting flow?') && onChange(DEFAULT_STEPS)} style={btn()}>Start again from the default</button>
      </div>
    </section>
  )
}

/* ---------- Links ---------- */

function LinksEditor({ links, onChange }: { links: ApprovedLink[]; onChange: (l: ApprovedLink[]) => void }) {
  const edit = (i: number, l: Partial<ApprovedLink>) => onChange(links.map((x, j) => (j === i ? { ...x, ...l } : x)))
  const keyOf = (label: string) => label.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '').slice(0, 30) || 'link'
  return (
    <section style={card}>
      <h2 style={h2}>Approved links</h2>
      <p style={hint}>The only links it may send besides the booking and program links. It picks one by name and the link is added for it, so it can&rsquo;t send anything else.
        Links must start with https://.</p>
      {links.map((l, i) => (
        <div key={i} style={row}>
          <div style={{ display: 'flex', gap: 6 }}>
            <input value={l.label} onChange={e => edit(i, { label: e.target.value, key: l.key || keyOf(e.target.value) })} placeholder="Name, e.g. Photos of the cabins" style={{ ...field, fontWeight: 600 }} />
            <button onClick={() => onChange(links.filter((_, j) => j !== i))} style={small}>Remove</button>
          </div>
          <input value={l.url} onChange={e => edit(i, { url: e.target.value })} placeholder="https://www.protopia.community/…" style={{ ...field, marginTop: 6 }} />
          <input value={l.when} onChange={e => edit(i, { when: e.target.value })} placeholder="When to send it, e.g. they ask what the rooms look like" style={{ ...field, marginTop: 6 }} />
          <label style={{ display: 'flex', gap: 6, alignItems: 'center', marginTop: 6, fontSize: 13 }}>
            <input type="checkbox" checked={!!l.payment} onChange={e => edit(i, { payment: e.target.checked })} />
            Payment link (e.g. Wise): only sent once the team has confirmed their stay. Otherwise, or for any other amount, it asks you for one.
          </label>
        </div>
      ))}
      <button onClick={() => onChange([...links, { key: `link_${links.length + 1}`, label: '', url: '', when: '' }])} style={btn()}>Add a link</button>
    </section>
  )
}

/* ---------- Try it ---------- */

interface TryResult { replies: string[]; action: string; notify: { text: string } | null; problems: string[]; questions: { text: string; answered: boolean }[]; handed_off: boolean }

function TryIt({ settings }: { settings: AiSettings }) {
  const [lines, setLines] = useState<{ from: 'guest' | 'us'; text: string; note?: string }[]>([])
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const go = async () => {
    const msg = text.trim()
    if (!msg) return
    const next = [...lines, { from: 'guest' as const, text: msg }]
    setLines(next); setText(''); setBusy(true); setError('')
    const r = await call<TryResult>('/api/admin/whatsapp/ai/try', { method: 'POST', body: JSON.stringify({ settings, messages: next.map(({ from, text }) => ({ from, text })) }) })
    setBusy(false)
    if (!r.ok) { setError(r.error); return }
    const note = [ACTION_LABEL[r.body.action] ?? r.body.action, r.body.notify ? 'the team would get a note' : '', ...r.body.problems].filter(Boolean).join(' · ')
    setLines([...next, ...(r.body.replies.length ? r.body.replies.map((t, i) => ({ from: 'us' as const, text: t, note: i === 0 ? note : undefined })) : [{ from: 'us' as const, text: '(no reply)', note }])])
  }
  return (
    <section style={card}>
      <h2 style={h2}>Try a message</h2>
      <p style={hint}>Write as a guest and see what the AI would answer with the settings on this page, saved or not. Nothing is sent or saved.</p>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginBottom: 8 }}>
        {lines.map((l, i) => (
          <div key={i} style={{ alignSelf: l.from === 'guest' ? 'flex-start' : 'flex-end', maxWidth: '80%' }}>
            <div style={{ whiteSpace: 'pre-wrap', fontSize: 13, padding: '7px 11px', borderRadius: 10, background: l.from === 'guest' ? 'var(--rule)' : '#16a34a1f', color: 'var(--ink)' }}>{l.text}</div>
            {l.note && <div style={{ fontSize: 11.5, color: 'var(--ink-3)', textAlign: 'right', marginTop: 2 }}>{l.note}</div>}
          </div>
        ))}
      </div>
      {error && <p style={bad}>{error}</p>}
      <div style={{ display: 'flex', gap: 8 }}>
        <input value={text} onChange={e => setText(e.target.value)} onKeyDown={e => { if (e.key === 'Enter' && !busy) void go() }} placeholder="Hi! I'd like to stay in January" style={field} />
        <button disabled={busy || !text.trim()} onClick={() => void go()} style={btn(true)}>{busy ? 'Thinking…' : 'Try'}</button>
        {lines.length > 0 && <button onClick={() => { setLines([]); setError('') }} style={btn()}>Start over</button>}
      </div>
    </section>
  )
}

/* ---------- History ---------- */

function History({ onRestore }: { onRestore: (s: AiSettings) => void }) {
  const [list, setList] = useState<SettingsChange[]>([])
  const [error, setError] = useState('')
  useEffect(() => {
    void call<{ history: SettingsChange[] }>('/api/admin/whatsapp/ai/history').then(r => (r.ok ? setList(r.body.history) : setError(r.error)))
  }, [])
  if (!list.length && !error) return null
  return (
    <section style={card}>
      <h2 style={h2}>Changes</h2>
      <p style={hint}>Every save, newest first. Restore puts that version back on this page; it&rsquo;s live once you save.</p>
      {error && <p style={bad}>{error}</p>}
      {list.map(c => (
        <div key={c.id} style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: 12.5, padding: '6px 0', borderBottom: '1px solid var(--rule)' }}>
          <span>{fmtDate(c.created_at, 'dayTime')} · {c.who ?? 'Someone'}{c.note ? ` · ${c.note}` : ''}</span>
          <button onClick={() => confirm('Put this version back on the page? You still need to save.') && onRestore(c.settings)} style={{ ...small, marginLeft: 'auto' }}>Restore</button>
        </div>
      ))}
    </section>
  )
}
