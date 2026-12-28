'use client'

/**
 * The side panel's sections once the stay has loaded, with the stay page's names (Status and Accommodation first: what the calendar is about), and every field an admin may
 * change is changed where it stands (Inline.tsx; Roux, 21 Dec 2026). Each save goes the same way as the stay page's own
 * editors (the same routes and database functions, so the same checks) and leaves a line in the stay's log. Nothing
 * here emails the guest, except Cancelled when you say yes to it. What the portal works out or the guest did themselves
 * (account, private link, agreements, what's paid) is only read.
 */
import { CAMP_SPOTS } from '../lib/camping'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useEffect, useMemo, useState } from 'react'
import { Icon, Result } from '@/core/components/v4'
import { useCircles } from '@/core/components/CirclesProvider'
import { createClient } from '@/core/lib/supabase/client'
import type { TablesUpdate } from '@/core/types/database'
import { showPhone } from '../book/PhoneField'
import { nights } from '../lib/deal'
import { STAY_SETTINGS } from '../lib/config'
import { GUEST_TYPES, GUEST_TYPE_LABEL, guestTypeOf, type GuestType } from '../lib/guest-type'
import { moneyElsewhere, stayMoney } from '../lib/money'
import { ROOM_GROUPS, roomGroup } from '../lib/room-group'
import { COMMUNITY_TZ, dates, day, dayAt, dayY, endOfDay, fullName, money, sourceLabel, telLink, todayKey, waHello, whatsappLink } from '../lib/show'
import { BOOKED, EARLY, STAGE_LABEL, STATUS_LABEL, statusOf, type Stage } from '../lib/stages'
import { apprenticePerMonth, isApprentice, workTradeLength, workTradeOf } from '../lib/work-trade'
import type { StayDetail } from './admin-server'
import type { Ctx } from './ContactsTable'
import { stayEstimate } from './estimate'
import { Inline, type Option } from './Inline'
import { linkStatus } from './link-status'
import { askBeforeMove, stageChoices } from './stage-moves'
import { diff, EMAIL, logChange, PeopleEditor, PHONE, type ActionError, type Run } from './StayEditors'
import { PanelMoney, Sec } from './panel-parts'

const DAILY: Record<string, string> = { no: 'No', part_time: 'Yes, part-time', full_time: 'Yes, full-time' }
/** Where someone can have heard, for the list; the ones the portal sets itself (portal, bookings) stay as they are */
const CHANNELS = ['website', 'instagram', 'facebook', 'whatsapp', 'google', 'newsletter', 'member']
/** Before a yes the room and dates are only wished for; after it they are a bed on the calendar */
const ASKING: Stage[] = [...EARLY, 'waiting_list']

const quiet = (t: string) => <span className="sty-quiet">{t}</span>
type Failed = { message: string; code?: string } | null
/** What went wrong, in words the team can act on */
const words = (e: NonNullable<Failed>) => (e.code === '23P01' ? 'That place is already booked on some of those nights. Pick another, or move the other booking first.' : e.message)

export function StayFields({ d, ctx, actions, reload }: { d: StayDetail; ctx: Ctx; actions: React.ReactNode; reload: () => Promise<void> }) {
  const router = useRouter()
  const db = createClient()
  const { stay } = d
  const admin = ctx.access.admin
  const a = stay.answers ?? {}
  const booker = d.people.find(p => p.is_booker) ?? d.people[0]
  const others = d.people.filter(p => p !== booker)
  const phone = booker ? d.contacts.find(c => c.person_id === booker.id)?.phone ?? null : null
  const noWa = a.no_whatsapp === true
  const prof = booker ? d.profiles.find(x => x.id === booker.profile_id) : undefined
  const room = d.rooms.find(x => x.id === stay.item_id)
  const n = nights(stay.check_in, stay.check_out)
  const booked = BOOKED.includes(stay.stage)
  const asking = ASKING.includes(stay.stage)
  const today = todayKey(COMMUNITY_TZ)

  /** Run one change, then read the stay again, so the field shows what was really saved */
  async function change(fn: () => Promise<Failed | undefined>): Promise<string | null> {
    const e = await fn()
    if (e) return words(e)
    await reload()
    router.refresh()
    return null
  }
  const post = async (path: string, body?: object): Promise<Failed> => {
    const r = await fetch(`/api/stays/admin/${stay.id}/${path}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined })
    return r.ok ? null : { message: (await r.json().catch(() => ({}))).error ?? `Failed (${r.status})` }
  }
  const log = (label: string, from: unknown, to: unknown) => {
    const what = diff([[label, from, to]])
    return what ? logChange(stay.id, what) : undefined
  }
  async function patch(values: TablesUpdate<'stays'>): Promise<Failed> {
    const r = await db.from('stays').update(values).eq('id', stay.id).select('id')
    // The database leaves out a row you may not change without saying so
    return r.error ?? (r.data.length ? null : { message: 'Not saved: only an admin can change this.' })
  }
  const put = (label: string, values: TablesUpdate<'stays'>, from: unknown, to: unknown) => change(async () => {
    const e = await patch(values)
    if (!e) await log(label, from, to)
    return e
  })
  /** One of their answers. Read again first: the others may have changed since the panel opened */
  const answer = (label: string, key: string, value: unknown, from: unknown, to: unknown = value) => change(async () => {
    const now = await db.from('stays').select('answers').eq('id', stay.id).single()
    if (now.error) return now.error
    const answers: Record<string, unknown> = { ...(now.data.answers as Record<string, unknown>) }
    if (value === '' || value === undefined) delete answers[key]
    else answers[key] = value
    const e = await patch({ answers: JSON.parse(JSON.stringify(answers)) })
    if (!e) await log(label, from, to)
    return e
  })
  const person = (label: string, values: TablesUpdate<'stay_people'>, from: unknown, to: unknown) => change(async () => {
    const r = await db.from('stay_people').update(values).eq('id', booker!.id).select('id')
    if (r.error) return r.error
    if (!r.data.length) return { message: 'Not saved: only an admin can change this.' }
    await log(label, from, to)
  })
  const staff = (label: string, values: { guest_type?: string | null; role?: string | null }, from: unknown, to: unknown) => change(async () => {
    const r = await db.from('stay_staff').upsert({ stay_id: stay.id, ...values }, { onConflict: 'stay_id' })
    if (r.error) return r.error
    await log(label, from, to)
  })

  // ── Status ──
  const { stages, backTo } = stageChoices(stay, d.events, ctx.access, today)
  const status = statusOf(stay.stage, stay.closed_as, stay.booked_before, stay.arrived_at)
  const stageOptions: Option[] = stages.map(s => ({ value: s, label: s === stay.stage ? STATUS_LABEL[status] : s === backTo ? `Not arrived yet (back to ${STAGE_LABEL[s]})` : STAGE_LABEL[s] }))
  async function moveTo(to: string) {
    const ok = askBeforeMove(stay, to as Stage, booker, today)
    if (!ok) return ''
    return change(async () => await patch({ stage: to as Stage }) ?? (ok.tell ? await post('tell-cancelled') : null))
  }

  // ── The place: which are taken on these nights, so the list says so before you pick ──
  const [taken, setTaken] = useState<Set<string>>(new Set())
  const placeIds = useMemo(() => d.rooms.map(r => r.id), [d.rooms])
  useEffect(() => {
    if (!admin || !stay.check_in || !stay.check_out || !placeIds.length) return
    let live = true
    void createClient().from('bookings').select('id, item_id').in('item_id', placeIds).in('status', ['pending', 'confirmed'])
      .lt('starts_at', `${stay.check_out}T00:00:00Z`).gt('ends_at', `${stay.check_in}T00:00:00Z`)
      .then(({ data }) => { if (live) setTaken(new Set((data ?? []).filter(b => b.id !== stay.booking_id).map(b => b.item_id))) })
    return () => { live = false }
  }, [admin, placeIds, stay.booking_id, stay.check_in, stay.check_out])
  const placeName = (id: string | null) => { const r = d.rooms.find(x => x.id === id); return r ? `${r.code ? `${r.code} · ` : ''}${r.name}` : null }
  const roomOptions: Option[] = [
    ...(asking || !stay.item_id ? [{ value: '', label: stay.nothing_free ? 'Nothing they wanted was available' : 'No room yet' }] : []),
    ...d.rooms.filter(r => r.is_active !== false || r.id === stay.item_id)
      .sort((x, y) => ROOM_GROUPS.indexOf(roomGroup(x)) - ROOM_GROUPS.indexOf(roomGroup(y)) || x.name.localeCompare(y.name, undefined, { numeric: true }))
      .map(r => ({ value: r.id, group: roomGroup(r), off: booked && taken.has(r.id) && r.id !== stay.item_id, label: `${placeName(r.id)}${taken.has(r.id) && r.id !== stay.item_id ? ' (booked)' : ''}` })),
  ]
  async function moveRoom(to: string) {
    if (!booked) return put('Room', { item_id: to || null, nothing_free: to ? false : stay.nothing_free }, placeName(stay.item_id), placeName(to))
    if (!to) return 'A booked stay needs a place: pick one.'
    const sharing = d.sameRoom.filter(o => o.booking_id && o.booking_id === stay.booking_id)
    if (sharing.length && !window.confirm(`${sharing.map(o => o.ref).join(', ')} ${sharing.length > 1 ? 'share' : 'shares'} this room, on the same booking. Move them all?`)) return ''
    return change(async () => {
      // The bed on the calendar moves, and the stay follows it (private.stays_follow_booking)
      const moved = stay.booking_id
        ? await db.from('bookings').update({ item_id: to }).eq('id', stay.booking_id).in('status', ['pending', 'confirmed']).select('id, status')
        : null
      if (moved?.error) return moved.error
      if (!moved?.data?.length) {
        // No bed held yet (added by hand, or its booking was cancelled): book this one
        const r = await db.rpc('stay_assign_bed', { p_stay: stay.id, p_item: to })
        return r.error
      }
      // The stay only follows a confirmed booking
      if (moved.data[0].status === 'pending') {
        const e = await patch({ item_id: to })
        if (e) return e
      }
      await log('Room', placeName(stay.item_id), placeName(to))
    })
  }

  // ── Work-trade and money ──
  const wt = workTradeOf(stay.hours_per_week, n)
  const m = stayMoney(stay, d.payments, d.charges ?? [], stayEstimate(d), x => money(x, stay.currency))
  const toCheck = d.payments.filter(p => !p.checked_at && (p.claimed_at || p.wise_seen)).length
  const worked = guestTypeOf(n, stay.hours_per_week)
  const setType = d.staff?.guest_type ?? ''
  const typeLabel = (t: string) => GUEST_TYPE_LABEL[t as GuestType] ?? t
  const typeOptions: Option[] = [
    { value: '', label: `${GUEST_TYPE_LABEL[worked.type]} (from nights and hours)` },
    ...[...new Set([...GUEST_TYPES as string[], ...(setType ? [setType] : [])])].map(t => ({ value: t, label: typeLabel(t) })),
  ]
  // Money is set by hand once there's been a yes; before it, Approve sets it
  const canMoney = admin && !asking && stay.stage !== 'not_coming'
  const canSheet = canMoney && stay.stage !== 'confirmed'
  const sheet = STAY_SETTINGS?.sheetName || 'the team’s sheet'
  const cash = (v: number | string | null) => (v === null ? '' : String(Number(v)))
  const setMoney = (values: { total?: number; deposit?: number | null; note?: string }) =>
    change(() => post('money', { total: values.total ?? stay.total_amount, deposit: values.deposit === undefined ? stay.deposit_amount : values.deposit, note: values.note }))
  const amount = (v: string) => { const x = Number(v.replace(/[$,\s]/g, '')); return v.trim() !== '' && x >= 0 ? x : null }

  // ── How they heard ──
  const channel = (stay.source_channel ?? '').toLowerCase()
  const ownChannel = channel === 'portal' || channel === 'bookings'
  const channelOptions: Option[] = [
    ...(!channel ? [{ value: '', label: 'Not known' }] : []),
    ...[...(channel && !CHANNELS.includes(channel) ? [channel] : []), ...CHANNELS].map(c => ({ value: c, label: sourceLabel(c, null, null, a.heard_from) })),
  ]

  // ── The people form (the stay page's): it reports its own errors ──
  const [busy, setBusy] = useState('')
  const [error, setError] = useState<ActionError | null>(null)
  const run: Run = async (label, fn) => {
    setBusy(label); setError(null)
    try {
      const res = await fn()
      if (!(res instanceof Response) && res.error) setError({ at: label, text: res.error.message })
      else { await reload(); router.refresh() }
    } catch (e) {
      setError({ at: label, text: e instanceof Error ? e.message : String(e) })
    } finally { setBusy('') }
  }
  const stayLink = (hash: string, text: string) => <Link href={`/admin/stays/${stay.id}#${hash}`}>{text}</Link>

  return (
    <>
      <Sec icon="board" title="Status">
        <Inline label="Status" kind="select" value={stay.stage} options={stageOptions} can={stages.length > 1} save={moveTo} undo={false} show={STATUS_LABEL[status]} />
        {(stay.booked_before || canSheet) && (
          <Inline label="Money is kept" kind="select" value={stay.booked_before ? 'sheet' : 'portal'} can={canSheet}
            options={[{ value: 'sheet', label: `In ${sheet}` }, { value: 'portal', label: 'In the portal' }]}
            save={v => put('Money is kept', { booked_before: v === 'sheet' }, stay.booked_before ? `in ${sheet}` : 'in the portal', v === 'sheet' ? `in ${sheet}` : 'in the portal')}
            hint={stay.booked_before ? 'Booked before the portal: what they pay is tracked in that sheet, and the portal sends them no payment reminders.' : undefined} />
        )}
      </Sec>

      <Sec icon="bed" title="Accommodation">
        <Inline label="Room" kind="select" value={stay.item_id ?? ''} options={roomOptions} can={admin && (asking || booked)} show={room ? placeName(room.id) : null} save={moveRoom}
          hint={booked && admin ? 'Moves their bed on the calendar. The total stays the same.' : undefined} />
        <dt>Dates</dt><dd><StayDates stay={stay} n={n} can={admin && (asking || booked)} booked={booked} today={today}
          save={(checkIn, checkOut) => (booked ? change(() => post('dates', { checkIn, checkOut })) : put('Dates', { check_in: checkIn, check_out: checkOut }, dates(stay.check_in, stay.check_out), dates(checkIn, checkOut)))} /></dd>
        {stay.hold_until && stay.stage === 'confirmed' && (
          <Inline label="Held until" kind="date" value={todayKey(COMMUNITY_TZ, new Date(stay.hold_until))} show={dayAt(stay.hold_until)} can={admin}
            save={async v => (v ? put('Held until', { hold_until: endOfDay(v).toISOString() }, dayAt(stay.hold_until), day(v)) : 'Pick a day.')} />
        )}
        <Inline label="They'd like" value={stay.wish ?? ''} can={admin} max={500} save={v => put('They’d like', { wish: v || null }, stay.wish, v)} />
        {a.camp_spot && <><dt>Where they&apos;d camp</dt><dd>{CAMP_SPOTS[a.camp_spot]}</dd></>}
        <dt>Who&apos;s coming</dt>
        <dd>{[booker, ...others].filter(Boolean).map(p => `${fullName(p)}${p.is_child ? ` (${p.age})` : ''}`).join(', ')}{admin && <div><PeopleEditor d={d} busy={busy} run={run} error={error} /></div>}</dd>
      </Sec>

      <Sec icon="user" title="About them">
        <Inline label="What they're doing in life" kind="long" value={a.about ?? ''} can={admin} max={1000} save={v => answer('What they do', 'about', v, a.about)} />
        <Inline label="What brings them" kind="long" value={a.what_brings_you ?? ''} can={admin} max={1000} save={v => answer('What brings them', 'what_brings_you', v, a.what_brings_you)} />
        <Inline label="Work exchange before" kind="long" value={a.exchange_experience ?? ''} can={admin} max={1000} save={v => answer('Work exchange before', 'exchange_experience', v, a.exchange_experience)} />
        <Inline label="How they heard" kind="select" value={channel} options={channelOptions} can={admin && !ownChannel} show={sourceLabel(stay.source_channel, stay.source_note, null, a.heard_from)}
          save={v => put('How they heard', { source_channel: v || null }, sourceLabel(stay.source_channel, null, null, a.heard_from), sourceLabel(v, null, null, a.heard_from))} />
        <Inline label="Who told them" value={stay.source_note ?? ''} can={admin} max={200} save={v => put('Who told them', { source_note: v || null }, stay.source_note, v)} />
        {d.otherStays.length > 0 && <><dt>Stayed before</dt><dd>{d.otherStays.map(o => `${dates(o.check_in, o.check_out)} (${STAGE_LABEL[o.stage]})`).join(', ')}</dd></>}
      </Sec>

      <Sec icon="chat" title="Contact">
        {booker && <>
          <Inline label="First name" value={booker.first_name} can={admin} max={80} save={async v => (v ? person('First name', { first_name: v }, booker.first_name, v) : 'They need a first name.')} />
          <Inline label="Last name" value={booker.last_name ?? ''} can={admin} max={80} save={v => person('Last name', { last_name: v || null }, booker.last_name, v)} />
          <Inline label="Email" kind="email" value={booker.email ?? ''} can={admin}
            after={booker.email && <a className="in-go" href={`mailto:${booker.email}`} aria-label={`Email ${booker.first_name}`} title="Write an email"><Icon name="mail" size={15} /></a>}
            save={async v => (v && !EMAIL.test(v) ? 'That email doesn’t look right.' : person('Email', { email: v.toLowerCase() || null }, booker.email, v.toLowerCase()))} />
          <Inline label="Phone" kind="tel" value={phone ?? ''} show={phone ? showPhone(phone) : null} placeholder="+506…" can={admin}
            after={phone && <a className="in-go" href={(noWa ? telLink(phone) : whatsappLink(phone, waHello({ guest: booker.first_name, me: ctx.access.me, stage: stay.stage }))) ?? undefined} target={noWa ? undefined : '_blank'} rel="noopener" aria-label={noWa ? 'Call' : 'WhatsApp'} title={noWa ? 'Call' : 'Open WhatsApp'}><Icon name={noWa ? 'phone' : 'chat'} size={15} /></a>}
            save={async v => {
              const to = v.replace(/[\s()-]/g, '')
              if (to && !PHONE.test(to)) return 'The phone needs its country code, like +506 8888 8888.'
              return change(async () => {
                const r = await db.from('stay_contacts').upsert({ person_id: booker.id, phone: to || null }, { onConflict: 'person_id' })
                if (r.error) return r.error
                await log('Phone', phone, to)
              })
            }} />
          <Inline label="Reach them by" kind="select" value={noWa ? 'call' : 'wa'} options={[{ value: 'wa', label: 'WhatsApp' }, { value: 'call', label: 'Call or text (no WhatsApp)' }]} can={admin}
            save={v => answer('Reach them by', 'no_whatsapp', v === 'call' ? true : undefined, noWa ? 'call or text' : 'WhatsApp', v === 'call' ? 'call or text' : 'WhatsApp')} />
          <dt>Account</dt><dd>{prof ? (prof.account ? 'Has an account' : 'Placeholder profile (no account yet)') : 'No account yet'}</dd>
          <dt>Private link</dt><dd>{linkStatus(booker, d.events)}</dd>
        </>}
      </Sec>

      <Sec icon="handshake" title="Work-trade">
        <Inline label="Type" kind="select" value={setType} options={typeOptions} can={admin} save={v => staff('Type', { guest_type: v || null }, setType ? typeLabel(setType) : null, v ? typeLabel(v) : null)} />
        <Inline label="Hours a week" kind="number" value={stay.hours_per_week ? String(stay.hours_per_week) : ''} placeholder="None" can={admin}
          save={async v => {
            const h = v === '' ? 0 : Number(v)
            if (!Number.isInteger(h) || h < 0 || h > 80) return 'A whole number from 0 to 80.'
            return put('Hours a week', { hours_per_week: h || null }, stay.hours_per_week, h || null)
          }} />
        <Inline label="Role" value={d.staff?.role ?? ''} placeholder="Kitchen, garden…" can={admin} max={200} save={v => staff('Role', { role: v || null }, d.staff?.role, v)} />
        <dt>Would help with</dt><dd><Skills key={stay.skills.join('|')} value={stay.skills} can={admin} save={v => put('Would help with', { skills: v }, stay.skills, v)} /></dd>
        <Inline label="Own job or projects" kind="select" value={String(a.daily_work ?? '')} options={[{ value: '', label: 'Not said' }, ...Object.entries(DAILY).map(([value, label]) => ({ value, label }))]} can={admin}
          save={v => answer('Own job or projects', 'daily_work', v, a.daily_work ? DAILY[a.daily_work] : null, v ? DAILY[v] : null)} />
        {/* The rule in words, as the stay page says it; a deal the team made beats the rule */}
        {!!stay.hours_per_week && <><dt>Bed and food</dt><dd>{m.kind === 'deal' || m.kind === 'note' ? 'As agreed with the team' : m.kind === 'elsewhere' ? m.label
          : isApprentice(d.staff?.guest_type) ? `An apprentice: ${money(apprenticePerMonth(), stay.currency)} a month, food included`
          : wt.covered ? <>Their hours pay for a dorm bed{wt.perDay ? `; food is ${money(wt.perDay, stay.currency)} a day` : ''}{room && !(room.tags ?? []).includes('dorm-bed') ? quiet(' · this place costs the difference') : null}</>
          : `They pay for the place (${wt.fromHours}+ hours a week${workTradeLength()} cover a dorm bed)`}</dd></>}
      </Sec>

      <Sec icon="briefcase" title="Deal and payment">
        {stay.booked_before ? <><dt>Money</dt><dd>{stay.total_amount !== null && <b>{Number(stay.total_amount) ? `Agreed: ${money(Number(stay.total_amount), stay.currency)}` : 'They pay nothing'}</b>} {moneyElsewhere()}{canSheet && <small className="in-note">To set a total here, change “Money is kept” above to “In the portal”.</small>}</dd></>
          : !canMoney ? <PanelMoney m={m} stay={stay} toCheck={toCheck} />
          : <>
            {m.kind === 'estimate' && <><dt>By the price list</dt><dd>About {money(Math.round(m.total), stay.currency)}{m.vat ? quiet(` · ${m.vat}`) : null}</dd></>}
            <Inline label={`Total (${stay.currency})`} kind="number" value={cash(stay.total_amount)} show={stay.total_amount === null ? null : <b>{money(Number(stay.total_amount), stay.currency)}</b>} placeholder="Set the total" can undo={stay.total_amount !== null}
              save={async v => { const x = amount(v); return x === null ? 'Set the total (0 or more).' : setMoney({ total: x }) }} />
            <Inline label="Deposit" kind="number" value={cash(stay.deposit_amount)} show={stay.deposit_amount === null ? null : money(Number(stay.deposit_amount), stay.currency)} placeholder="None" can
              save={async v => {
                if (stay.total_amount === null) return 'Set the total first.'
                const x = amount(v)
                return v !== '' && x === null ? 'An amount, 0 or more.' : setMoney({ deposit: x })
              }} />
            <Inline label="Note on the deal" value={stay.deal_note ?? ''} can max={500} hint="The guest sees this note."
              save={v => (stay.total_amount === null ? put('Note on the deal', { deal_note: v || null }, stay.deal_note, v) : setMoney({ note: v }))} />
            {m.kind !== 'elsewhere' && <>
              <dt>Extras</dt><dd>{m.extras > 0 ? `${money(m.extras, stay.currency)} · ` : ''}{stayLink('sty-deal', m.extras > 0 ? 'Change' : 'Add a charge')}</dd>
              <dt>Paid</dt><dd>{m.paid > 0 ? `${money(m.paid, stay.currency)} · ` : ''}{stayLink('sty-pay', 'Record a payment')}{toCheck > 0 && <> <Result tone="attention">{toCheck} to check</Result></>}</dd>
              {m.kind === 'deal' && <><dt>Still to pay</dt><dd>{m.due > 0 ? <b>{money(m.due, stay.currency)}</b> : <Result tone="good">Paid</Result>}</dd></>}
            </>}
          </>}
        {stay.stage !== 'not_coming' && !stay.booked_before && <><dt>Agreements</dt><dd>{stay.agreed_at ? `Agreed ${dayAt(stay.agreed_at)}` : quiet('Not yet')}</dd></>}
      </Sec>

      <NextStepFields d={d} change={change} actions={actions} />
    </>
  )
}

/** Next step (the whole team may set it), then the actions you can take now */
function NextStepFields({ d, change, actions }: { d: StayDetail; change: (fn: () => Promise<Failed | undefined>) => Promise<string | null>; actions: React.ReactNode }) {
  const text = d.staff?.next_step ?? '', on = d.staff?.next_step_on ?? ''
  const save = (t: string, o: string) => change(async () => {
    const db = createClient()
    const r = await db.from('stay_staff').upsert({ stay_id: d.stay.id, next_step: t || null, next_step_on: o || null }, { onConflict: 'stay_id' })
    if (r.error) return r.error
    await db.from('stay_events').insert({ stay_id: d.stay.id, kind: 'next_step', body: t ? `${t}${o ? ` · by ${day(o)}` : ''}` : `Done: ${text}` })
  })
  return (
    <section className="pp-sec pp-sec--facts">
      <h3><Icon name="clock" size={14} /> Next step</h3>
      <dl className="pp-dl">
        <Inline label="What" value={text} placeholder="Set a next step" can max={300} save={v => save(v, v ? on : '')} />
        {text && <Inline label="By" kind="date" value={on} show={on ? dayY(on) : null} placeholder="Pick a day" can save={v => save(text, v)} />}
      </dl>
      {actions}
    </section>
  )
}

/** Both days together: a booked stay's bed moves with them, and one alone could end before it starts */
function StayDates({ stay, n, can, booked, today, save }: {
  stay: StayDetail['stay']; n: number | null; can: boolean; booked: boolean; today: string; save: (checkIn: string, checkOut: string) => Promise<string | null>
}) {
  const [open, setOpen] = useState(false)
  const [inD, setIn] = useState('')
  const [outD, setOut] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const line = stay.check_in ? `${dates(stay.check_in, stay.check_out)}${n ? ` · ${n} nights` : ''}` : null
  if (!can) return line ?? quiet('No dates yet')
  if (!open) return (
    <button type="button" className={`in-v no-min-height${line ? '' : ' in-v--empty'}`} title="Change: Dates"
      onClick={() => { setIn(stay.check_in ?? ''); setOut(stay.check_out ?? ''); setError(''); setOpen(true) }}>{line ?? 'Add dates'}</button>
  )
  const onSite = stay.stage === 'on_site'
  const after = inD && outD && inD < outD ? nights(inD, outD) : null
  const same = inD === stay.check_in && outD === stay.check_out
  async function go() {
    setBusy(true); setError('')
    const wrong = await save(inD, outD).catch(e => (e instanceof Error ? e.message : String(e)))
    setBusy(false)
    if (wrong !== null) setError(wrong)
    else setOpen(false)
  }
  return (
    <div className="pp-dates" onKeyDown={e => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); setOpen(false) } }}>
      <label>Arrives<input className="v4-input" type="date" autoFocus value={inD} max={onSite ? today : undefined} onChange={e => setIn(e.target.value)} /></label>
      <label>Leaves<input className="v4-input" type="date" value={outD} min={inD || undefined} onChange={e => setOut(e.target.value)} /></label>
      <p className="sty-quiet">{after && n && after !== n ? `${after} nights instead of ${n}. ` : ''}{booked ? 'Their bed moves with the dates; the total stays the same. No email is sent.' : 'No email is sent.'}{onSite && outD && outD < today ? ' They left already: Departed.' : ''}</p>
      {error && <p className="sty-error" role="alert">{error}</p>}
      <span className="pp-dates__row">
        <button type="button" className="v4-btn v4-btn--primary v4-btn--sm" disabled={busy || !inD || !outD || inD >= outD || same} onClick={() => void go()}>{busy ? 'Saving…' : 'Save'}</button>
        <button type="button" className="v4-btn v4-btn--quiet v4-btn--sm" disabled={busy} onClick={() => setOpen(false)}>Cancel</button>
      </span>
    </div>
  )
}

/** What they'd help with: the circles, several at once, so it saves on Done */
function Skills({ value, can, save }: { value: string[]; can: boolean; save: (v: string[]) => Promise<string | null> }) {
  const circles = useCircles()
  const [open, setOpen] = useState(false)
  const [pick, setPick] = useState(value)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const line = value.join(', ')
  if (!can) return line || quiet('Not said')
  if (!open) return <button type="button" className={`in-v no-min-height${line ? '' : ' in-v--empty'}`} title="Change: Would help with" onClick={() => { setPick(value); setError(''); setOpen(true) }}>{line || 'Add'}</button>
  const names = [...new Set([...circles.list.map(c => c.name), ...value])]
  async function done() {
    if ([...pick].sort().join('|') === [...value].sort().join('|')) return setOpen(false)
    setBusy(true); setError('')
    const wrong = await save(pick).catch(e => (e instanceof Error ? e.message : String(e)))
    setBusy(false)
    if (wrong !== null) setError(wrong)
    else setOpen(false)
  }
  return (
    <div onKeyDown={e => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); setOpen(false) } }}>
      <span className="ct-choices">{names.map(x => (
        <button key={x} type="button" className={`ct-chip${pick.includes(x) ? ' on' : ''}`} aria-pressed={pick.includes(x)} disabled={busy} onClick={() => setPick(v => (v.includes(x) ? v.filter(y => y !== x) : [...v, x]))}>{x}</button>
      ))}</span>
      <span className="pp-dates__row in-done">
        <button type="button" className="v4-btn v4-btn--primary v4-btn--sm" disabled={busy} onClick={() => void done()}>{busy ? 'Saving…' : 'Done'}</button>
        <button type="button" className="v4-btn v4-btn--quiet v4-btn--sm" disabled={busy} onClick={() => setOpen(false)}>Cancel</button>
      </span>
      {error && <small className="in-note in-note--bad" role="alert">{error}</small>}
    </div>
  )
}
