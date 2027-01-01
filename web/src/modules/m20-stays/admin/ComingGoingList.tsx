'use client'

/**
 * Bookings › Arriving & leaving, drawn (the data is ComingGoing's dayRows). A name opens the person's side panel, as a
 * Calendar bar does; **Arrived** moves a stay that has started to On site, or confirms one the daily job moved there
 * (Arrived?, decision #157), through public.stay_arrived, which logs it. It's one tap on a phone, so it can be undone for a few seconds (back to the status it
 * had); later, the stay page's More has "Not arrived yet". Only admins see it: the database lets only them move a
 * booked stay (private.stays_guard).
 */
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useEffect, useRef, useState } from 'react'
import { Icon, Result, Tag } from '@/core/components/v4'
import { createClient } from '@/core/lib/supabase/client'
import { addDays, day, telLink, waHello, whatsappLink } from '../lib/show'
import type { ContactRow } from './contacts-server'
import type { Ctx } from './ContactsTable'
import type { DayRow, dayRows } from './ComingGoing'
import type { Stage } from '../lib/stages'
import { Fold } from './Fold'
import { PersonPanel } from './PersonPanel'
import { fmtDate } from '@/core/lib/format'

const weekday = (d: string) => fmtDate(d, 'dow')

/** How long Undo stays on screen after Arrived */
const UNDO_MS = 8000

function Row({ r, leaver, today, canOpen, canMove, onOpen, onArrived, busy, me }: {
  r: DayRow; me?: string | null; leaver: boolean; today: string; canOpen: boolean; canMove: boolean; onOpen: () => void; onArrived: () => void; busy: boolean
}) {
  const wa = r.noWhatsapp ? telLink(r.phone) : whatsappLink(r.phone, waHello({ guest: r.name.split(' ')[0], me }))
  const when = r.late ? 'Late' : r.date === today ? 'Today' : r.date === addDays(today, 1) ? 'Tomorrow' : weekday(r.date)
  // Arrived: on or after the arrival day, while the stay isn't On site yet, or is On site unconfirmed (Arrived?)
  const canArrive = canMove && !leaver && r.date <= today && (r.stage !== 'on_site' || !!r.toConfirm) && r.stage !== 'left'
  return (
    <li className={`cg-row${r.late ? ' cg-row--late' : ''}`}>
      <span className="cg-day"><small>{when}</small><b>{day(r.date)}</b></span>
      <span className="cg-main">
        {canOpen
          ? <button type="button" className="cg-open no-min-height" onClick={onOpen}>{r.name}</button>
          : <Link prefetch={false} className="cg-open no-min-height" href={`/admin/stays/${r.stayId}`}>{r.name}</Link>}
        <small className="cg-meta">
          {r.late && <><b>Not marked arrived yet</b> · </>}
          {r.time && <><b>Arrives {r.time}</b> · </>}
          {[r.room ?? 'No room', r.nights ? `${r.nights} ${r.nights === 1 ? 'night' : 'nights'}` : null].filter(Boolean).join(' · ')}
          {leaver && r.stage === 'left' && <> · <b>Departed</b></>}
          {!leaver && r.stage === 'on_site' && <> · <b>{r.toConfirm ? 'Arrived? Not confirmed yet' : 'On site'}</b></>}
        </small>
        {(r.due || r.turnover !== undefined || r.stillShared || r.alsoOn || r.food.length > 0) && (
          <span className="cg-tags">
            {r.alsoOn && <Tag icon="calendar">{leaver ? 'Arrives' : 'Leaves'} {weekday(r.alsoOn)} {day(r.alsoOn)}</Tag>}
            {r.due && <Result tone="attention" icon={null}>{r.due} still to pay{leaver ? ' before they leave' : ''}</Result>}
            {r.turnover === true && <Result tone="attention" icon="bed">Next guest the same day</Result>}
            {r.turnover === false && r.room && <Tag icon="bed">Room available after</Tag>}
            {r.stillShared && <Tag icon="bed">Shared: the other guest stays on</Tag>}
            {r.food.map((f, i) => (
              <span key={i} className="cg-food">
                {f.diet && <Tag icon="bowl">{f.who ? `${f.who}: ` : ''}{f.diet}</Tag>}
                {f.allergies && <Result tone="attention">{f.who && !f.diet ? `${f.who}: ` : ''}{f.allergies}</Result>}
              </span>
            ))}
          </span>
        )}
      </span>
      <span className="cg-acts">
        {canArrive && (
          <button type="button" className="v4-btn v4-btn--primary v4-btn--sm cg-arrived" disabled={busy} onClick={onArrived}>
            <Icon name="check" size={14} /><span>Arrived</span>
          </button>
        )}
        {wa && (
          <a className="v4-btn v4-btn--secondary v4-btn--sm cg-wa" href={wa} target={r.noWhatsapp ? undefined : '_blank'} rel="noopener">
            <Icon name={r.noWhatsapp ? 'phone' : 'chat'} size={14} /><span>{r.noWhatsapp ? 'Call' : 'WhatsApp'}</span>
          </a>
        )}
      </span>
    </li>
  )
}

export function ComingGoingList({ rows, ready, today, people, ctx }: {
  rows: ReturnType<typeof dayRows>; ready: boolean; today: string; people: ContactRow[]; ctx: Ctx
}) {
  const router = useRouter()
  const [open, setOpen] = useState<{ key: string; stayId: string; row: ContactRow } | null>(null)
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const [done, setDone] = useState('')
  // The last Arrived, while it can still be undone: the stay and the status it had
  const [undo, setUndo] = useState<{ stayId: string; name: string; from: Stage; confirmOnly: boolean } | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current) }, [])
  const byKey = new Map(people.map(p => [p.key, p]))
  // A new email can change the row's key: found again by the stay, else as it was when opened
  const panelRow = open ? byKey.get(open.key) ?? people.find(p => p.stay?.id === open.stayId) ?? open.row : null

  async function arrived(r: DayRow) {
    setBusy(r.stayId); setError(''); setDone('')
    // One database function for the screens and the agent: it moves the stay On site (or confirms it there) and logs who
    const { error: e } = await createClient().rpc('stay_arrived', { p_stay: r.stayId })
    setBusy('')
    if (e) return setError(`That didn't save: ${e.message}`)
    setDone(`${r.name}: On site`)
    if (timer.current) clearTimeout(timer.current)
    setUndo({ stayId: r.stayId, name: r.name, from: r.stage, confirmOnly: r.stage === 'on_site' })
    timer.current = setTimeout(() => setUndo(null), UNDO_MS)
    router.refresh()
  }

  async function undoArrived() {
    if (!undo) return
    const u = undo
    if (timer.current) clearTimeout(timer.current)
    setUndo(null); setBusy(u.stayId); setError('')
    // Back to the status it had (the trigger clears the confirmation), or, when it was already On site, back to Arrived?;
    // the log keeps both
    const db = createClient()
    const { error: e } = u.confirmOnly
      ? await db.from('stays').update({ arrived_at: null, arrived_by: null }).eq('id', u.stayId).eq('stage', 'on_site')
      : await db.from('stays').update({ stage: u.from }).eq('id', u.stayId).eq('stage', 'on_site')
    if (!e && u.confirmOnly) await db.from('stay_events').insert({ stay_id: u.stayId, kind: 'changed', body: 'Arrival not confirmed after all (Undo)' })
    setBusy('')
    if (e) return setError(`That didn't undo: ${e.message}`)
    setDone(`${u.name}: not arrived yet`)
    router.refresh()
  }

  const block = (title: string, list: DayRow[], n: number, leaver: boolean) => (
    <Fold id={leaver ? 'leaving' : 'arriving'} title={title} count={n}>
      {list.length === 0 ? <p className="sty-quiet">Nobody this week.</p> : (
        <ul className="cg-list">{list.map(r => (
          <Row key={`${title}-${r.stayId}`} r={r} leaver={leaver} today={today} busy={busy === r.stayId} canMove={ctx.access.admin} me={ctx.access.me}
            canOpen={!!r.rowKey && byKey.has(r.rowKey)} onOpen={() => { const row = r.rowKey ? byKey.get(r.rowKey) : null; if (row) setOpen({ key: row.key, stayId: r.stayId, row }) }}
            onArrived={() => void arrived(r)} />
        ))}</ul>
      )}
    </Fold>
  )
  return (
    <div className="sty-today">
      {!ready && <p className="sty-quiet"><Icon name="info" size={14} /> Diet and allergies show here once Edit profile asks for them.</p>}
      {error && <p className="ct-error" role="alert">{error}</p>}
      <p className="sr-only" role="status">{done}</p>
      {block('Arriving this week', rows.arriving, rows.people.arriving, false)}
      {block('Leaving this week', rows.leaving, rows.people.leaving, true)}
      {rows.people.total < rows.people.arriving + rows.people.leaving && (
        <p className="sty-quiet">Someone who comes and goes this week is in both lists; the tab counts each person once ({rows.people.total}).</p>
      )}
      {undo && (
        <div className="v4-toast cg-undo">
          <span><b className="cg-undo__who">{undo.name}</b> is On site</span>
          <button type="button" className="cg-undo__btn no-min-height" onClick={() => void undoArrived()}>Undo</button>
        </div>
      )}
      {panelRow && <PersonPanel key={open?.stayId} docked r={panelRow} ctx={ctx} stayId={open?.stayId} onClose={() => setOpen(null)} />}
    </div>
  )
}
