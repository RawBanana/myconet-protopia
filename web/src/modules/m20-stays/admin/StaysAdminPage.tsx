import { ActiveInView } from '@/core/components/v4/ActiveInView'
import Link from 'next/link'
import { Button, EmptyState, Icon, PageHeader } from '@/core/components/v4'
import { BOOKED, FOLDED, PIPELINE, STAGE_LABEL, OPEN } from '../lib/stages'
import { addDays, dates, day, partyName, todayKey } from '../lib/show'
import type { StayPersonRow, StayRow } from '../lib/types'
import { loadFood, loadStays, requireStaysTeam, type StaysData } from './admin-server'
import { testProfiles, testStayIds } from '../lib/test-accounts'
import { PipelineBoard, type PipelineCard } from './PipelineBoard'
import { UnmatchedMoney } from './UnmatchedMoney'
import { ActionList, ContactsTable } from './ContactsTable'
import { loadContacts } from './contacts-server'
import { needsAction, todayRows } from './next-action'
import { STAY_SETTINGS } from '../lib/config'
import { requestClashes } from '../lib/overlaps'
import { StaysLocked } from './StaysLocked'
import { renderCamping } from './camping-server'
import { loadMatching } from '../lib/match-server'
import { loadRetreats } from '../lib/closed-days-server'
import { RoomMatching } from './RoomMatching'
import type { SupabaseClient } from '@supabase/supabase-js'
import { PeopleTabs } from '@/modules/people/PeopleTabs'
import { renderBookings } from '@/modules/m15-bookings/BookingsPage'
import { MonthGrid, MonthsTable, monthKey, type LooseBooking } from './SheetViews'
import { LogList, type LogRow } from './LogList'
import { WorkTrade, type WorkTradeRow, type WorkTradeCandidate } from './WorkTrade'
import { ComingGoing, comingGoingCount, dayRows, loadDayContacts } from './ComingGoing'
import { loadTestProfiles, withoutTests } from './test-accounts'
import { GUEST_TYPE_LABEL, guestTypeOf, nightsBetween } from '../lib/guest-type'
import '../stays-admin.css'
import type { Db } from '@/core/types/database'

export type PeopleView = 'contacts' | 'pipeline' | 'payments' | 'log' | 'months' | 'roles'
export type BookingsView = 'calendar' | 'arrivals' | 'work-trade' | 'rooms' | 'camping' | 'tools'
/**
 * Admin is People and Bookings (Sonia, 28 Nov: "a people list with contacts as a regular CRM, and bookings with a
 * calendar as we have now - that matches the team's split"): People is the team's CRM sheet, Bookings its Availability
 * and Occupancy sheet.
 */
const PEOPLE_TABS: { key: PeopleView; label: string; href: string }[] = [
  { key: 'contacts', label: 'Contacts', href: '/admin/people' }, { key: 'pipeline', label: 'Pipeline', href: '/admin/people?view=pipeline' },
  { key: 'payments', label: 'Payments', href: '/admin/people?view=payments' }, { key: 'log', label: 'Log', href: '/admin/people?view=log' },
  { key: 'months', label: 'Months', href: '/admin/people?view=months' },
]
/** Bookings' daily views (decision #116): the Calendar is the page; Rooms and Tools & spaces are setup, behind Manage places */
const BOOKINGS_TABS: { key: BookingsView; label: string; href: string }[] = [
  { key: 'calendar', label: 'Calendar', href: '/admin/bookings' },
  // Both lists, so not "Arrivals"; the address stays ?view=arrivals (decision #125)
  { key: 'arrivals', label: 'Arriving & leaving', href: '/admin/bookings?view=arrivals' },
  // The hours a guest gives: work-trade, not Contributions (LEXICON; ?view=contributions still opens it)
  { key: 'work-trade', label: 'Work-trade', href: '/admin/bookings?view=work-trade' },
]
const MANAGE_TABS: { key: BookingsView; label: string; href: string }[] = [
  { key: 'rooms', label: 'Rooms', href: '/admin/bookings/rooms' }, { key: 'camping', label: 'Camping', href: '/admin/bookings/camping' }, { key: 'tools', label: 'Tools & spaces', href: '/admin/bookings/tools' },
]
export const PEOPLE_VIEWS = PEOPLE_TABS.map(t => t.key)
export const BOOKINGS_VIEWS = [...BOOKINGS_TABS, ...MANAGE_TABS].map(t => t.key)

function Tabs<K extends string>({ tabs, on, counts = {} }: { tabs: { key: K; label: string; href: string }[]; on: K; counts?: Partial<Record<K, number>> }) {
  return (
    <nav className="v4-seg v4-seg--links sty-views" aria-label="Views">
      {tabs.map(t => (
        <Link prefetch={false} key={t.key} href={t.href} className={t.key === on ? 'on' : undefined} aria-current={t.key === on ? 'page' : undefined}>
          {t.label}{(counts[t.key] ?? 0) > 0 && <span className="sty-tabn">{counts[t.key]}</span>}
        </Link>
      ))}
      <ActiveInView key={on} />
    </nav>
  )
}

/** The People page's header and tabs, also for Roles (app/admin/people/roles) */
export function PeopleHead({ on, counts }: { on: PeopleView; counts?: Partial<Record<PeopleView, number>> }) {
  return (
    <>
      <PageHeader title="People" subtitle={on === 'roles' ? 'Each person’s role and circles.' : 'Everyone who asked to stay, from the first message to the last payment, and the one thing to do next for each.'}
        actions={on === 'roles' ? undefined : <Button size="sm" icon="plus" href="/admin/stays/new">Add a stay or lead</Button>} />
      <PeopleTabs on={on === 'roles' ? 'roles' : 'requests'} />
      {on !== 'roles' && <Tabs tabs={PEOPLE_TABS} on={on} counts={counts} />}
    </>
  )
}

export function BookingsHead({ on, counts }: { on: BookingsView; counts?: Partial<Record<BookingsView, number>> }) {
  if (MANAGE_TABS.some(t => t.key === on)) {
    return (
      <>
        <PageHeader title="Manage places" subtitle="The rooms (prices, photos, approval) and the tools and spaces: setup, not the daily view."
          back={{ href: '/admin/bookings', label: 'Bookings' }} />
        <Tabs tabs={MANAGE_TABS} on={on} />
      </>
    )
  }
  return (
    <>
      {/* One line: the calendar starts as high as it can (Roux, 21 Dec 2026: "optimize the top of the page") */}
      <header className="bk-head">
        <h1 className="v4-ph__title">Bookings</h1>
        <Tabs tabs={BOOKINGS_TABS} on={on} counts={counts} />
        <Button size="sm" variant="secondary" icon="box" href="/admin/bookings/rooms">Manage places</Button>
      </header>
    </>
  )
}

/**
 * Admin › People, the CRM (the team's CRM sheet): on top, Applications to review when there are any (stay requests and
 * join applications waiting for someone); then Contacts, everyone in one table. Pipeline, Payments, Log and Months are
 * tabs; Roles is the old Permissions page.
 */
export async function renderPeople(view: Exclude<PeopleView, 'roles'>, everyone = false, showTests = false) {
  const gate = await requireStaysTeam('/admin/people')
  if ('locked' in gate) return <StaysLocked />
  const today = todayKey()
  // Test accounts and their stays are left out of every list and count here (tabs, strip, chips, Pipeline, Payments,
  // Log, Months), the same as the menu's count (lib/test-accounts.ts); "Test accounts" in Contacts shows them
  const [loaded, testers] = await Promise.all([loadStays(gate.supabase), testProfiles(gate.supabase, today)])
  const testStays = testStayIds(loaded.stays, loaded.people, testers)
  const data = showTests ? loaded : withoutStays(loaded, testStays)
  const peopleOf = groupPeople(data.people)
  const roomName = new Map(data.rooms.map(r => [r.id, r.name]))
  const rows = (await loadContacts(gate.supabase, data, view === 'contacts' && everyone)).filter(r => showTests || r.presence?.kind !== 'test')
  const ctx = { access: gate.access, today, meetLink: STAY_SETTINGS?.meetLink ?? '', holdDays: STAY_SETTINGS?.holdDays ?? 3 }
  // Applications to review: stay requests before a yes whose next action is due, and join applications waiting
  // Every tab's number is the same kind of thing: what needs the team in that tab (Contacts: rows needing action;
  // Payments: payments to check). Pipeline shows its own column counts, so its tab has none (QA, 29 Nov: Contacts
  // counted "needs action" and Pipeline every open stay)
  // New requests to answer: the menu's People number (lib/review-count.ts), the booker's row of each stay at Applied. The
  // later early stays with something due are under Needs action (the review of 9 Dec: the menu said 1, the strip 3)
  const toReview = todayRows(rows, gate.access, today).filter(r => r.stay?.stage === 'new' && r.stay.isBooker)
  const [joins, leaving] = view === 'contacts' ? await Promise.all([joinApplications(gate.supabase), deleteRequests(gate.supabase)]) : [[], []]
  const counts: Partial<Record<PeopleView, number>> = {
    contacts: rows.filter(r => needsAction(r, { access: gate.access, today })).length,
    payments: rows.filter(r => r.toCheck).length + data.unmatched.length,
  }
  const loose = view === 'months' ? await looseBookings(gate.supabase, data) : []

  return (
    <div className="v4-page sty">
      <PeopleHead on={view} counts={counts} />
      {view === 'contacts' && <>
        {leaving.length > 0 && (
          <section className="ct-sec">
            <h2 className="sty-h2">Asked for their account to be deleted <span className="sty-n">{leaving.length}</span></h2>
            <ul className="ct-leaving">{leaving.map(l => <li key={l.id}><b translate="no">{l.name}</b> <span>{l.late ? `Overdue: promised by ${l.by}` : `Promised by ${l.by}`}</span></li>)}</ul>
          </section>
        )}
        {data.unmatched.length > 0 && (
          <section className="ct-sec">
            <h2 className="sty-h2">Money with no stay found <span className="sty-n">{data.unmatched.length}</span></h2>
            <UnmatchedMoney rows={data.unmatched} admin={gate.access.admin} />
          </section>
        )}
        {/* Applications to review (a strip), then Contacts (the grid); clicking either opens the person's side panel */}
        <ContactsTable rows={rows} {...ctx} everyone={everyone} review={toReview} joins={joins} tests={testers.size} showTests={showTests} />
      </>}
      {view === 'pipeline' && <PipelineBoard cards={pipelineCards(data, peopleOf, roomName)} columns={[...PIPELINE, ...FOLDED]} labels={STAGE_LABEL} />}
      {view === 'payments' && <>
        <ActionList rows={rows.filter(r => r.toCheck)} {...ctx} title="To check"
          empty={{ title: 'No payment to check', text: 'A guest\'s "I paid" and money Wise reports for a stay wait here for an admin.' }} />
        <section className="ct-sec">
          <h2 className="sty-h2">Money with no stay found <span className="sty-n">{data.unmatched.length}</span></h2>
          {data.unmatched.length ? <UnmatchedMoney rows={data.unmatched} admin={gate.access.admin} /> : <p className="sty-quiet">Every payment Wise reported has its stay.</p>}
        </section>
        <ActionList rows={rows.filter(r => r.stay?.stage === 'confirmed' && !r.toCheck)} {...ctx} title="Deposits due" sortByUrgency={false} />
        <ActionList rows={rows.filter(r => r.stay && ['deposit_paid', 'arriving', 'on_site'].includes(r.stay.stage) && (r.stay.due ?? 0) > 0 && !r.toCheck)} {...ctx} title="Balances due" sortByUrgency={false} />
      </>}
      {view === 'log' && <LogList rows={await logRows(gate.supabase, data, peopleOf)} />}
      {view === 'months' && <MonthsTable data={data} peopleOf={peopleOf} loose={loose} today={today} />}
    </div>
  )
}

/**
 * Admin › Bookings (the team's Availability and Occupancy sheet): Calendar (a month by bed), Arriving & leaving, Work-trade,
 * Rooms (the places to stay: prices, photos, approval) and Tools & spaces (their requests and inventory).
 */
export async function renderBookingsAdmin(view: BookingsView, opts: { month?: string; item?: string } = {}) {
  const gate = await requireStaysTeam('/admin/bookings')
  if ('locked' in gate) return <StaysLocked />
  // Test accounts are left out of every Bookings view and count, as People leaves them out (presence = test)
  const [all, tests] = await Promise.all([loadStays(gate.supabase), loadTestProfiles(gate.supabase)])
  const data = withoutTests(all, tests)
  const today = todayKey()
  const peopleOf = groupPeople(data.people)
  const roomName = new Map(data.rooms.map(r => [r.id, r.name]))
  const workTrade = workTradeRows(data, peopleOf, roomName, today)
  const workTradeOthers = view === 'work-trade' ? workTradeCandidates(data, peopleOf, today) : []
  const counts: Partial<Record<BookingsView, number>> = {
    arrivals: comingGoingCount(data, peopleOf, today),
    'work-trade': workTrade.length,
  }
  const daily = view === 'calendar' || view === 'arrivals'
  // The room bookings with no stay and the people for the side panel don't depend on each other: read them together
  const [loose, people, matching, retreats] = daily ? await Promise.all([looseBookings(gate.supabase, all, tests), loadContacts(gate.supabase, data, false),
    view === 'calendar' ? loadMatching(gate.supabase as unknown as SupabaseClient) : null, view === 'calendar' ? loadRetreats(gate.supabase) : []]) : [[], [], null, []]
  const shownMonth = opts.month && /^\d{4}-(0[1-9]|1[0-2])$/.test(opts.month) ? opts.month : monthKey(today)
  const ctx = { access: gate.access, today, meetLink: STAY_SETTINGS?.meetLink ?? '', holdDays: STAY_SETTINGS?.holdDays ?? 3 }
  return (
    <div className={`v4-page sty${MANAGE_TABS.some(t => t.key === view) ? '' : ' bk-page'}`}>
      <BookingsHead on={view} counts={counts} />
      {view === 'calendar' && matching && <RoomMatching first={matching} admin={gate.access.admin} />}
      {view === 'calendar' && <MonthGrid data={data} peopleOf={peopleOf} loose={loose} month={shownMonth} today={today} rows={people} ctx={ctx} retreats={retreats} />}
      {view === 'arrivals' && await (async () => {
        const [{ ready, food }, contacts] = await Promise.all([
          loadFood(gate.supabase, data.people.map(p => p.profile_id).filter(Boolean) as string[]),
          loadDayContacts(gate.supabase, data.people.map(p => p.id)),
        ])
        return <ComingGoing ready={ready} today={today} rows={dayRows({ data, today, peopleOf, roomName, food, contacts, loose })} people={people} ctx={ctx} />
      })()}
      {view === 'work-trade' && <WorkTrade rows={workTrade} others={workTradeOthers} canSet={gate.access.admin || gate.access.host} canSetHours={gate.access.admin} />}
      {/* The places to stay (the Bookings inventory, accommodation only) and the tools and spaces, each in its own tab */}
      {view === 'rooms' && await renderBookings('stays', { tab: 'manage', item: opts.item }, { admin: true, embedded: true })}
      {view === 'camping' && await renderCamping(gate.supabase, gate.access.admin, today)}
      {view === 'tools' && await renderBookings('resources', { tab: 'manage', item: opts.item }, { admin: true, embedded: true })}
    </div>
  )
}

/** Who asked for their account to be deleted (/account/delete), told it's done within 30 days. Only admins get any (row rules) */
async function deleteRequests(supabase: Db): Promise<{ id: string; name: string; by: string; late: boolean }[]> {
  const { data } = await (supabase as unknown as SupabaseClient).from('account_delete_requests').select('user_id, asked_at').order('asked_at')
  const rows = (data ?? []) as { user_id: string; asked_at: string }[]
  if (!rows.length) return []
  const { data: profs } = await supabase.from('user_profiles').select('id, first_name, last_name, username').in('id', rows.map(r => r.user_id))
  const name = new Map((profs ?? []).map(p => [p.id as string, [p.first_name, p.last_name].filter(Boolean).join(' ') || p.username || 'Someone']))
  return rows.map(r => {
    const by = addDays(r.asked_at.slice(0, 10), 30)
    return { id: r.user_id, name: name.get(r.user_id) ?? 'Someone', by: day(by), late: by < todayKey() }
  })
}

/** Join applications waiting for a steward (joining without "at once"), for People's Applications to review */
async function joinApplications(supabase: Db): Promise<{ id: string; name: string; status: string; at: string }[]> {
  const { data: apps, error } = await supabase.from('applications').select('id, user_id, status, created_at').in('status', ['pending', 'reviewing']).order('created_at').limit(50)
  if (error || !apps?.length) return []
  const ids = [...new Set(apps.map(a => a.user_id).filter(Boolean))] as string[]
  const { data: profs } = ids.length ? await supabase.from('user_profiles').select('id, first_name, last_name, username').in('id', ids) : { data: [] }
  const name = new Map((profs ?? []).map(p => [p.id as string, [p.first_name, p.last_name].filter(Boolean).join(' ') || p.username || 'Someone']))
  return apps.map(a => ({ id: a.id, name: name.get(a.user_id) ?? 'Someone', status: a.status, at: a.created_at }))
}

export function JoinApplications({ rows }: { rows: { id: string; name: string; status: string; at: string }[] }) {
  return (
    <div className="ct-table ct-table--list">
      {rows.map(a => (
        <div key={a.id} className="ct-row ct-row--needs">
          <span className="ct-name"><i>{a.name.slice(0, 1).toUpperCase()}</i><span><b>{a.name}</b><small>Wants to join · {day(a.at)}</small></span></span>
          <span className="ct-c ct-stage" data-label="Status"><span className={`ct-st ct-st--${a.status === 'reviewing' ? 'talk' : 'new'}`}>{a.status === 'reviewing' ? 'In review' : 'Applied'}</span></span>
          <span className="ct-act"><Link className="ct-main" href="/admin/applications"><Icon name="inbox" size={16} /><em>Review the application</em></Link></span>
        </div>
      ))}
    </div>
  )
}

/** Room bookings with no stay (made in Rooms, or brought in from the Availability sheet), so the month shows them */
async function looseBookings(supabase: Db, data: StaysData, tests?: Set<string>): Promise<LooseBooking[]> {
  const ids = data.rooms.map(r => r.id)
  if (!ids.length) return []
  // Every stay's bed, test stays' too (pass the data before withoutTests), so a test stay's bed isn't drawn as a booking with no stay
  const linked = new Set([...data.stays, ...data.plans].map(s => s.booking_id).filter(Boolean))
  const { data: rows } = await supabase.from('bookings').select('id, item_id, starts_at, ends_at, status, user_id')
    .in('item_id', ids).in('status', ['pending', 'confirmed']).limit(3000)
  const loose = (rows ?? []).filter(b => !linked.has(b.id) && !(b.user_id && tests?.has(b.user_id)))
  const users = [...new Set(loose.map(b => b.user_id).filter(Boolean))] as string[]
  const { data: profs } = users.length ? await supabase.from('user_profiles').select('id, first_name, last_name').in('id', users) : { data: [] }
  const name = new Map((profs ?? []).map(p => [p.id as string, [p.first_name, p.last_name].filter(Boolean).join(' ')]))
  return loose.map(b => ({ id: b.id, item_id: b.item_id, starts_at: b.starts_at, ends_at: b.ends_at, status: b.status, name: (b.user_id && name.get(b.user_id)) || 'Booked' }))
}

/** Everyone who gives hours, for Work-trade */
function workTradeRows(data: StaysData, peopleOf: Map<string, StayPersonRow[]>, roomName: Map<string, string>, today: string): WorkTradeRow[] {
  const staff = new Map(data.staff.map(s => [s.stay_id, s]))
  return data.stays
    .filter(s => (s.hours_per_week ?? 0) > 0 && OPEN.includes(s.stage) && (!s.check_out || s.check_out >= today))
    .sort((a, b) => (a.check_in ?? '9999').localeCompare(b.check_in ?? '9999'))
    .map(s => {
      const st = staff.get(s.id)
      const gt = guestTypeOf(nightsBetween(s.check_in, s.check_out), s.hours_per_week, st?.guest_type)
      return {
        stayId: s.id, name: partyName(peopleOf.get(s.id) ?? []) || s.ref, ref: s.ref, room: s.item_id ? roomName.get(s.item_id) ?? null : null,
        dates: s.check_in ? dates(s.check_in, s.check_out) : 'No dates yet', option: GUEST_TYPE_LABEL[gt.type], hours: s.hours_per_week,
        skills: s.skills ?? [], role: st?.role ?? null, stage: STAGE_LABEL[s.stage],
        // Here now (on site, or booked and already arrived) · Coming (booked) · Asking (a request, not booked yet)
        when: BOOKED.includes(s.stage) ? (s.check_in && s.check_in <= today ? 'here' : 'coming') : 'asking',
      }
    })
}

/** Booked stays here now or coming with no hours recorded (most came from the old sheets): an admin can add their
 *  work-trade hours on the Work-trade tab */
function workTradeCandidates(data: StaysData, peopleOf: Map<string, StayPersonRow[]>, today: string): WorkTradeCandidate[] {
  return data.stays
    .filter(s => !s.hours_per_week && BOOKED.includes(s.stage) && (!s.check_out || s.check_out > today))
    .sort((a, b) => (a.check_in ?? '9999').localeCompare(b.check_in ?? '9999'))
    .map(s => ({ stayId: s.id, label: `${partyName(peopleOf.get(s.id) ?? []) || s.ref} · ${s.check_in ? dates(s.check_in, s.check_out) : 'no dates'}` }))
}

/** The Log: the stays' own events, newest first, with who did each (the team's names) */
async function logRows(supabase: Db, data: StaysData, peopleOf: Map<string, StayPersonRow[]>): Promise<LogRow[]> {
  const { data: events } = await supabase.from('stay_events').select('id, stay_id, at, kind, by, body').order('at', { ascending: false }).limit(600)
  const byIds = [...new Set((events ?? []).map(e => e.by).filter(Boolean))] as string[]
  const { data: profs } = byIds.length ? await supabase.from('user_profiles').select('id, first_name, last_name').in('id', byIds) : { data: [] }
  const who = new Map((profs ?? []).map(p => [p.id as string, [p.first_name, p.last_name].filter(Boolean).join(' ')]))
  const stay = new Map(data.stays.map(s => [s.id, s]))
  const next = new Map(data.staff.map(s => [s.stay_id, s.next_step]))
  return (events ?? []).filter(e => stay.has(e.stay_id)).map(e => ({
    id: e.id, at: e.at, kind: e.kind, by: e.by ? who.get(e.by) || 'Someone on the team' : null, stayId: e.stay_id,
    ref: stay.get(e.stay_id)!.ref, party: partyName(peopleOf.get(e.stay_id) ?? []) || stay.get(e.stay_id)!.ref, body: e.body, nextStep: next.get(e.stay_id) ?? null,
  }))
}

export function groupPeople(people: StayPersonRow[]) {
  const m = new Map<string, StayPersonRow[]>()
  for (const p of people) m.set(p.stay_id, [...(m.get(p.stay_id) ?? []), p])
  return m
}

export function pipelineCards(data: StaysData, peopleOf: Map<string, StayPersonRow[]>, roomName: Map<string, string>): PipelineCard[] {
  const clashes = requestClashes(data.stays)
  const next = new Map(data.staff.map(s => [s.stay_id, s]))
  return data.stays.filter(s => s.stage !== 'left' || (s.check_out ?? '') >= addDays(todayKey(), -60)).map(s => ({
    id: s.id,
    stage: s.stage,
    title: partyName(peopleOf.get(s.id) ?? []),
    meta: [dates(s.check_in, s.check_out), s.item_id ? roomName.get(s.item_id) : s.nothing_free ? 'Nothing available' : null].filter(Boolean).join(' · '),
    next: next.get(s.id)?.next_step ?? null,
    late: !!next.get(s.id)?.next_step_on && next.get(s.id)!.next_step_on! <= todayKey(),
    clash: clashes.has(s.id),
  }))
}

/* ── Calendar: who stays where, the next 8 weeks, holds and requests ───────── */

const DAYS = 56
export function StayTimeline({ data, today, peopleOf }: { data: StaysData; today: string; peopleOf: Map<string, StayPersonRow[]> }) {
  const end = addDays(today, DAYS)
  const t0 = Date.parse(`${today}T00:00:00Z`)
  const at = (d: string) => Math.max(0, Math.min(DAYS, Math.round((Date.parse(`${d.slice(0, 10)}T00:00:00Z`) - t0) / 86400000)))
  const shown = data.stays.filter(s => s.item_id && s.check_in && s.check_out && s.check_out > today && s.check_in < end && !['left', 'not_coming'].includes(s.stage))
  const clashes = requestClashes(data.stays)
  const rooms = data.rooms.filter(r => shown.some(s => s.item_id === r.id))
  const weeks = Array.from({ length: DAYS / 7 }, (_, i) => addDays(today, i * 7))
  const kind = (s: StayRow) => (BOOKED.includes(s.stage) ? (s.stage === 'confirmed' ? 'hold' : 'booked') : 'request')
  return (
    <div className="stl">
      <p className="sty-quiet">The next 8 weeks. <span className="stl-key stl-key--booked" /> booked · <span className="stl-key stl-key--hold" /> confirmed, held until paid · <span className="stl-key stl-key--request" /> a request (holds nothing). Every room, its prices and photos: <Link href="/admin/bookings/rooms">Rooms</Link>.</p>
      {rooms.length === 0 ? <EmptyState icon="calendar" title="No stays in the next 8 weeks" text="Confirmed stays and requests with a room show here by room." /> : (
        <div className="stl-grid">
          <div className="stl-row stl-row--head"><span />{<span className="stl-track">{weeks.map(w => <i key={w} style={{ left: `${(at(w) / DAYS) * 100}%` }}>{day(w)}</i>)}</span>}</div>
          {rooms.map(r => (
            <div key={r.id} className="stl-row">
              <b>{r.name}</b>
              <span className="stl-track">
                {shown.filter(s => s.item_id === r.id).map(s => {
                  const left = at(s.check_in!), width = Math.max(1, at(s.check_out!) - left)
                  return (
                    <Link prefetch={false} key={s.id} href={`/admin/stays/${s.id}`} className={`stl-bar stl-bar--${kind(s)}${clashes.has(s.id) ? ' stl-bar--clash' : ''}`}
                      style={{ left: `${(left / DAYS) * 100}%`, width: `${(width / DAYS) * 100}%` }}
                      title={`${partyName(peopleOf.get(s.id) ?? [])} · ${dates(s.check_in, s.check_out)} · ${STAGE_LABEL[s.stage]}${s.stage === 'confirmed' && s.hold_until ? ` · held until ${day(s.hold_until)}` : ''}`}>
                      {(peopleOf.get(s.id) ?? []).find(p => p.is_booker)?.first_name ?? STAGE_LABEL[s.stage]}
                    </Link>
                  )
                })}
              </span>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

/** The People data without the given stays (test accounts' stays): their people, next steps, payments and charges too */
function withoutStays(d: StaysData, ids: Set<string>): StaysData {
  if (!ids.size) return d
  const keep = <T extends { stay_id: string }>(xs: T[]) => xs.filter(x => !ids.has(x.stay_id))
  return { ...d, stays: d.stays.filter(s => !ids.has(s.id)), people: keep(d.people), staff: keep(d.staff), payments: keep(d.payments), charges: keep(d.charges) }
}
