'use client'

import BackLayer from '@/core/components/BackLayer'
import { useEffect, useMemo, useRef, useState } from 'react'
import { Button, EmptyState, Icon, PageHeader, Result } from '@/core/components/v4'
import { fmtDate } from '@/core/lib/format'
import { useServerState } from '@/core/lib/use-server-state'
import { fmtKg, fmtMoney, STATUS_LABEL, type LaundryRequest, type LaundrySettings, type LaundryStatus } from './parse'
import {
  aging, alerts, balances, daysSince, kpis, matches, stayFor, toCsv, turnaroundHours, weekly,
  type Balance, type EventLite, type FailedTell, type PlaceLite, type StayLite,
} from './ops'
import { Settings } from './LaundryPage'
import './laundry.css'

/**
 * Laundry for the team that runs it: one set of bags, seen four ways.
 *   Front desk: a board by stage (to collect, at the laundry, owed, paid this week), who it belongs to and where, and
 *     what needs someone today.
 *   Laundry run: what to pick up, room by room, ticked off in one go; what's at the laundry, weighed in place.
 *   Money: what's owed and for how long, by guest, what came in by week, the full ledger and its CSV.
 *   Log: every change, by whom and when.
 * Every bag opens a side panel with all of it and every step. The page follows changes live (useServerState).
 */

type Lens = 'desk' | 'run' | 'money' | 'log'
const LENSES: { key: Lens; label: string }[] = [
  { key: 'desk', label: 'Front desk' },
  { key: 'run', label: 'Laundry run' },
  { key: 'money', label: 'Money' },
  { key: 'log', label: 'Log' },
]

const SOURCE: Record<LaundryRequest['source'], string> = { portal: 'Portal', whatsapp: 'WhatsApp', staff: 'Laundry person', admin: 'Team' }
const TONE: Record<LaundryStatus, 'attention' | 'bad' | 'good' | 'neutral'> = { requested: 'attention', out: 'neutral', owed: 'bad', paid: 'good', billed: 'good', cancelled: 'neutral' }
const EVENT: Record<string, string> = {
  created: 'Asked', out: 'Collected', weighed: 'Weighed', told: 'Told on WhatsApp', paid: 'Paid', billed: 'Put on the stay bill',
  cancelled: 'Cancelled', reopened: 'Reopened', returned: 'Back in the room',
}

async function call(url: string, method: string, body: unknown): Promise<{ ok: boolean; data: Record<string, unknown> }> {
  const res = await fetch(url, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).catch(() => null)
  const data = res ? await res.json().catch(() => ({})) : { error: 'No connection.' }
  return { ok: !!res?.ok, data }
}

const ago = (iso: string | null | undefined) => {
  if (!iso) return ''
  const m = Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 60000))
  if (m < 60) return `${m}m`
  const h = Math.round(m / 60)
  return h < 48 ? `${h}h` : `${Math.round(h / 24)}d`
}

/** "Female dorm – bed 3" → "Female dorm"; "Private Room 4" → "Private Room" */
const areaOf = (place: PlaceLite | undefined, room: string) =>
  (place?.name ?? room).replace(/\s*[–-]\s*bed\s*\d+$/i, '').replace(/\s*\d+$/, '').trim() || 'Other'

export default function LaundryOps({ me, admin, initial, settings: initialSettings, places, stays, events, failures = [], initialError }: {
  me: string; admin: boolean; initial: LaundryRequest[]; settings: LaundrySettings; places: PlaceLite[]; stays: StayLite[]; events: EventLite[]
  /** Laundry WhatsApp messages that WhatsApp refused, by bag */
  failures?: FailedTell[]; initialError: string
}) {
  const [rows, setRows] = useServerState(initial)
  const [settings, setSettings] = useServerState(initialSettings)
  const [error, setError] = useState(initialError)
  const [lens, setLensState] = useState<Lens>('desk')
  const [open, setOpen] = useState<string | null>(null)
  const [adding, setAdding] = useState<null | 'log' | 'weigh'>(null)
  const [showSettings, setShowSettings] = useState(false)
  const [focus, setFocus] = useState<string[] | null>(null)

  // The lens is remembered per browser, and can be linked (?lens=money)
  useEffect(() => {
    const fromUrl = new URLSearchParams(window.location.search).get('lens') as Lens | null
    const saved = (fromUrl ?? window.localStorage.getItem('laundry-lens')) as Lens | null
    if (saved && LENSES.some(l => l.key === saved)) setLensState(saved) // eslint-disable-line react-hooks/set-state-in-effect -- read once from the browser after hydration
  }, [])
  const setLens = (l: Lens) => {
    setLensState(l); setFocus(null)
    window.localStorage.setItem('laundry-lens', l)
    const u = new URL(window.location.href); u.searchParams.set('lens', l); window.history.replaceState(null, '', u)
  }

  const put = (changed: LaundryRequest[]) => setRows(xs => {
    const by = new Map(xs.map(x => [x.id, x]))
    for (const c of changed) by.set(c.id, c)
    return [...by.values()].sort((a, b) => b.requested_at.localeCompare(a.requested_at))
  })
  const act = async (id: string, body: Record<string, unknown>): Promise<boolean> => {
    const { ok, data } = await call(`/api/admin/laundry/${id}`, 'PATCH', body)
    if (!ok) { setError(String(data.error ?? 'Could not change it.')); return false }
    setError(''); put([data.request as LaundryRequest]); return true
  }
  const bulk = async (ids: string[], action: 'collect' | 'paid' | 'notify', note?: string) => {
    const { ok, data } = await call('/api/admin/laundry/bulk', 'POST', { ids, action, note })
    if (!ok) { setError(String(data.error ?? 'Could not change them.')); return }
    setError(''); put((data.requests as LaundryRequest[]) ?? [])
  }

  const money = (n: number) => fmtMoney(n, settings.currency)
  const live = rows.filter(r => r.status !== 'cancelled')
  const k = useMemo(() => kpis(rows, stays), [rows, stays])
  const todo = useMemo(() => alerts(rows, stays, money, Date.now(), failures), [rows, stays, settings.currency, failures]) // eslint-disable-line react-hooks/exhaustive-deps
  const failedFor = useMemo(() => {
    const m = new Map<string, FailedTell[]>()
    for (const f of failures) m.set(f.request_id, [...(m.get(f.request_id) ?? []), f])
    return m
  }, [failures])
  const placeById = useMemo(() => new Map(places.map(p => [p.id, p])), [places])
  const placeOf = (r: LaundryRequest) => (r.booking_item_id ? placeById.get(r.booking_item_id) : undefined) ?? places.find(p => p.keys.includes(r.room_key))
  const current = open ? rows.find(r => r.id === open) ?? null : null

  const exportCsv = () => {
    const blob = new Blob([toCsv(rows, stays)], { type: 'text/csv' })
    const a = document.createElement('a')
    a.href = URL.createObjectURL(blob); a.download = `laundry-${new Date().toISOString().slice(0, 10)}.csv`; a.click()
    URL.revokeObjectURL(a.href)
  }

  return (
    <div className="v4-page">
      <PageHeader title="Laundry"
        subtitle={<><b>{money(settings.price_per_kg)}</b> per kilo · {settings.whatsapp_on ? 'WhatsApp on' : 'WhatsApp off'}{settings.payment_link ? '' : ' · no payment link yet'}</>}
        actions={<div className="lo-actions">
          <Button variant="secondary" icon="plus" onClick={() => setAdding('log')}>Log laundry</Button>
          <Button onClick={() => setAdding('weigh')}>Weigh in</Button>
          <Menu items={[
            { label: 'Download the ledger (CSV)', onClick: exportCsv },
            ...(admin ? [{ label: 'Laundry settings', onClick: () => setShowSettings(s => !s) }] : []),
          ]} />
        </div>} />

      <div className="lo-top">
        <div className="lo-lenses" >
          {LENSES.map(l => <button key={l.key} aria-pressed={lens === l.key} onClick={() => setLens(l.key)}>{l.label}</button>)}
        </div>
        {focus && <Button size="sm" variant="quiet" onClick={() => setFocus(null)}>Show everything again</Button>}
      </div>

      {error && <p className="v4-hint" style={{ color: 'var(--rv-bad, #b91c1c)' }}>{error}</p>}
      {showSettings && admin && <div style={{ marginBottom: 16 }}><Settings settings={settings} onSaved={setSettings} /></div>}
      {adding && <AddPanel kind={adding} places={places} stays={stays} settings={settings} onClose={() => setAdding(null)}
        onDone={(r, note) => { put([r]); setError(note ?? '') }} />}

      {lens === 'desk' && <>
        <Numbers focus={focus} onFocus={setFocus} items={[
          { label: 'To collect', value: k.toCollect, ids: live.filter(r => r.status === 'requested').map(r => r.id) },
          { label: 'At the laundry', value: k.out, sub: k.outLate ? `${k.outLate} over 2 days` : undefined, tone: k.outLate ? 'warn' : undefined, ids: live.filter(r => r.status === 'out').map(r => r.id) },
          { label: 'Owed', value: money(k.owed), sub: bagsOf(k.owedCount), tone: k.owed ? 'bad' : undefined, ids: live.filter(r => r.status === 'owed').map(r => r.id) },
          { label: 'Leaving and owing', value: money(k.leavingOwed), sub: 'next 2 days', tone: k.leavingOwed ? 'bad' : undefined, ids: k.leavingIds },
          { label: 'Washed this week', value: fmtKg(k.kgWeek), sub: bagsOf(k.bagsWeek) },
          { label: 'Usual time back', value: k.turnaround === null ? '–' : `${Math.round(k.turnaround)}h`, sub: 'from asking' },
        ]} />
        <Alerts list={todo} onPick={setFocus} />
        <Board rows={rows} stays={stays} focus={focus} money={money} placeOf={placeOf} failedFor={failedFor} onOpen={setOpen}
          onQuick={(r) => r.status === 'requested' ? act(r.id, { action: 'collect' }) : setOpen(r.id)} />
      </>}

      {lens === 'run' && <Run rows={rows} stays={stays} placeOf={placeOf} settings={settings} money={money}
        onCollect={ids => bulk(ids, 'collect')} onWeigh={(id, kg, notify) => act(id, { action: 'weigh', weight_kg: kg, notify })} onOpen={setOpen} />}

      {lens === 'money' && <Money rows={rows} stays={stays} focus={focus} money={money} k={k} onOpen={setOpen} onFocus={setFocus}
        onPaid={(ids) => { const how = prompt('How was it paid? (optional)'); if (how !== null) bulk(ids, 'paid', how) }}
        onExport={exportCsv} />}

      {lens === 'log' && <Log rows={rows} events={events} onOpen={setOpen} />}

      {current && <Drawer r={current} me={me} failed={failedFor.get(current.id) ?? []} stays={stays} events={events.filter(e => e.request_id === current.id)} settings={settings} money={money}
        place={placeOf(current)} onAct={body => act(current.id, body)} onClose={() => setOpen(null)} />}
    </div>
  )
}

/* ─── Small parts ─── */

const bagsOf = (n: number) => `${n} bag${n === 1 ? '' : 's'}`

interface Num { label: string; value: React.ReactNode; sub?: string; tone?: 'bad' | 'warn'; ids?: string[] }

/** The numbers in one line. One that stands for bags shows only those bags; tapped again, everything */
function Numbers({ items, focus, onFocus }: { items: Num[]; focus: string[] | null; onFocus: (ids: string[] | null) => void }) {
  return (
    <div className="lo-nums" role="group" aria-label="The numbers">
      {items.map(n => {
        const cls = `lo-num1${n.tone ? ` lo-num1--${n.tone}` : ''}`
        const inner = <><small>{n.label}</small><span><b>{n.value}</b>{n.sub && <em>{n.sub}</em>}</span></>
        if (!n.ids?.length) return <div key={n.label} className={cls}>{inner}</div>
        const on = !!focus && focus.length === n.ids.length && n.ids.every(id => focus.includes(id))
        return <button key={n.label} className={cls} aria-pressed={on} onClick={() => onFocus(on ? null : n.ids!)}>{inner}</button>
      })}
    </div>
  )
}

function Menu({ items }: { items: { label: string; onClick: () => void }[] }) {
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const close = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false) }
    document.addEventListener('mousedown', close)
    return () => document.removeEventListener('mousedown', close)
  }, [open])
  return (
    <div className="lo-menu" ref={ref}>
      <Button variant="secondary" icon="menu" aria-label="More" onClick={() => setOpen(o => !o)}>More</Button>
      {open && <div className="lo-menu__list">{items.map(i => <button key={i.label} onClick={() => { setOpen(false); i.onClick() }}>{i.label}</button>)}</div>}
    </div>
  )
}

/** What needs someone: the most urgent in full, the others one tap away and counted (alerts() puts "Now" first) */
function Alerts({ list, onPick }: { list: ReturnType<typeof alerts>; onPick: (ids: string[]) => void }) {
  const [all, setAll] = useState(false)
  if (!list.length) return null
  const rest = list.length - 1, now = list.slice(1).filter(a => a.tone === 'bad').length
  return (
    <div className="lo-alerts">
      {(all ? list : list.slice(0, 1)).map((a, i) => (
        <div key={a.text} className={`lo-alert${a.tone === 'bad' ? ' lo-alert--bad' : ''}`}>
          <button onClick={() => onPick(a.ids)}><b>{a.tone === 'bad' ? 'Now' : 'Today'}</b><span>{a.text}</span></button>
          {i === 0 && rest > 0 && <button className="lo-alert__more" aria-expanded={all} onClick={() => setAll(x => !x)}>
            {all ? 'Show one' : [now && `${now} more now`, rest > now && `${rest - now}${now ? '' : ' more'} today`].filter(Boolean).join(', ')}<Icon name={all ? 'up' : 'down'} size={16} /></button>}
        </div>
      ))}
    </div>
  )
}

/* ─── Front desk: the board ─── */

function Board({ rows, stays, focus, money, placeOf, failedFor, onOpen, onQuick }: {
  rows: LaundryRequest[]; stays: StayLite[]; focus: string[] | null; money: (n: number) => string; failedFor: Map<string, FailedTell[]>
  placeOf: (r: LaundryRequest) => PlaceLite | undefined; onOpen: (id: string) => void; onQuick: (r: LaundryRequest) => void
}) {
  const [q, setQ] = useState('')
  const weekAgo = Date.now() - 7 * 86_400_000
  const shown = rows.filter(r => (!focus || focus.includes(r.id)) && matches(r, stayFor(r, stays), q))
  const cols: { key: string; title: string; rows: LaundryRequest[]; quick?: string }[] = [
    { key: 'requested', title: 'To collect', rows: shown.filter(r => r.status === 'requested').reverse(), quick: 'Collected' },
    { key: 'out', title: 'At the laundry', rows: shown.filter(r => r.status === 'out').reverse(), quick: 'Weigh' },
    { key: 'owed', title: 'Owed', rows: shown.filter(r => r.status === 'owed'), quick: 'Settle' },
    { key: 'done', title: 'Settled this week', rows: shown.filter(r => (r.status === 'paid' && Date.parse(r.paid_at ?? r.updated_at) >= weekAgo) || (r.status === 'billed' && Date.parse(r.updated_at) >= weekAgo)) },
  ]
  return <>
    <div className="lo-bar">
      <input className="v4-input" placeholder="Search room, guest, phone…" value={q} onChange={e => setQ(e.target.value)} />
    </div>
    <div className="lo-board">
      {cols.map(c => {
        const sum = c.rows.reduce((s, r) => s + (r.amount ?? 0), 0)
        return (
          <div key={c.key} className="lo-col">
            <div className="lo-col__head"><b>{c.title}</b><span>{c.rows.length}{sum ? ` · ${money(Math.round(sum * 100) / 100)}` : ''}</span></div>
            {c.rows.map(r => <Card key={r.id} r={r} s={stayFor(r, stays)} place={placeOf(r)} money={money} failed={failedFor.get(r.id)} onOpen={() => onOpen(r.id)} quick={c.quick} onQuick={() => onQuick(r)} />)}
            {!c.rows.length && <div className="lo-muted" style={{ padding: '6px 4px' }}>Nothing here</div>}
          </div>
        )
      })}
    </div>
  </>
}

function Card({ r, s, place, money, failed, onOpen, quick, onQuick }: {
  r: LaundryRequest; s: StayLite | null; place?: PlaceLite; money: (n: number) => string; failed?: FailedTell[]; onOpen: () => void; quick?: string; onQuick: () => void
}) {
  const since = r.status === 'requested' ? r.requested_at : r.status === 'out' ? (r.collected_at ?? r.requested_at) : r.status === 'owed' ? (r.weighed_at ?? r.requested_at) : (r.paid_at ?? r.updated_at)
  const late = (r.status === 'requested' && daysSince(r.requested_at) >= 1) || (r.status === 'out' && daysSince(since) > 2) || (r.status === 'owed' && daysSince(since) > 7)
  const leaving = s?.check_out && Date.parse(s.check_out) - Date.now() <= 2 * 86_400_000 && (r.status === 'owed' || r.status === 'out' || r.status === 'requested')
  return (
    <div className="lo-card" role="button" tabIndex={0} onClick={onOpen} onKeyDown={e => { if (e.key === 'Enter') onOpen() }}>
      <div className="lo-card__row">
        <span className="lo-card__place">{s?.place ?? place?.label ?? r.room}</span>
        <span className={`lo-card__age${late ? ' lo-card__age--late' : ''}`}>{ago(since)}</span>
      </div>
      <div className="lo-card__who">{s?.name ?? r.contact_name ?? (r.contact_phone ? `+${r.contact_phone}` : 'Unknown guest')}</div>
      <div className="lo-card__meta">
        {r.bags && <span>{r.bags} bag{r.bags === 1 ? '' : 's'}</span>}
        {r.weight_kg !== null && <span>{fmtKg(r.weight_kg)}</span>}
        {r.amount !== null && <b>{money(r.amount)}</b>}
        {r.status === 'owed' && <span><span className={`lo-dot${r.notified_at ? ' lo-dot--ok' : ''}`} />{r.notified_at ? 'told' : 'not told'}</span>}
        {r.status === 'billed' && <span>on stay bill</span>}
        {failed?.some(f => f.to === 'laundry person') && (r.status === 'requested' || r.status === 'out') && <span style={{ color: 'var(--rv-bad, #b91c1c)', fontWeight: 600 }}><span className="lo-dot" />laundry person not told</span>}
        {failed?.some(f => f.to === 'guest') && r.status === 'owed' && <span style={{ color: 'var(--rv-bad, #b91c1c)', fontWeight: 600 }}><span className="lo-dot" />WhatsApp failed</span>}
        {leaving && <span style={{ color: 'var(--rv-bad, #b91c1c)', fontWeight: 600 }}>leaves {s!.check_out}</span>}
        {r.note && <span>“{r.note}”</span>}
      </div>
      {quick && <div style={{ marginTop: 8 }} onClick={e => e.stopPropagation()}><Button size="sm" variant="secondary" onClick={onQuick}>{quick}</Button></div>}
    </div>
  )
}

/* ─── Laundry run ─── */

function Run({ rows, stays, placeOf, settings, money, onCollect, onWeigh, onOpen }: {
  rows: LaundryRequest[]; stays: StayLite[]; placeOf: (r: LaundryRequest) => PlaceLite | undefined; settings: LaundrySettings; money: (n: number) => string
  onCollect: (ids: string[]) => void; onWeigh: (id: string, kg: number, notify: boolean) => Promise<boolean>; onOpen: (id: string) => void
}) {
  const toCollect = rows.filter(r => r.status === 'requested')
  const out = rows.filter(r => r.status === 'out').sort((a, b) => (a.collected_at ?? '').localeCompare(b.collected_at ?? ''))
  const [picked, setPicked] = useState<Set<string>>(new Set())
  const groups = useMemo(() => {
    const g = new Map<string, LaundryRequest[]>()
    for (const r of toCollect) { const a = areaOf(placeOf(r), r.room); g.set(a, [...(g.get(a) ?? []), r]) }
    return [...g.entries()].sort((a, b) => a[0].localeCompare(b[0]))
  }, [toCollect, placeOf])
  const toggle = (id: string) => setPicked(p => { const n = new Set(p); if (n.has(id)) n.delete(id); else n.add(id); return n })
  return <>
    <div className="lo-section"><h2>To collect</h2><span>{toCollect.length} bag{toCollect.length === 1 ? '' : 's'} · tick what you picked up</span></div>
    {!toCollect.length && <p className="lo-muted">Nothing to collect.</p>}
    {groups.map(([area, list]) => (
      <div key={area} style={{ marginBottom: 12 }}>
        <div className="lo-muted" style={{ fontWeight: 600, margin: '6px 2px' }}>{area}</div>
        <div className="lo-run">
          {list.map(r => {
            const s = stayFor(r, stays)
            return (
              <label key={r.id} className="lo-runrow">
                <input type="checkbox" checked={picked.has(r.id)} onChange={() => toggle(r.id)} />
                <span className="lo-card__place">{s?.place ?? placeOf(r)?.label ?? r.room}</span>
                <span className="lo-runrow__who">{s?.name ?? r.contact_name ?? '–'}{r.bags ? ` · ${r.bags} bag${r.bags === 1 ? '' : 's'}` : ''}{r.note ? ` · “${r.note}”` : ''}</span>
                <span className="lo-card__age">asked {ago(r.requested_at)} ago</span>
              </label>
            )
          })}
        </div>
      </div>
    ))}
    {toCollect.length > 0 && <div className="lo-bar">
      <Button disabled={!picked.size} onClick={() => { onCollect([...picked]); setPicked(new Set()) }}>Collected {picked.size || ''}</Button>
      <Button variant="quiet" onClick={() => setPicked(new Set(toCollect.map(r => r.id)))}>Tick all</Button>
    </div>}

    <div className="lo-section"><h2>At the laundry</h2><span>{out.length} bag{out.length === 1 ? '' : 's'} · type the weight when it's back</span></div>
    {!out.length && <p className="lo-muted">Nothing at the laundry.</p>}
    <div className="lo-run">{out.map(r => <WeighRow key={r.id} r={r} s={stayFor(r, stays)} place={placeOf(r)} settings={settings} money={money} onWeigh={onWeigh} onOpen={() => onOpen(r.id)} />)}</div>
  </>
}

function WeighRow({ r, s, place, settings, money, onWeigh, onOpen }: {
  r: LaundryRequest; s: StayLite | null; place?: PlaceLite; settings: LaundrySettings; money: (n: number) => string
  onWeigh: (id: string, kg: number, notify: boolean) => Promise<boolean>; onOpen: () => void
}) {
  const [kg, setKg] = useState('')
  const [tell, setTell] = useState(true)
  const [busy, setBusy] = useState(false)
  const n = Number(kg.replace(',', '.'))
  return (
    <div className="lo-runrow">
      <button className="lo-card__place" style={{ border: 0, background: 'none', padding: 0, cursor: 'pointer' }} onClick={onOpen}>{s?.place ?? place?.label ?? r.room}</button>
      <span className="lo-runrow__who">{s?.name ?? r.contact_name ?? '–'} · out {ago(r.collected_at ?? r.requested_at)}</span>
      <input className="v4-input lo-kg" inputMode="decimal" placeholder="kg" value={kg} onChange={e => setKg(e.target.value)} aria-label="Weight in kg" />
      <label style={{ fontSize: 12.5, display: 'flex', gap: 4, alignItems: 'center' }}><input type="checkbox" checked={tell} onChange={e => setTell(e.target.checked)} />Tell them</label>
      <Button size="sm" disabled={busy || !(n > 0)} onClick={async () => { setBusy(true); if (await onWeigh(r.id, n, tell)) setKg(''); setBusy(false) }}>
        Save{n > 0 ? ` · ${money(Math.round(n * settings.price_per_kg * 100) / 100)}` : ''}
      </Button>
    </div>
  )
}

/* ─── Money ─── */

function Money({ rows, stays, focus, money, k, onOpen, onFocus, onPaid, onExport }: {
  rows: LaundryRequest[]; stays: StayLite[]; focus: string[] | null; money: (n: number) => string; k: ReturnType<typeof kpis>
  onOpen: (id: string) => void; onFocus: (ids: string[] | null) => void; onPaid: (ids: string[]) => void; onExport: () => void
}) {
  const [status, setStatus] = useState<'all' | LaundryStatus>('all')
  const [period, setPeriod] = useState<'7' | '30' | '90' | 'all'>('30')
  const [q, setQ] = useState('')
  const ages = aging(rows)
  const maxAge = Math.max(1, ...ages.map(a => a.amount))
  const weeks = weekly(rows, 8)
  const bal = balances(rows, stays).filter(b => b.owed > 0 || b.paid > 0 || b.billed > 0)
  const since = period === 'all' ? 0 : Date.now() - Number(period) * 86_400_000
  const ledger = rows.filter(r => (!focus || focus.includes(r.id)) && (status === 'all' || r.status === status) && Date.parse(r.requested_at) >= since && matches(r, stayFor(r, stays), q))
  const ledgerSum = ledger.reduce((s, r) => s + (r.status !== 'cancelled' ? r.amount ?? 0 : 0), 0)
  return <>
    <Numbers focus={focus} onFocus={onFocus} items={[
      { label: 'Owed now', value: money(k.owed), sub: bagsOf(k.owedCount), tone: k.owed ? 'bad' : undefined, ids: rows.filter(r => r.status === 'owed').map(r => r.id) },
      { label: 'Owed over a week', value: money(k.owedOld), tone: k.owedOld ? 'warn' : undefined },
      { label: 'Paid, 7 days', value: money(k.paidWeek) },
      { label: 'Paid, 30 days', value: money(k.paidMonth) },
      { label: 'On stay bills, 30 days', value: money(k.billedMonth) },
    ]} />

    <div className="lo-grid2">
      <div>
        <div className="lo-section"><h2>How long it's been owed</h2></div>
        {ages.map(a => (
          <div key={a.label} className="lo-barrow">
            <span>{a.label}</span>
            <div className="lo-barrow__track"><div className="lo-barrow__fill" style={{ width: `${(a.amount / maxAge) * 100}%` }} /></div>
            <span className="lo-num">{money(a.amount)}</span>
          </div>
        ))}
      </div>
      <div>
        <div className="lo-section"><h2>By week</h2><span>weighed and charged, paid</span></div>
        <div className="lo-scroll"><table className="lo-table">
          <thead><tr><th>Week of</th><th className="lo-num">Bags</th><th className="lo-num">Kg</th><th className="lo-num">Charged</th><th className="lo-num">Paid</th></tr></thead>
          <tbody>{weeks.slice().reverse().map(w => <tr key={w.week}><td>{fmtDate(w.week, 'day')}</td><td className="lo-num">{w.bags}</td><td className="lo-num">{w.kg}</td><td className="lo-num">{money(w.charged)}</td><td className="lo-num">{money(w.paid)}</td></tr>)}</tbody>
        </table></div>
      </div>
    </div>

    <div className="lo-section"><h2>By guest</h2><span>most owed first</span></div>
    {bal.length ? <div className="lo-scroll"><table className="lo-table">
      <thead><tr><th>Guest</th><th>Room</th><th>Leaves</th><th className="lo-num">Owed</th><th className="lo-num">Oldest</th><th className="lo-num">Paid</th><th className="lo-num">On stay bill</th><th /></tr></thead>
      <tbody>{bal.map(b => <BalanceRow key={b.key} b={b} money={money} rows={rows} onFocus={onFocus} onPaid={onPaid} />)}</tbody>
    </table></div> : <p className="lo-muted">Nothing owed or paid yet.</p>}

    <div className="lo-section"><h2>Ledger</h2><span>{ledger.length} · {money(Math.round(ledgerSum * 100) / 100)}</span></div>
    <div className="lo-bar">
      <input className="v4-input" placeholder="Search room, guest, phone…" value={q} onChange={e => setQ(e.target.value)} />
      <select className="lo-select" value={status} onChange={e => setStatus(e.target.value as typeof status)} aria-label="Stage">
        <option value="all">Every stage</option>
        {(['requested', 'out', 'owed', 'paid', 'billed', 'cancelled'] as LaundryStatus[]).map(s => <option key={s} value={s}>{STATUS_LABEL[s]}</option>)}
      </select>
      <select className="lo-select" value={period} onChange={e => setPeriod(e.target.value as typeof period)} aria-label="Asked in">
        <option value="7">Last 7 days</option><option value="30">Last 30 days</option><option value="90">Last 90 days</option><option value="all">All time</option>
      </select>
      <Button size="sm" variant="secondary" onClick={onExport}>Download CSV</Button>
    </div>
    {ledger.length ? <div className="lo-scroll"><table className="lo-table">
      <thead><tr><th>Asked</th><th>Room</th><th>Guest</th><th>From</th><th>Stage</th><th className="lo-num">Kg</th><th className="lo-num">Amount</th><th>Settled</th><th className="lo-num">Ask → back</th></tr></thead>
      <tbody>{ledger.map(r => {
        const s = stayFor(r, stays)
        const h = turnaroundHours(r)
        return (
          <tr key={r.id} className="lo-click" onClick={() => onOpen(r.id)}>
            <td>{fmtDate(r.requested_at, 'dayTime')}</td>
            <td><b>{s?.place ?? r.room}</b></td>
            <td>{s?.name ?? r.contact_name ?? (r.contact_phone ? `+${r.contact_phone}` : '–')}</td>
            <td>{SOURCE[r.source]}</td>
            <td><Result tone={TONE[r.status]}>{STATUS_LABEL[r.status]}</Result></td>
            <td className="lo-num">{r.weight_kg ?? ''}</td>
            <td className="lo-num">{r.amount !== null ? money(r.amount) : ''}</td>
            <td>{r.status === 'paid' ? `${fmtDate(r.paid_at, 'day')}${r.paid_note ? ` · ${r.paid_note}` : ''}` : r.status === 'billed' ? 'stay bill' : ''}</td>
            <td className="lo-num">{h === null ? '' : h < 48 ? `${Math.round(h)}h` : `${Math.round(h / 24)}d`}</td>
          </tr>
        )
      })}</tbody>
    </table></div> : <EmptyState icon="drop" title="Nothing in this view" text="Change the stage or the period." />}
  </>
}

function BalanceRow({ b, money, rows, onFocus, onPaid }: { b: Balance; money: (n: number) => string; rows: LaundryRequest[]; onFocus: (ids: string[] | null) => void; onPaid: (ids: string[]) => void }) {
  const owedIds = rows.filter(r => b.ids.includes(r.id) && r.status === 'owed').map(r => r.id)
  const leaving = b.checkOut && Date.parse(b.checkOut) - Date.now() <= 2 * 86_400_000
  return (
    <tr className="lo-click" onClick={() => onFocus(b.ids)}>
      <td><b>{b.name}</b>{b.phone && <div className="lo-muted">+{b.phone.replace(/\D/g, '')}</div>}</td>
      <td>{b.place ?? '–'}</td>
      <td style={leaving ? { color: 'var(--rv-bad, #b91c1c)', fontWeight: 600 } : undefined}>{b.checkOut ? fmtDate(b.checkOut, 'day') : '–'}</td>
      <td className="lo-num"><b>{b.owed ? money(b.owed) : '–'}</b></td>
      <td className="lo-num">{b.owed ? `${b.oldestOwedDays}d` : ''}</td>
      <td className="lo-num">{b.paid ? money(b.paid) : ''}</td>
      <td className="lo-num">{b.billed ? money(b.billed) : ''}</td>
      <td onClick={e => e.stopPropagation()}>{owedIds.length > 0 && <Button size="sm" variant="secondary" onClick={() => onPaid(owedIds)}>Mark paid</Button>}</td>
    </tr>
  )
}

/* ─── Log ─── */

function Log({ rows, events, onOpen }: { rows: LaundryRequest[]; events: EventLite[]; onOpen: (id: string) => void }) {
  const byId = new Map(rows.map(r => [r.id, r]))
  if (!events.length) return <EmptyState icon="drop" title="No changes logged yet" text="Every collection, weight, payment and stay bill shows here, with who did it." />
  return (
    <div className="lo-scroll"><table className="lo-table">
      <thead><tr><th>When</th><th>What</th><th>Room</th><th>Detail</th><th>Who</th></tr></thead>
      <tbody>{events.map((e, i) => {
        const r = byId.get(e.request_id)
        return (
          <tr key={`${e.request_id}-${e.at}-${i}`} className="lo-click" onClick={() => onOpen(e.request_id)}>
            <td>{fmtDate(e.at, 'dayTime')}</td>
            <td>{EVENT[e.kind] ?? e.kind}</td>
            <td><b>{r?.room ?? '–'}</b></td>
            <td className="lo-muted">{[e.weight_kg ? fmtKg(e.weight_kg) : null, e.kind === 'created' && e.note ? SOURCE[e.note as LaundryRequest['source']] ?? e.note : e.note].filter(Boolean).join(' · ')}</td>
            <td>{e.by_name ?? (e.kind === 'created' || e.kind === 'weighed' || e.kind === 'told' ? 'WhatsApp' : '–')}</td>
          </tr>
        )
      })}</tbody>
    </table></div>
  )
}

/* ─── One bag: everything about it, and every step ─── */

function Drawer({ r, me, failed, stays, events, settings, money, place, onAct, onClose }: {
  r: LaundryRequest; me: string; failed: FailedTell[]; stays: StayLite[]; events: EventLite[]; settings: LaundrySettings; money: (n: number) => string
  place?: PlaceLite; onAct: (body: Record<string, unknown>) => Promise<boolean>; onClose: () => void
}) {
  const s = stayFor(r, stays)
  const [kg, setKg] = useState(r.weight_kg?.toString() ?? '')
  const [tell, setTell] = useState(true)
  const [busy, setBusy] = useState(false)
  const [stayPick, setStayPick] = useState(s?.id ?? '')
  useEffect(() => {
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', esc)
    return () => window.removeEventListener('keydown', esc)
  }, [onClose])
  const go = async (body: Record<string, unknown>, ask?: string) => {
    if (ask && !confirm(ask)) return
    setBusy(true); await onAct(body); setBusy(false)
  }
  const n = Number(kg.replace(',', '.'))
  const here = stays.filter(x => x.stage === 'on_site' || x.stage === 'arriving' || x.id === s?.id)
  const h = turnaroundHours(r)
  void me
  return <>
    <div className="lo-drawer-back" onClick={onClose} /><BackLayer onBack={onClose} />
    <aside className="lo-drawer" role="dialog" aria-label={`Laundry for ${r.room}`}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'start', gap: 10 }}>
        <div>
          <h3>{s?.place ?? place?.label ?? r.room}</h3>
          <div style={{ marginTop: 6 }}><Result tone={TONE[r.status]}>{STATUS_LABEL[r.status]}</Result></div>
        </div>
        <Button size="sm" variant="quiet" onClick={onClose}>Close</Button>
      </div>

      <dl className="lo-facts">
        <dt>Guest</dt><dd>{s ? <><b>{s.name}</b>{s.check_out ? ` · until ${fmtDate(s.check_out, 'day')}` : ''}</> : r.contact_name ?? 'Not known'}</dd>
        <dt>WhatsApp</dt><dd>{r.contact_phone ? `+${r.contact_phone}` : s?.phone ? `${s.phone} (from the stay)` : '–'}</dd>
        <dt>Asked</dt><dd>{fmtDate(r.requested_at, 'dayTime')} · {SOURCE[r.source]}{r.bags ? ` · ${r.bags} bag${r.bags === 1 ? '' : 's'}` : ''}</dd>
        {r.note && <><dt>Note</dt><dd>“{r.note}”</dd></>}
        {r.collected_at && <><dt>Collected</dt><dd>{fmtDate(r.collected_at, 'dayTime')}</dd></>}
        {r.weighed_at && <><dt>Weighed</dt><dd>{fmtDate(r.weighed_at, 'dayTime')} · {fmtKg(r.weight_kg ?? 0)} × {money(r.price_per_kg ?? 0)} = <b>{money(r.amount ?? 0)}</b>{h !== null ? ` · ${h < 48 ? `${Math.round(h)}h` : `${Math.round(h / 24)} days`} after asking` : ''}</dd></>}
        {(r.notified_at || r.notify_error) && <><dt>WhatsApp</dt><dd>{r.notified_at ? `Told ${fmtDate(r.notified_at, 'dayTime')}` : <span style={{ color: 'var(--rv-bad, #b91c1c)' }}>Not told: {r.notify_error}</span>}</dd></>}
        {failed.length > 0 && <><dt>Not sent</dt><dd style={{ color: 'var(--rv-bad, #b91c1c)' }}>{failed.map((f, i) => <div key={i}>To the {f.to}, {fmtDate(f.at, 'dayTime')}: {f.reason}.</div>)}</dd></>}
        {r.returned_at && <><dt>In the room</dt><dd>{fmtDate(r.returned_at, 'dayTime')}</dd></>}
        {r.paid_at && <><dt>Paid</dt><dd>{fmtDate(r.paid_at, 'dayTime')}{r.paid_note ? ` · ${r.paid_note}` : ''}</dd></>}
        {r.status === 'billed' && <><dt>Stay bill</dt><dd>Counted in what {s?.name ?? 'the guest'} still has to pay for the stay</dd></>}
      </dl>

      <div className="lo-steps">
        {r.status === 'requested' && <div>
          <Button disabled={busy} onClick={() => go({ action: 'collect' })}>Collected</Button>
          <span className="lo-muted">Taken to the laundry</span>
        </div>}
        {r.status === 'out' && <div><Button size="sm" variant="quiet" disabled={busy} onClick={() => go({ action: 'uncollect' })}>Not collected after all</Button></div>}
        {(r.status === 'requested' || r.status === 'out' || r.status === 'owed') && <div>
          <input className="v4-input lo-kg" inputMode="decimal" placeholder="kg" value={kg} onChange={e => setKg(e.target.value)} aria-label="Weight in kg" />
          <label style={{ fontSize: 13, display: 'flex', gap: 4, alignItems: 'center' }}><input type="checkbox" checked={tell} onChange={e => setTell(e.target.checked)} />Tell them on WhatsApp</label>
          <Button size="sm" variant={r.status === 'owed' ? 'secondary' : 'primary'} disabled={busy || !(n > 0)}
            onClick={() => go({ action: 'weigh', weight_kg: n, notify: tell }, tell ? `Tell ${s?.name ?? r.room} it's on its way and costs ${money(Math.round(n * settings.price_per_kg * 100) / 100)}?` : undefined)}>
            {r.weight_kg === null ? 'Save weight' : 'Change weight'}{n > 0 ? ` · ${money(Math.round(n * settings.price_per_kg * 100) / 100)}` : ''}
          </Button>
        </div>}
        {r.status === 'owed' && <div>
          <Button disabled={busy} onClick={() => { const how = prompt('How was it paid? (optional)'); if (how !== null) go({ action: 'paid', note: how }) }}>Mark paid</Button>
          {(r.contact_phone || s?.phone) && <Button size="sm" variant="quiet" disabled={busy} onClick={() => go({ action: 'notify' }, 'Send “on its way” again?')}>Tell them again</Button>}
        </div>}
        {r.status === 'owed' && <div>
          <select className="lo-select" value={stayPick} onChange={e => setStayPick(e.target.value)} aria-label="Whose stay bill">
            <option value="">Choose a stay…</option>
            {here.map(x => <option key={x.id} value={x.id}>{x.place ?? '–'} · {x.name}{x.check_out ? ` (until ${x.check_out})` : ''}</option>)}
          </select>
          <Button size="sm" variant="secondary" disabled={busy || !stayPick} onClick={() => go({ action: 'bill', stay_id: stayPick }, 'Put it on the stay bill? It is then paid with the stay, not with the laundry link.')}>Put on stay bill</Button>
        </div>}
        {(r.status === 'owed' || r.status === 'paid' || r.status === 'billed') && <div>
          <Button size="sm" variant="quiet" disabled={busy} onClick={() => go({ action: r.returned_at ? 'unreturned' : 'returned' })}>{r.returned_at ? 'Not in the room yet' : 'Back in the room'}</Button>
          {r.status === 'paid' && <Button size="sm" variant="quiet" disabled={busy} onClick={() => go({ action: 'unpaid' }, 'Mark as not paid?')}>Not paid</Button>}
          {r.status === 'billed' && <Button size="sm" variant="quiet" disabled={busy} onClick={() => go({ action: 'unbill' }, 'Take it off the stay bill? It is owed here again.')}>Off the stay bill</Button>}
        </div>}
        {r.status !== 'billed' && <div>
          <select className="lo-select" value={r.stay_id ?? ''} onChange={e => go({ action: 'link', stay_id: e.target.value || null })} aria-label="Whose stay">
            <option value="">{s && !r.stay_id ? `Guessed: ${s.name} (${s.place ?? '–'})` : 'Whose stay…'}</option>
            {here.map(x => <option key={x.id} value={x.id}>{x.place ?? '–'} · {x.name}</option>)}
          </select>
        </div>}
        <div>
          {r.status === 'cancelled'
            ? <Button size="sm" variant="quiet" disabled={busy} onClick={() => go({ action: 'reopen' })}>Reopen</Button>
            : (r.status !== 'paid' && r.status !== 'billed') && <Button size="sm" variant="quiet" disabled={busy} onClick={() => go({ action: 'cancel' }, `Cancel the laundry for ${r.room}?`)}>Cancel</Button>}
        </div>
      </div>

      <div className="lo-section"><h2>History</h2></div>
      {events.length ? <ul className="lo-timeline">
        {[...events].sort((a, b) => a.at.localeCompare(b.at)).map((e, i) => (
          <li key={i}><b>{EVENT[e.kind] ?? e.kind}</b>{e.weight_kg ? ` · ${fmtKg(e.weight_kg)}` : ''}{e.by_name ? ` · ${e.by_name}` : ''}<br /><small>{fmtDate(e.at, 'dayTime')}</small></li>
        ))}
      </ul> : <p className="lo-muted">Nothing logged yet.</p>}
    </aside>
  </>
}

/* ─── Log laundry for someone, or type a weigh-in ─── */

function AddPanel({ kind, places, stays, settings, onClose, onDone }: {
  kind: 'log' | 'weigh'; places: PlaceLite[]; stays: StayLite[]; settings: LaundrySettings; onClose: () => void; onDone: (r: LaundryRequest, note?: string) => void
}) {
  const [room, setRoom] = useState('')
  const [stayId, setStayId] = useState('')
  const [bags, setBags] = useState('')
  const [note, setNote] = useState('')
  const [kg, setKg] = useState('')
  const [tell, setTell] = useState(true)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const here = stays.filter(s => s.stage === 'on_site' || s.stage === 'arriving')
  const pickStay = (id: string) => { setStayId(id); const s = stays.find(x => x.id === id); if (s?.place) setRoom(s.place) }
  const n = Number(kg.replace(',', '.'))
  const submit = async (e: React.FormEvent) => {
    e.preventDefault(); setBusy(true); setErr('')
    const s = stays.find(x => x.id === stayId)
    const { ok, data } = kind === 'log'
      ? await call('/api/laundry', 'POST', { room, for_someone: true, stay_id: stayId || undefined, name: s?.name, phone: s?.phone ?? undefined, bags: Number(bags) || undefined, note })
      : await call('/api/admin/laundry/weigh-in', 'POST', { room, weight_kg: n, bags: Number(bags) || undefined, notify: tell })
    setBusy(false)
    if (!ok) { setErr(String(data.error ?? 'Could not save it.')); return }
    onDone(data.request as LaundryRequest, kind === 'weigh' && data.logged ? 'There was no open request for that room, so a new one was logged.' : undefined)
    setRoom(''); setStayId(''); setBags(''); setNote(''); setKg('')
    if (kind === 'log') onClose()
  }
  return (
    <form onSubmit={submit} className="v4-card" style={{ marginBottom: 16, display: 'grid', gap: 12 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <b>{kind === 'log' ? 'Log laundry for a guest' : 'Weigh in: what the laundry person reports'}</b>
        <Button size="sm" variant="quiet" onClick={onClose}>Close</Button>
      </div>
      <div style={{ display: 'grid', gap: 12, gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))' }}>
        {kind === 'log' && <label className="v4-field"><span>Guest</span>
          <select className="v4-input" value={stayId} onChange={e => pickStay(e.target.value)}>
            <option value="">Not someone staying</option>
            {here.map(s => <option key={s.id} value={s.id}>{s.place ?? '–'} · {s.name}</option>)}
          </select>
        </label>}
        <label className="v4-field"><span>Room or bed</span>
          <input className="v4-input" list="lo-places" value={room} onChange={e => setRoom(e.target.value)} placeholder="R4, D1-3, GH1…" required maxLength={80} />
        </label>
        {kind === 'weigh' && <label className="v4-field"><span>Weight <small>kg</small></span>
          <input className="v4-input" inputMode="decimal" value={kg} onChange={e => setKg(e.target.value)} placeholder="3.2" required />
        </label>}
        <label className="v4-field"><span>Bags <small>optional</small></span>
          <input className="v4-input" inputMode="numeric" value={bags} onChange={e => setBags(e.target.value)} placeholder="1" />
        </label>
        {kind === 'log' && <label className="v4-field"><span>Note <small>optional</small></span>
          <input className="v4-input" value={note} onChange={e => setNote(e.target.value)} placeholder="Whites, delicate" maxLength={500} />
        </label>}
      </div>
      <datalist id="lo-places">{places.map(p => <option key={p.id} value={p.label}>{p.name}</option>)}</datalist>
      <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
        <Button type="submit" disabled={busy || !room.trim() || (kind === 'weigh' && !(n > 0))}>
          {busy ? 'Saving…' : kind === 'log' ? 'Log laundry' : `Save weight${n > 0 ? ` · ${fmtMoney(Math.round(n * settings.price_per_kg * 100) / 100, settings.currency)}` : ''}`}
        </Button>
        {kind === 'weigh' && <label style={{ fontSize: 13, display: 'flex', gap: 4, alignItems: 'center' }}><input type="checkbox" checked={tell} onChange={e => setTell(e.target.checked)} />Tell the room on WhatsApp</label>}
        {err && <span style={{ color: 'var(--rv-bad, #b91c1c)', fontSize: 13 }}>{err}</span>}
      </div>
    </form>
  )
}
