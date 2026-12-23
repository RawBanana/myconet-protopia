'use client'

import { useServerState } from '@/core/lib/use-server-state'
import { useMemo, useState } from 'react'
import { Button, Card, Chip, ChipRow, EmptyState, List, ListRow, PageHeader, Result, SectionHead } from '@/core/components/v4'
import { fmtDate } from '@/core/lib/format'
import { fmtKg, fmtMoney, STATUS_LABEL, totals, type LaundryRequest, type LaundrySettings, type LaundryStatus } from './parse'

/**
 * The Laundry tab. Everyone: "I have laundry" (room and WhatsApp number filled in from their stay) and their own
 * requests, with what they owe and the payment link. Admins: every room's ledger (waiting to be weighed, owed, paid),
 * the weight (which tells the room on WhatsApp), Mark paid, and the settings. Writes go through /api/laundry and
 * /api/admin/laundry.
 */

type View = 'requested' | 'owed' | 'paid' | 'all'

const TONE: Record<LaundryStatus, 'attention' | 'bad' | 'good' | 'neutral'> = { requested: 'attention', out: 'neutral', owed: 'bad', paid: 'good', billed: 'good', cancelled: 'neutral' }
const SOURCE: Record<LaundryRequest['source'], string> = { portal: 'on the portal', whatsapp: 'on WhatsApp', staff: 'by the laundry', admin: 'by the team' }

async function call(url: string, method: string, body: unknown): Promise<{ ok: boolean; data: Record<string, unknown> }> {
  const res = await fetch(url, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).catch(() => null)
  const data = res ? await res.json().catch(() => ({})) : { error: 'No connection.' }
  return { ok: !!res?.ok, data }
}

export default function LaundryPage({ admin, me, initial, settings: initialSettings, rooms, room: myRoom, phone: myPhone, initialError }: {
  admin: boolean; me: string; initial: LaundryRequest[]; settings: LaundrySettings; rooms: string[]; room: string; phone: string; initialError: string
}) {
  const [rows, setRows] = useServerState(initial)
  const [settings, setSettings] = useServerState(initialSettings)
  const [error, setError] = useServerState(initialError)
  const [view, setView] = useState<View>('requested')
  const put = (r: LaundryRequest) => setRows(xs => [r, ...xs.filter(x => x.id !== r.id)].sort((a, b) => b.requested_at.localeCompare(a.requested_at)))

  const mine = rows.filter(r => r.profile_id === me)
  const t = useMemo(() => totals(rows), [rows])
  const shown = view === 'all' ? rows : rows.filter(r => r.status === view)
  const price = `${fmtMoney(settings.price_per_kg, settings.currency)} per kilo`

  return (
    <div className="v4-page">
      <PageHeader title="Laundry"
        subtitle={<>Leave your bag, tell us here or on WhatsApp (“laundry room 4”). It’s washed off-site and weighed: <b>{price}</b>. We message you when it’s on its way, with the link to pay.</>} />
      {error && <p className="v4-hint" style={{ color: 'var(--rv-bad, #b91c1c)' }}>{error}</p>}

      <RequestForm admin={admin} rooms={rooms} room={myRoom} phone={myPhone} onDone={put} onError={setError} />

      {!admin && (
        <>
          <SectionHead title="Your laundry" />
          {mine.length ? (
            <List>
              {mine.map(r => (
                <ListRow key={r.id} title={r.room}
                  meta={<>{fmtDate(r.requested_at, 'dayTime')}{r.weight_kg !== null && <> · {fmtKg(r.weight_kg)} · <b>{fmtMoney(r.amount ?? 0, r.currency)}</b></>}</>}
                  trail={<span style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                    <Result tone={TONE[r.status]}>{STATUS_LABEL[r.status]}</Result>
                    {r.status === 'owed' && settings.payment_link && <Button size="sm" href={settings.payment_link}>Pay</Button>}
                  </span>} />
              ))}
            </List>
          ) : <EmptyState icon="drop" title="No laundry yet" text="When you ask for laundry it shows here, with what it weighed and what you owe." />}
        </>
      )}

      {admin && (
        <>
          <SectionHead title="Ledger" />
          <p className="v4-hint">
            <b>{t.waiting}</b> waiting to be weighed · <b>{fmtMoney(t.owed, settings.currency)}</b> owed by {t.owedCount} · <b>{fmtMoney(t.paid, settings.currency)}</b> paid ({t.paidCount}) · {fmtKg(t.kg)} washed
          </p>
          <ChipRow>
            <Chip on={view === 'requested'} onClick={() => setView('requested')} count={t.waiting}>To weigh</Chip>
            <Chip on={view === 'owed'} onClick={() => setView('owed')} count={t.owedCount}>Owed</Chip>
            <Chip on={view === 'paid'} onClick={() => setView('paid')} count={t.paidCount}>Paid</Chip>
            <Chip on={view === 'all'} onClick={() => setView('all')}>All</Chip>
          </ChipRow>
          {shown.length
            ? <div style={{ display: 'grid', gap: 8, marginTop: 10 }}>{shown.map(r => <LedgerRow key={r.id} r={r} settings={settings} onDone={put} onError={setError} />)}</div>
            : <EmptyState icon="drop" title="Nothing here" text={view === 'requested' ? 'No laundry waiting to be weighed.' : 'No laundry in this list yet.'} />}
          <Settings settings={settings} onSaved={setSettings} />
        </>
      )}
    </div>
  )
}

function RequestForm({ admin, rooms, room: initialRoom, phone: initialPhone, onDone, onError }: {
  admin: boolean; rooms: string[]; room: string; phone: string; onDone: (r: LaundryRequest) => void; onError: (e: string) => void
}) {
  const [room, setRoom] = useState(admin ? '' : initialRoom)
  const [phone, setPhone] = useState(admin ? '' : initialPhone)
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [sent, setSent] = useState('')
  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    setBusy(true); setSent('')
    const { ok, data } = await call('/api/laundry', 'POST', { room, phone, note, for_someone: admin })
    setBusy(false)
    if (!ok) { onError(String(data.error ?? 'Could not save it.')); return }
    onError('')
    onDone(data.request as LaundryRequest)
    setSent(`Logged for ${(data.request as LaundryRequest).room}. We’ll message you when it’s weighed.`)
    setNote('')
    if (admin) { setRoom(''); setPhone('') }
  }
  return (
    <Card>
      <form onSubmit={submit} style={{ display: 'grid', gap: 12 }}>
        <b>{admin ? 'Log laundry for a room' : 'I have laundry'}</b>
        <div style={{ display: 'grid', gap: 12, gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))' }}>
          <label className="v4-field"><span>Room</span>
            <input className="v4-input" list="laundry-rooms" value={room} onChange={e => setRoom(e.target.value)} placeholder="Room 4" required maxLength={80} />
          </label>
          <label className="v4-field"><span>WhatsApp number <small>with country code</small></span>
            <input className="v4-input" type="tel" value={phone} onChange={e => setPhone(e.target.value)} placeholder="+506 8888 7777" />
          </label>
          <label className="v4-field"><span>Note <small>optional</small></span>
            <input className="v4-input" value={note} onChange={e => setNote(e.target.value)} placeholder="2 bags" maxLength={500} />
          </label>
        </div>
        <datalist id="laundry-rooms">{rooms.map(r => <option key={r} value={r} />)}</datalist>
        <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
          <Button type="submit" disabled={busy || !room.trim()}>{busy ? 'Saving…' : admin ? '+ Log laundry' : 'Ask for laundry'}</Button>
          {sent && <Result tone="good">{sent}</Result>}
        </div>
      </form>
    </Card>
  )
}

function LedgerRow({ r, settings, onDone, onError }: {
  r: LaundryRequest; settings: LaundrySettings; onDone: (r: LaundryRequest) => void; onError: (e: string) => void
}) {
  const [kg, setKg] = useState(r.weight_kg?.toString() ?? '')
  const [tell, setTell] = useState(true)
  const [busy, setBusy] = useState(false)
  const act = async (body: Record<string, unknown>, ask?: string) => {
    if (ask && !confirm(ask)) return
    setBusy(true)
    const { ok, data } = await call(`/api/admin/laundry/${r.id}`, 'PATCH', body)
    setBusy(false)
    if (!ok) { onError(String(data.error ?? 'Could not change it.')); return }
    onError('')
    onDone(data.request as LaundryRequest)
  }
  const kgNum = Number(kg.replace(',', '.'))
  const preview = kgNum > 0 ? fmtMoney(Math.round(kgNum * settings.price_per_kg * 100) / 100, settings.currency) : ''
  return (
    <Card>
      <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', alignItems: 'baseline' }}>
        <b style={{ fontSize: 15 }}>{r.room}</b>
        <Result tone={TONE[r.status]}>{STATUS_LABEL[r.status]}</Result>
        {r.amount !== null && <b>{fmtMoney(r.amount, r.currency)}</b>}
        {r.weight_kg !== null && <span className="v4-hint" style={{ margin: 0 }}>{fmtKg(r.weight_kg)} at {fmtMoney(r.price_per_kg ?? 0, r.currency)}/kg</span>}
      </div>
      <div className="v4-hint" style={{ margin: '4px 0 0' }}>
        {[r.contact_name, r.contact_phone && `+${r.contact_phone}`].filter(Boolean).join(' · ') || 'No contact'} · asked {SOURCE[r.source]}, {fmtDate(r.requested_at, 'dayTime')}
        {r.note && <> · “{r.note}”</>}
        {r.weighed_at && <> · weighed {fmtDate(r.weighed_at, 'dayTime')}</>}
        {r.notified_at && <> · told on WhatsApp {fmtDate(r.notified_at, 'dayTime')}</>}
        {r.paid_at && <> · paid {fmtDate(r.paid_at, 'dayTime')}{r.paid_note && ` (${r.paid_note})`}</>}
      </div>
      {r.notify_error && r.status === 'owed' && <div className="v4-hint" style={{ margin: '4px 0 0', color: 'var(--rv-bad, #b91c1c)' }}>Not told on WhatsApp: {r.notify_error}</div>}
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center', marginTop: 10 }}>
        {(r.status === 'requested' || r.status === 'owed') && (
          <>
            <input className="v4-input" style={{ width: 90 }} inputMode="decimal" value={kg} onChange={e => setKg(e.target.value)} placeholder="kg" aria-label="Weight in kg" />
            <label style={{ fontSize: 13, display: 'flex', gap: 4, alignItems: 'center' }}>
              <input type="checkbox" checked={tell} onChange={e => setTell(e.target.checked)} /> Tell them on WhatsApp
            </label>
            <Button size="sm" variant="secondary" disabled={busy || !(kgNum > 0)}
              onClick={() => act({ action: 'weigh', weight_kg: kgNum, notify: tell }, tell ? `Send “on its way, ${preview}” to ${r.room} on WhatsApp?` : undefined)}>
              {r.weight_kg === null ? 'Save weight' : 'Change weight'}{preview && ` · ${preview}`}
            </Button>
          </>
        )}
        {r.status === 'owed' && <Button size="sm" disabled={busy} onClick={() => act({ action: 'paid', note: prompt('How was it paid? (optional)') ?? '' })}>Mark paid</Button>}
        {r.status === 'owed' && r.contact_phone && (
          <Button size="sm" variant="quiet" disabled={busy} onClick={() => act({ action: 'notify' }, `Send “on its way” to ${r.room} on WhatsApp again?`)}>Send WhatsApp again</Button>
        )}
        {r.status === 'paid' && <Button size="sm" variant="quiet" disabled={busy} onClick={() => act({ action: 'unpaid' }, 'Mark this as not paid?')}>Not paid</Button>}
        {r.status === 'cancelled'
          ? <Button size="sm" variant="quiet" disabled={busy} onClick={() => act({ action: 'reopen' })}>Reopen</Button>
          : r.status !== 'paid' && <Button size="sm" variant="quiet" disabled={busy} onClick={() => act({ action: 'cancel' }, `Cancel the laundry for ${r.room}?`)}>Cancel</Button>}
      </div>
    </Card>
  )
}

export function Settings({ settings, onSaved }: { settings: LaundrySettings; onSaved: (s: LaundrySettings) => void }) {
  const [s, setS] = useState({ ...settings, phones: settings.staff_phones.join(', ') })
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState('')
  const save = async (patch: Partial<typeof s> = {}) => {
    const next = { ...s, ...patch }
    setBusy(true); setMsg('')
    const { ok, data } = await call('/api/admin/laundry/settings', 'PUT', { ...next, staff_phones: next.phones })
    setBusy(false)
    if (!ok) { setMsg(String(data.error ?? 'Could not save.')); return }
    const saved = data.settings as LaundrySettings
    setS({ ...saved, phones: saved.staff_phones.join(', ') }); onSaved(saved); setMsg('Saved')
  }
  const toggle = () => {
    if (!s.whatsapp_on && !confirm('Turn on laundry on WhatsApp? From now on the number answers laundry messages and tells rooms when their laundry is on its way, with real WhatsApp messages.')) return
    save({ whatsapp_on: !s.whatsapp_on })
  }
  const field = (label: string, key: 'price_per_kg' | 'currency' | 'phones' | 'payment_link' | 'ready_template_name' | 'ready_template_language', hint?: string, placeholder?: string) => (
    <label className="v4-field"><span>{label}{hint && <small>{hint}</small>}</span>
      <input className="v4-input" value={String(s[key] ?? '')} placeholder={placeholder} onChange={e => setS(x => ({ ...x, [key]: e.target.value }))} />
    </label>
  )
  return (
    <details style={{ marginTop: 28 }}>
      <summary style={{ cursor: 'pointer', fontWeight: 600 }}>Laundry settings</summary>
      <Card>
        <div style={{ display: 'grid', gap: 12 }}>
          <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
            <b>Laundry on WhatsApp</b>
            <Result tone={s.whatsapp_on ? 'good' : 'neutral'}>{s.whatsapp_on ? 'On' : 'Off'}</Result>
            <Button size="sm" variant="secondary" disabled={busy} onClick={toggle}>{s.whatsapp_on ? 'Turn off' : 'Turn on'}</Button>
          </div>
          <p className="v4-hint" style={{ margin: 0 }}>
            When on, “laundry room 4” sent to the WhatsApp number is logged and answered, and the laundry person’s “Room 4 3.2kg”
            (one bag per line, from the number below) weighs the room’s open request and tells the room what it costs.
          </p>
          <div style={{ display: 'grid', gap: 12, gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))' }}>
            {field('Price per kilo', 'price_per_kg')}
            {field('Currency', 'currency', 'USD, CRC…')}
            {field('Laundry person’s WhatsApp', 'phones', 'with country code; commas between', '50688887777')}
            {field('Payment link', 'payment_link', 'empty: “link to follow”', 'https://…')}
            {field('Template for “on its way”', 'ready_template_name', 'after 24 hours of silence', 'laundry_ready')}
            {field('Template language', 'ready_template_language', undefined, 'en')}
          </div>
          <p className="v4-hint" style={{ margin: 0 }}>
            WhatsApp only lets the number write freely within 24 hours of the person’s last message. After that “on its way” needs an
            approved template with {'{{1}}'} room, {'{{2}}'} weight, {'{{3}}'} amount and {'{{4}}'} payment link.
          </p>
          <div style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
            <Button disabled={busy} onClick={() => save()}>{busy ? 'Saving…' : 'Save'}</Button>
            {msg && <span className="v4-hint" style={{ margin: 0 }}>{msg}</span>}
          </div>
        </div>
      </Card>
    </details>
  )
}
