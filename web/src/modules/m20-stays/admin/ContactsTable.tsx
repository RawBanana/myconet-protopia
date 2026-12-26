'use client'

/**
 * Admin › Stays, the CRM (Sonia, 28 Nov: "a beautiful rich CRM with immediate actions outlined"). Every person who asked
 * for or booked a stay, one row each. Each row shows its **one next action** as a clear button (Reply on WhatsApp,
 * Check payment, Confirm, Send the Finish booking link, Send the link again…) and the rest under More, all done
 * in the row. The database decides who may do what (notes, next step, the early stages: the team; confirm, decline,
 * checked: admins); a row offers only what the person may do.
 *
 * `ContactsTable` is the Contacts view (filters, a dense table on computers, cards on phones); `ActionList` is the same
 * rows as a short list of cards, for Today and Payments.
 */
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useMemo, useState } from 'react'
import { useHydrated, useMedia, useStored } from '../lib/stored'
import { EmptyState, Icon, Result, type IconName } from '@/core/components/v4'
import { createClient } from '@/core/lib/supabase/client'
import { ClosedNote } from './ClosedNote'
import { MinStayNote } from './MinStayNote'
import { defaultDeposit } from '../lib/deal'
import { wisePayMe } from '../lib/config'
import { canMoveStage, STAGES, STAGE_LABEL, STATUS_LABEL, type Status } from '../lib/stages'
import { GUEST_TYPES, GUEST_TYPE_LABEL, type GuestType } from '../lib/guest-type'
import { actionRank, chipHas, onSiteByDates, PHASES, rowStatus, stc } from './status-ui'
import { ClashLine, PersonPanel } from './PersonPanel'
import '../status.css'
import { dates, day, money, smsLink, telLink, waHello, whatsappLink } from '../lib/show'
import type { StayAccess } from '../lib/types'
import type { Account, ContactRow, Needs } from './contacts-server'
import { linkEmail, needsAction, nextAction, URGENCY, type ActionKey } from './next-action'
import { SheetTable, type GroupBy } from './SheetTable'
import { showPhone } from '../book/PhoneField'
import { StatusPill } from './StatusPill'
import '../contacts.css'
import { fmtDate } from '@/core/lib/format'

const NEEDS: Record<Needs, string> = { new: 'New request', payment: 'Payment to check', overdue: 'Next step late', link: 'Link not opened', missing: 'Missing items', deposit: 'No deposit, arriving soon' }
const ACCOUNT: Record<Account, string> = { none: 'No account', guest: 'Guest', account: 'Has an account', shown: 'Shown to members' }

type Panel = '' | 'note' | 'next' | 'stage' | 'confirm' | 'decline' | 'check' | 'meet' | 'link'
type Sort = 'action' | 'next' | 'touch' | 'name'
export interface Ctx { access: StayAccess; today: string; meetLink: string; holdDays: number }

export interface JoinApp { id: string; name: string; status: string; at: string }

export function ContactsTable({ rows: all, access, today, everyone, meetLink, holdDays, review = [], joins = [], tests = 0, showTests = false }: {
  rows: ContactRow[]; access: StayAccess; today: string; everyone: boolean; meetLink: string; holdDays: number
  /** People marked Test account (left out of every list and count on the server unless showTests) */
  tests?: number; showTests?: boolean
  /** Applications to review (stay requests before a yes whose action is due), shown as a strip on top */
  review?: ContactRow[]
  /** Join applications waiting for a steward */
  joins?: JoinApp[]
}) {
  const [q, setQ] = useState('')
  const [stage, setStage] = useState<Status | 'none' | ''>('')
  // Off until asked for, in both views (switching to Cards used to turn it on silently while All stayed highlighted)
  const [needsOnly, setNeedsOnly] = useState(false)
  // Applications to the apprentice program (the booking's own short flow): one chip, shown when there are any
  const [appsOnly, setAppsOnly] = useState(false)
  const [sort, setSort] = useState<Sort>('action')
  const [type, setType] = useState<GuestType | ''>('')
  const [month, setMonth] = useState('')
  const [openKey, setOpenKey] = useState('')
  // Opened from a review card's "Approve or decline": the panel scrolls to those buttons (on a phone they were a long
  // scroll down, re-test 29 Nov)
  const [decideOpen, setDecideOpen] = useState(false)
  // The grid (the team's sheet's columns) is the default on a computer, Cards on a phone (the grid needs width);
  // Cards has every action in the row. The choice is remembered on this device, per screen size (one key used to
  // switch a computer to Cards when Cards was picked on a phone)
  const phone = useMedia('(max-width: 600px)')
  const [sheetStored, storeSheet] = useStored(phone ? 'stays-sheet-phone' : 'stays-sheet')
  const hydrated = useHydrated()
  const sheet = sheetStored === null ? !phone : sheetStored !== '0'
  const setSheet = (on: boolean) => storeSheet(on ? '1' : '0')
  const [groupStored, storeGroup] = useStored('stays-group-by')
  const groupBy = (['status', 'type', 'month'].includes(groupStored ?? '') ? groupStored : '') as GroupBy

  // Test accounts (member tiers' override) are left out on the server, of every list and count, unless asked for
  const rows = all
  const query = (p: Record<string, boolean>) => { const q = new URLSearchParams(); if (p.everyone) q.set('everyone', '1'); if (p.tests) q.set('tests', '1'); const t = q.toString(); return `/admin/people${t ? `?${t}` : ''}` }
  const counts = useMemo(() => {
    const c = new Map<string, number>()
    for (const r of rows) {
      const k = rowStatus(r) ?? 'none'; c.set(k, (c.get(k) ?? 0) + 1)
      if (k === 'arrived_unconfirmed') c.set('on_site', (c.get('on_site') ?? 0) + 1)
    }
    return c
  }, [rows])
  const needing = rows.filter(r => needsAction(r, { access, today })).length
  const byDates = useMemo(() => onSiteByDates(rows, today), [rows, today])
  const months = useMemo(() => [...new Set(rows.map(r => r.stay?.checkIn?.slice(0, 7)).filter(Boolean) as string[])].sort(), [rows])

  const shown = useMemo(() => {
    const words = q.trim().toLowerCase()
    const list = rows.filter(r =>
      (!needsOnly || needsAction(r, { access, today }))
      && (!appsOnly || !!r.stay?.application)
      && (!stage || (stage === 'none' ? !rowStatus(r) : chipHas(stage, rowStatus(r))))
      && (!type || r.sheet?.guestType === type)
      && (!month || r.stay?.checkIn?.slice(0, 7) === month)
      && (!words || [r.name, r.email, r.phone, r.stay?.ref, r.stay?.room, r.cameFrom].some(v => v?.toLowerCase().includes(words))))
    // Needs action: by status (Applied, then waiting on money, Fully paid, Staying, the closed ones); within one, what's
    // due now first, the most urgent first; then by arrival (Departed: the most recent first)
    const due = (r: ContactRow) => { const a = nextAction(r, { access, today }); return a.now ? URGENCY[a.key] : 99 }
    const by: Record<Sort, (a: ContactRow, b: ContactRow) => number> = {
      action: (a, b) => actionRank(rowStatus(a)) - actionRank(rowStatus(b)) || due(a) - due(b)
        || (a.stay?.status === 'left' ? (b.stay?.checkOut ?? '').localeCompare(a.stay?.checkOut ?? '') : (a.stay?.checkIn ?? '9999').localeCompare(b.stay?.checkIn ?? '9999'))
        || a.name.localeCompare(b.name),
      next: (a, b) => (a.nextStepOn ?? '9999').localeCompare(b.nextStepOn ?? '9999') || b.needs.length - a.needs.length || a.name.localeCompare(b.name),
      touch: (a, b) => (b.lastTouch?.at ?? '').localeCompare(a.lastTouch?.at ?? ''),
      name: (a, b) => a.name.localeCompare(b.name),
    }
    return [...list].sort(by[sort])
  }, [rows, q, stage, needsOnly, appsOnly, sort, type, month, access, today])
  const applications = rows.filter(r => r.stay?.application).length

  const ctx: Ctx = { access, today, meetLink, holdDays }
  const open = all.find(r => r.key === openKey) ?? review.find(r => r.key === openKey) ?? null
  const filtered = !!(stage || type || month || q || appsOnly)

  if (!all.length && !joins.length) return <EmptyState icon="users" title="Nobody has asked for a stay yet" text="Share the booking link (/book), or add a stay by hand for a request that came by WhatsApp." action={{ href: '/admin/stays/new', label: '+ Add a stay' }} />

  return (
    <div className="ct">
      {(review.length > 0 || joins.length > 0) && <ReviewStrip review={review} joins={joins} ctx={ctx} onOpen={(r, decide) => { setOpenKey(r.key); setDecideOpen(!!decide) }} />}

      <h2 className="sty-h2">Contacts</h2>
      <div className="ct-tools">
        <label className="ct-search"><Icon name="search" size={16} /><input className="v4-input" value={q} onChange={e => setQ(e.target.value)} placeholder="Search name, email, reference" aria-label="Search contacts" /></label>
        <button type="button" className={`ct-chip${needsOnly ? ' on' : ''}`} aria-pressed={needsOnly} onClick={() => setNeedsOnly(v => !v)}>Needs action <span>{needing}</span></button>
        {(applications > 0 || appsOnly) && <button type="button" className={`ct-chip${appsOnly ? ' on' : ''}`} aria-pressed={appsOnly} onClick={() => setAppsOnly(v => !v)}>Apprentice applications <span>{applications}</span></button>}
        <Link className={`ct-chip${everyone ? ' on' : ''}`} href={query({ everyone: !everyone, tests: showTests })} aria-pressed={everyone}>Include people with no stay</Link>
        {(tests > 0 || showTests) && <Link className={`ct-chip${showTests ? ' on' : ''}`} href={query({ everyone, tests: !showTests })} aria-pressed={showTests} title="Test accounts are left out of every list and count unless shown here">Test accounts <span>{tests}</span></Link>}
        <span className="ct-seg" role="group" aria-label="Show as">
          <button type="button" className={`ct-chip${sheet ? ' on' : ''}`} aria-pressed={sheet} onClick={() => setSheet(true)}><Icon name="list" size={14} />Grid</button>
          <button type="button" className={`ct-chip${!sheet ? ' on' : ''}`} aria-pressed={!sheet} onClick={() => setSheet(false)}><Icon name="board" size={14} />Cards</button>
        </span>
      </div>

      {/* The status chips are the legend: one colour per status, grouped by phase */}
      <div className="phs" role="group" aria-label="Status">
        <button type="button" className={`ct-chip${!stage && !needsOnly ? ' on' : ''}`} aria-pressed={!stage && !needsOnly} onClick={() => { setStage(''); setNeedsOnly(false) }}>All <span>{rows.length}</span></button>
        {PHASES.map(ph => {
          const here = ph.statuses.filter(st => counts.get(st))
          if (!here.length) return null
          return (
            <span key={ph.key} className="phs-group"><b>{ph.label}</b>
              {here.map(st => (
                <button key={st} type="button" className={`ct-chip ${stc(st)}${stage === st ? ' on' : ''}`} aria-pressed={stage === st} onClick={() => setStage(stage === st ? '' : st)}>
                  <i className="stc-dot" aria-hidden="true" />{STATUS_LABEL[st]} <span>{counts.get(st)}</span>
                </button>
              ))}
            </span>
          )
        })}
        {counts.get('none') ? <button type="button" className={`ct-chip${stage === 'none' ? ' on' : ''}`} onClick={() => setStage(stage === 'none' ? '' : 'none')}>No stay <span>{counts.get('none')}</span></button> : null}
      </div>

      {/* The dashboard's On site now counts by dates; say who makes the difference (and why) when it isn't this chip's number */}
      {(byDates.extra.length > 0 || byDates.missing.length > 0) && (
        <p className="ct-onsite">
          <Icon name="info" size={14} />
          <span>
            Counting by dates, as the dashboard does: <b>{byDates.total} on site now</b>.
            {byDates.extra.length > 0 && <> Also counted there: {byDates.extra.map((x, i) => <span key={x.row.key}>{i ? ', ' : ''}<button type="button" className="ct-onsite__who no-min-height" onClick={() => setOpenKey(x.row.key)}>{x.row.name}</button> ({x.why})</span>)}.</>}
            {byDates.missing.length > 0 && <> Not counted there: {byDates.missing.map((x, i) => <span key={x.row.key}>{i ? ', ' : ''}<button type="button" className="ct-onsite__who no-min-height" onClick={() => setOpenKey(x.row.key)}>{x.row.name}</button> ({x.why})</span>)}.</>}
          </span>
        </p>
      )}

      {/* A filter bar, read as a sentence: Type is … · Arrival in … · Group by … · Sort */}
      <div className="ct-fbar">
        <label>Type is <select className="v4-select" value={type} onChange={e => setType(e.target.value as GuestType | '')}>
          <option value="">any</option>{GUEST_TYPES.map(t => <option key={t} value={t}>{GUEST_TYPE_LABEL[t]}</option>)}
        </select></label>
        <label>Arrival in <select className="v4-select" value={month} onChange={e => setMonth(e.target.value)}>
          <option value="">any month</option>{months.map(m => <option key={m} value={m}>{fmtDate(`${m}-01T12:00:00Z`, 'monthLongYear', { timeZone: 'UTC' })}</option>)}
        </select></label>
        {sheet && <label>Group by <select className="v4-select" value={groupBy} onChange={e => storeGroup(e.target.value)}>
          <option value="">nothing</option><option value="status">status</option><option value="type">type</option><option value="month">arrival month</option>
        </select></label>}
        <label>Sort by <select className="v4-select" value={sort} onChange={e => setSort(e.target.value as Sort)}>
          <option value="action">what needs action</option><option value="next">next step date</option><option value="touch">last touch</option><option value="name">name</option>
        </select></label>
        {filtered && <button type="button" className="ct-clear" onClick={() => { setQ(''); setStage(''); setType(''); setMonth(''); setAppsOnly(false) }}>Clear</button>}
      </div>

      {!hydrated ? <div className="ct-wait" aria-hidden="true" /> : shown.length === 0 ? (
        needsOnly ? <EmptyState icon="check" title="Nothing needs action" text="New requests, payments to check, arrivals to confirm, dates to answer, late next steps, missing items and unopened links show here." />
          : <p className="ct-empty">Nobody matches. <button type="button" onClick={() => { setQ(''); setStage(''); setType(''); setMonth(''); setAppsOnly(false) }}>Clear the filters</button></p>
      ) : sheet ? <SheetTable rows={shown} canSet={access.admin || access.host} access={access} today={today} onOpen={r => setOpenKey(r.key)} groupBy={groupBy} /> : (
        <div className="ct-table" role="table" aria-label="Contacts">
          <div className="ct-head" role="row">
            {['Name', 'Status', 'Stay', 'Next step', 'Money', 'Came from', 'Account', 'Last touch'].map((h, i) => <span key={i} role="columnheader">{h}</span>)}
          </div>
          {shown.map(r => <Row key={r.key} r={r} ctx={ctx} onOpen={() => setOpenKey(r.key)} />)}
        </div>
      )}
      {needsOnly && shown.length > 0 && <p className="ct-empty"><button type="button" onClick={() => setNeedsOnly(false)}>Show all contacts</button></p>}
      {open && <PersonPanel r={open} ctx={ctx} decide={decideOpen} onClose={() => { setOpenKey(''); setDecideOpen(false) }} />}
    </div>
  )
}

/**
 * Applications to review (Sonia, 28 Nov: "the 'to review' should be horizontal slice"): one compact card per
 * application, side by side, scrolling sideways when there are more; a short list on a phone. The card opens the
 * person; its button is their one next action.
 */
function ReviewStrip({ review, joins, ctx, onOpen }: { review: ContactRow[]; joins: JoinApp[]; ctx: Ctx; onOpen: (r: ContactRow, decide?: boolean) => void }) {
  return (
    <section className="rv" aria-labelledby="rv-h">
      {/* The number is the menu's People number: requests nobody has answered yet (lib/review-count.ts); join
          applications have their own menu item, so they're said apart (the review of 9 Dec) */}
      <h2 id="rv-h" className="sty-h2">New requests to answer <span className="sty-n">{review.length}</span>{joins.length > 0 && <small className="sty-quiet"> · {joins.length} {joins.length === 1 ? 'join application' : 'join applications'}</small>}</h2>
      <div className="rv-strip">
        {joins.map(a => (
          <article key={a.id} className="rv-card">
            <span className="rv-who"><i aria-hidden="true">{a.name.slice(0, 1).toUpperCase()}</i><b>{a.name}</b></span>
            <span className={`ct-st ${stc(a.status === 'reviewing' ? 'talking' : 'new')}`}>{a.status === 'reviewing' ? 'In review' : 'Applied'}</span>
            <small>Wants to join · {day(a.at)}</small>
            <Link className="rv-go" href="/admin/applications">Review the application</Link>
          </article>
        ))}
        {review.map(r => {
          const a = nextAction(r, ctx)
          const s = r.stay!
          const wa = a.key === 'wa' ? whatsappLink(r.phone, rowHello(r, ctx)) : a.key === 'call' ? telLink(r.phone) : null
          return (
            <article key={r.key} className="rv-card" onClick={e => { if (!(e.target as HTMLElement).closest('a, button')) onOpen(r) }}>
              <span className="rv-who">{r.avatar ? <img src={r.avatar} alt="" /> : <i aria-hidden="true">{(r.name[0] ?? '?').toUpperCase()}</i>}<b>{r.name}</b></span>
              <StatusPill status={s.status} />
              <small>{s.checkIn ? dates(s.checkIn, s.checkOut) : 'No dates yet'}{s.room ? ` · ${s.room}` : s.application ? ' · Apprentice application' : ''}</small>
              {!!s.clash?.length && <ClashLine clash={s.clash} />}
              {s.short && <MinStayNote />}
              {wa ? <a className="rv-go" href={wa} target="_blank" rel="noopener">{a.label}</a>
                : a.key === 'email' && r.email ? <a className="rv-go" href={`mailto:${r.email}`}>{a.label}</a>
                : <button type="button" className="rv-go" onClick={() => onOpen(r, a.key === 'confirm')}>{a.label}</button>}
              {/* Decide from here: opens the side panel with Approve and Decline on top */}
              {ctx.access.admin && a.key !== 'confirm' && <button type="button" className="rv-decide" onClick={() => onOpen(r, true)}>Approve or decline</button>}
            </article>
          )
        })}
      </div>
    </section>
  )
}

/** The same rows as a short list of cards, most urgent first (Today, Payments) */
export function ActionList({ rows, access, today, meetLink, holdDays, title, empty, sortByUrgency = true }: {
  rows: ContactRow[]; access: StayAccess; today: string; meetLink: string; holdDays: number
  title?: string; empty?: { title: string; text: string }; sortByUrgency?: boolean
}) {
  const ctx: Ctx = { access, today, meetLink, holdDays }
  const list = sortByUrgency ? [...rows].sort((a, b) => URGENCY[nextAction(a, ctx).key] - URGENCY[nextAction(b, ctx).key] || (a.nextStepOn ?? '9999').localeCompare(b.nextStepOn ?? '9999')) : rows
  if (!list.length) return empty ? <section className="ct-sec">{title && <h2 className="sty-h2">{title}</h2>}<EmptyState icon="check" title={empty.title} text={empty.text} /></section> : null
  return (
    <section className="ct-sec">
      {title && <h2 className="sty-h2">{title} <span className="sty-n">{list.length}</span></h2>}
      <div className="ct-table ct-table--list">{list.map(r => <Row key={r.key} r={r} ctx={ctx} />)}</div>
    </section>
  )
}

/** One person's row (Cards) and, with `actionsOnly`, just their actions and panels (the side panel) */
/** A row's WhatsApp opens with "Hey Ana, Alban from Protopia here. Just saw your application" (lib/show.ts waHello) */
export const rowHello = (r: ContactRow, ctx: Ctx) => waHello({ guest: r.name.split(' ')[0], me: ctx.access.me, stage: r.stay?.stage })

export function Row({ r, ctx, actionsOnly = false, onOpen, onDone }: { r: ContactRow; ctx: Ctx; actionsOnly?: boolean; onOpen?: () => void; onDone?: () => void }) {
  const router = useRouter()
  const supabase = createClient()
  const { access, today, meetLink, holdDays } = ctx
  const [panel, setPanel] = useState<Panel>('')
  const [more, setMore] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [done, setDone] = useState('')
  const s = r.stay
  const late = !!r.nextStepOn && r.nextStepOn < today
  const primary = nextAction(r, ctx)

  async function go(label: string, fn: () => Promise<{ error: { message: string } | null } | Response>) {
    setBusy(true); setError('')
    try {
      const res = await fn()
      if (res instanceof Response) { if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error ?? `Failed (${res.status})`) }
      else if (res.error) throw new Error(res.error.message)
      setPanel(''); setMore(false); setDone(label); router.refresh(); onDone?.()
      setTimeout(() => setDone(''), 3000)
    } catch (e) { setError(e instanceof Error ? e.message : String(e)) } finally { setBusy(false) }
  }
  const log = (kind: 'whatsapp' | 'call' | 'note', body: string) => s ? void supabase.from('stay_events').insert({ stay_id: s.id, kind, body }) : undefined
  const toggle = (p: Panel) => { setError(''); setPanel(panel === p ? '' : p) }
  // No WhatsApp on their stay: Call and Text instead, never wa.me
  const wa = r.noWhatsapp ? null : whatsappLink(r.phone, rowHello(r, ctx))
  const stages = s ? STAGES.filter(x => x !== s.stage && canMoveStage(s.stage, x, access)) : []

  // The side panel: Approve and Decline in plain sight for an application (on a phone they were two screens down the
  // stay page, or under More), so they aren't repeated among the other actions
  const decide = actionsOnly && !!s && access.admin && ['lead', 'new', 'talking', 'call_booked', 'waiting_list'].includes(s.stage)
  // Every action this row offers; the next one is drawn as the main button, the others sit under More
  const actions: { key: ActionKey; label: string; icon: IconName; href?: string; external?: boolean; onClick?: () => void }[] = []
  if (wa) actions.push({ key: 'wa', label: 'WhatsApp', icon: 'chat', href: wa, external: true, onClick: () => log('whatsapp', 'Opened WhatsApp') })
  if (r.noWhatsapp && r.phone) {
    actions.push({ key: 'call', label: 'Call (no WhatsApp)', icon: 'phone', href: telLink(r.phone)!, onClick: () => log('call', 'Called') })
    actions.push({ key: 'sms', label: 'Text message', icon: 'chat', href: smsLink(r.phone)!, onClick: () => log('note', 'Sent a text message') })
  }
  if (r.email) actions.push({ key: 'email', label: 'Email', icon: 'mail', href: `mailto:${r.email}` })
  if (s && meetLink && (wa || r.email || (r.noWhatsapp && r.phone))) actions.push({ key: 'meet', label: 'Send the Meet link', icon: 'calendar', onClick: () => toggle('meet') })
  const emailLink = linkEmail(r)
  if (s && emailLink) actions.push({ key: 'link', label: emailLink, icon: 'link', onClick: () => toggle('link') })
  if (s) actions.push({ key: 'note', label: 'Add a note', icon: 'pencil', onClick: () => toggle('note') })
  if (s) actions.push({ key: 'next', label: 'Set the next step', icon: 'clock', onClick: () => toggle('next') })
  if (s && stages.length) actions.push({ key: 'stage', label: 'Change the status', icon: 'board', onClick: () => toggle('stage') })
  if (s && access.admin && s.canConfirm && !decide) actions.push({ key: 'confirm', label: 'Approve', icon: 'check', onClick: () => toggle('confirm') })
  if (s && access.admin && !decide && ['lead', 'new', 'talking', 'call_booked', 'waiting_list'].includes(s.stage)) actions.push({ key: 'decline', label: 'Decline', icon: 'x', onClick: () => toggle('decline') })
  if (s && access.admin && r.toCheck) actions.push({ key: 'check', label: 'Check payment', icon: 'check-circle', onClick: () => toggle('check') })
  // Arrived?: one tap, the database checks and logs it (public.stay_arrived)
  if (s && access.admin && (s.status === 'arrived_unconfirmed' || (s.stage === 'confirmed' && !!s.checkIn && s.checkIn <= ctx.today && r.presence?.kind !== 'on_site'))) actions.push({ key: 'arrived', label: 'Confirm arrival', icon: 'check', onClick: () => void go('Arrival confirmed', async () => await supabase.rpc('stay_arrived', { p_stay: s.id })) })
  // Other dates they asked for: answered on the stay page, where the price and the bed are
  if (s && access.admin && s.askedDates) actions.push({ key: 'dates', label: 'Answer their dates', icon: 'calendar', href: `/admin/stays/${s.id}#sty-asked` })
  if (s) actions.push({ key: 'open', label: 'Open the stay', icon: 'right', href: `/admin/stays/${s.id}` })
  const main = actions.find(a => a.key === primary.key) ?? actions.find(a => a.key === 'open')
  const rest = actions.filter(a => a !== main)

  const btn = (a: (typeof actions)[number], cls: string, label = a.label) => a.href
    ? (a.external
      ? <a key={a.key} className={cls} href={a.href} target="_blank" rel="noopener" onClick={a.onClick}><Icon name={a.icon} size={15} /><em>{label}</em></a>
      : <Link key={a.key} className={cls} href={a.href} onClick={a.onClick}><Icon name={a.icon} size={15} /><em>{label}</em></Link>)
    : <button key={a.key} type="button" className={cls} onClick={a.onClick}><Icon name={a.icon} size={15} /><em>{label}</em></button>

  const actionsCell = (
      <span role="cell" className="ct-act">
        {main && btn(main, `ct-main${main.key === 'open' && !primary.now ? ' ct-main--quiet' : ''}`, main.key === primary.key ? primary.label : main.label)}
        {rest.length > 0 && <button type="button" className="ct-more" aria-expanded={more} onClick={() => setMore(v => !v)}>More <Icon name="down" size={14} /></button>}
        {done && <small className="ct-done" role="status"><Icon name="check" size={14} /> {done}</small>}
        {more && <span className="ct-btns">{rest.map(a => btn(a, 'ct-btn'))}</span>}
      </span>
  )
  if (actionsOnly) return (
    <div className="ct-row ct-row--actions">
      {decide && s && (
        <span className="ct-decide" role="group" aria-label="Approve or decline">
          {s.canConfirm
            ? <button type="button" className={`ct-chip ct-chip--go${panel === 'confirm' ? ' on' : ''}`} aria-expanded={panel === 'confirm'} onClick={() => toggle('confirm')}><Icon name="check" size={14} />Approve</button>
            : <span className="sty-quiet">Pick a room and dates on the stay page to approve</span>}
          <button type="button" className={`ct-chip${panel === 'decline' ? ' on' : ''}`} aria-expanded={panel === 'decline'} onClick={() => toggle('decline')}><Icon name="x" size={14} />Decline</button>
        </span>
      )}
      {actionsCell}{panel && s && panelBox()}
    </div>
  )
  return (
    // Tapping the card (not a button, link or form) opens the person in the side panel, like a grid row or a strip card
    <div className={`ct-row${needsAction(r, ctx) ? ' ct-row--needs' : ''}${onOpen ? ' ct-row--open' : ''}`} role="row"
      onClick={e => { if (onOpen && !(e.target as HTMLElement).closest('a, button, input, select, textarea, label, .ct-panel')) onOpen() }}>
      <span className="ct-name" role="cell">
        {r.avatar ? <img src={r.avatar} alt="" /> : <i aria-hidden="true">{(r.name[0] ?? '?').toUpperCase()}</i>}
        <span><b>{r.name}</b>
          {r.email || r.phone ? <>{r.email && <small className="ct-mail">{r.email}</small>}{r.phone && <small>{showPhone(r.phone)}</small>}</> : <small>No contact details</small>}
          {r.needs.length > 0 && <small className="ct-needs">{r.needs.map(n => NEEDS[n]).join(' · ')}</small>}
        </span>
      </span>
      <span role="cell" className="ct-c ct-stage" data-label="Status">
        <StatusPill status={s?.status ?? null} missing={s?.missing} />{r.stays > 1 && <small>{r.stays} stays</small>}
      </span>
      <span role="cell" className="ct-c" data-label="Stay">{s ? <>{dates(s.checkIn, s.checkOut)}<small>{s.room ?? (s.application ? 'Apprentice application' : s.nothingFree ? 'Nothing available' : 'No room yet')}{s.people > 1 ? ` · ${s.people} people` : ''}{s.stage === 'confirmed' && s.holdUntil ? ` · held until ${day(s.holdUntil)}` : ''}</small><small className="ct-ref">{s.ref}</small></> : ''}</span>
      <span role="cell" className="ct-c" data-label="Next step">{r.nextStep ? <>{r.nextStep}{r.nextStepOn && <small className={late ? 'ct-late' : undefined}>{late ? 'Late · ' : ''}{day(r.nextStepOn)}</small>}</> : ''}</span>
      <span role="cell" className="ct-c" data-label="Money">{r.money && <Result tone={r.money.tone} icon={r.money.tone === 'neutral' ? null : undefined}>{r.money.label}</Result>}</span>
      <span role="cell" className="ct-c ct-wide-only" data-label="Came from">{r.cameFrom ?? ''}</span>
      <span role="cell" className="ct-c ct-wide-only" data-label="Account">{ACCOUNT[r.account]}</span>
      <span role="cell" className="ct-c" data-label="Last touch">{r.lastTouch ? <>{r.lastTouch.what}<small>{day(r.lastTouch.at.slice(0, 10))}</small></> : ''}</span>

      {actionsCell}
      {panel && s && panelBox()}
    </div>
  )

  function panelBox() {
    if (!s) return null
    return (
        <div className="ct-panel">
          {panel === 'meet' && <MeetPanel r={r} me={access.me} meetLink={meetLink} onSent={how => { log('call', `Sent the Meet booking link by ${how}`); setPanel(''); setMore(false); setDone('Meet link sent') }} />}
          {panel === 'link' && emailLink && (
            <div className="ct-form">
              <span>{emailLink}{s.stage === 'confirmed' && !r.toCheck && s.holdUntil ? ` (held until ${day(s.holdUntil)})` : ''}{emailLink === 'Email what’s still to pay' ? <>: <b>{money(s.due, s.currency)}</b></> : ''}? It carries a fresh private link.</span>
              <div className="ct-choices">
                <button type="button" className="ct-chip ct-chip--go" disabled={busy} onClick={() => go('Email sent', () => fetch(`/api/stays/admin/${s.id}/send-link`, { method: 'POST' }))}>Send the email</button>
                <button type="button" className="ct-chip" onClick={() => setPanel('')}>Not now</button>
              </div>
            </div>
          )}
          {panel === 'note' && <NotePanel busy={busy} onSave={(kind, body) => go('Note added', async () => await supabase.from('stay_events').insert({ stay_id: s.id, kind, body }))} />}
          {panel === 'next' && <NextPanel r={r} busy={busy} onSave={(text, on) => go(text ? 'Next step set' : 'Next step done', async () => {
            const res = await supabase.from('stay_staff').upsert({ stay_id: s.id, next_step: text || null, next_step_on: on || null })
            if (!res.error) await supabase.from('stay_events').insert({ stay_id: s.id, kind: 'next_step', body: text ? `${text}${on ? ` · by ${day(on)}` : ''}` : `Done: ${r.nextStep ?? ''}` })
            return res
          })} />}
          {panel === 'stage' && (
            <div className="ct-form">
              <span>Change from <b>{STATUS_LABEL[s.status]}</b> to</span>
              <div className="ct-choices">{stages.map(x => <button key={x} type="button" className="ct-chip" disabled={busy} onClick={() => go(`Moved to ${STAGE_LABEL[x]}`, async () => await supabase.from('stays').update({ stage: x }).eq('id', s.id))}>{STAGE_LABEL[x]}</button>)}</div>
              {stages.some(x => ['not_coming', 'left'].includes(x)) && <small>Moving to Cancelled or Departed sends no email: tell them yourself.</small>}
            </div>
          )}
          {panel === 'confirm' && <ConfirmPanel r={r} busy={busy} holdDays={holdDays} onConfirm={body => go('Approved: Finish booking link sent', () => fetch(`/api/stays/admin/${s.id}/confirm`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }))} />}
          {panel === 'decline' && <DeclinePanel busy={busy} onDecline={reason => go('Declined', () => fetch(`/api/stays/admin/${s.id}/decline`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ reason }) }))} />}
          {panel === 'check' && r.toCheck && (
            <div className="ct-form">
              <span>Mark <b>{money(r.toCheck.amount, r.toCheck.currency)}</b> as checked? Only once you&apos;ve seen it in Wise.{s.stage === 'confirmed' ? <> {r.name.split(' ')[0]} gets &ldquo;You&apos;re coming!&rdquo;.</> : ''}</span>
              <div className="ct-choices">
                <button type="button" className="ct-chip ct-chip--go" disabled={busy} onClick={() => go('Payment checked', () => fetch(`/api/stays/admin/${s.id}/check`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ payment: r.toCheck!.id }) }))}>Yes, it&apos;s in</button>
                <button type="button" className="ct-chip" onClick={() => setPanel('')}>Not yet</button>
              </div>
            </div>
          )}
          {error && <p className="ct-error" role="alert">{error}</p>}
        </div>
    )
  }
}

function MeetPanel({ r, me, meetLink, onSent }: { r: ContactRow; me?: string | null; meetLink: string; onSent: (how: string) => void }) {
  const text = `${waHello({ guest: r.name.split(' ')[0], me })}Here's a link to book a call with us: ${meetLink}`
  const wa = r.noWhatsapp ? null : whatsappLink(r.phone, text)
  return (
    <div className="ct-form">
      <span>Send the link to book a call</span>
      <div className="ct-choices">
        {wa && <a className="ct-chip ct-chip--go" href={wa} target="_blank" rel="noopener" onClick={() => onSent('WhatsApp')}>On WhatsApp</a>}
        {r.noWhatsapp && r.phone && <a className="ct-chip ct-chip--go" href={`${smsLink(r.phone)}?body=${encodeURIComponent(text)}`} onClick={() => onSent('a text message')}>By text message</a>}
        {r.email && <a className="ct-chip" href={`mailto:${r.email}?subject=${encodeURIComponent('A call about your stay')}&body=${encodeURIComponent(text)}`} onClick={() => onSent('email')}>By email</a>}
        <button type="button" className="ct-chip" onClick={() => { void navigator.clipboard?.writeText(meetLink); onSent('copying it') }}>Copy the link</button>
      </div>
    </div>
  )
}

function NotePanel({ busy, onSave }: { busy: boolean; onSave: (kind: 'note' | 'whatsapp' | 'call', body: string) => void }) {
  const [kind, setKind] = useState<'note' | 'whatsapp' | 'call'>('note')
  const [body, setBody] = useState('')
  return (
    <div className="ct-form">
      <div className="ct-line">
        <select className="v4-select" value={kind} onChange={e => setKind(e.target.value as typeof kind)} aria-label="Kind"><option value="note">Note</option><option value="whatsapp">WhatsApp</option><option value="call">Call</option></select>
        <input className="v4-input" value={body} onChange={e => setBody(e.target.value)} placeholder="What happened (the team only)" aria-label="Note" autoFocus />
        <button type="button" className="ct-chip ct-chip--go" disabled={busy || !body.trim()} onClick={() => onSave(kind, body.trim())}>Add</button>
      </div>
    </div>
  )
}

function NextPanel({ r, busy, onSave }: { r: ContactRow; busy: boolean; onSave: (text: string, on: string) => void }) {
  const [text, setText] = useState(r.nextStep ?? '')
  const [on, setOn] = useState(r.nextStepOn ?? '')
  return (
    <div className="ct-form">
      <div className="ct-line">
        <input className="v4-input" value={text} onChange={e => setText(e.target.value)} placeholder="e.g. Send the Meet link" aria-label="Next step" autoFocus />
        <input className="v4-input ct-date" type="date" value={on} onChange={e => setOn(e.target.value)} aria-label="By" />
        <button type="button" className="ct-chip ct-chip--go" disabled={busy} onClick={() => onSave(text.trim(), on)}>Save</button>
        {r.nextStep && <button type="button" className="ct-chip" disabled={busy} onClick={() => onSave('', '')}>Done</button>}
      </div>
    </div>
  )
}

function ConfirmPanel({ r, busy, holdDays, onConfirm }: { r: ContactRow; busy: boolean; holdDays: number; onConfirm: (body: Record<string, unknown>) => void }) {
  const s = r.stay!
  // No total yet: start from the price list's estimate (whole dollars), as the stay page's Approve does
  const [total, setTotal] = useState(s.total?.toString() ?? (r.sheet?.estimate && r.sheet.toBePaid ? String(r.sheet.toBePaid) : ''))
  const [deposit, setDeposit] = useState(s.deposit?.toString() ?? '')
  const [link, setLink] = useState('')
  const payMe = wisePayMe()
  const t = Number(total)
  return (
    <div className="ct-form">
      <span>Approve {s.ref}: {s.room}, {dates(s.checkIn, s.checkOut)}. The room is held {holdDays} days and {r.name.split(' ')[0]} is emailed to finish booking.</span>
      {s.closedOn && <ClosedNote on={s.closedOn} />}
      {s.short && <MinStayNote />}
      <div className="ct-line ct-line--fields">
        {/* Labels you can see (re-test 29 Nov: Total was a placeholder only, gone once a number was in) */}
        <label className="ct-field"><small>Total{r.sheet?.estimate && s.total === null ? ' · the estimate' : ''}</small>
          <input className="v4-input" inputMode="decimal" value={total} onChange={e => { setTotal(e.target.value); setDeposit('') }} placeholder="Total" /></label>
        <label className="ct-field"><small>Deposit</small>
          <input className="v4-input" inputMode="decimal" value={deposit} onChange={e => setDeposit(e.target.value)} placeholder={t > 0 ? `${defaultDeposit(t)}` : 'Deposit'} /></label>
        {/* With the community's Wise link set, each payment's link is made with its amount (lib/wise-link.ts, Sonia 1 Dec) */}
        <label className="ct-field"><small>{payMe ? 'Wise link (optional)' : 'Wise payment link'}</small>
          <input className="v4-input" type="url" value={link} onChange={e => setLink(e.target.value)} placeholder={payMe ? 'Made for you: leave empty' : `Name it ${s.ref}`} /></label>
        <button type="button" className="ct-chip ct-chip--go" disabled={busy || total === '' || !(t >= 0)}
          onClick={() => onConfirm({ total: t, deposit: deposit === '' ? defaultDeposit(t) : Number(deposit), holdDays, note: null, payLink: link })}>Approve the stay</button>
      </div>
    </div>
  )
}

function DeclinePanel({ busy, onDecline }: { busy: boolean; onDecline: (reason: string) => void }) {
  const [reason, setReason] = useState('')
  return (
    <div className="ct-form">
      <span>Decline this stay? They get an email saying we can&apos;t host it; the reason stays with the team. This can&apos;t be undone here.</span>
      <div className="ct-line">
        <input className="v4-input" value={reason} onChange={e => setReason(e.target.value)} placeholder="Why (the team only)" aria-label="Why" />
        <button type="button" className="ct-chip ct-chip--bad" disabled={busy} onClick={() => onDecline(reason)}>Decline and email them</button>
      </div>
    </div>
  )
}
