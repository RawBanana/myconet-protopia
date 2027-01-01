import Link from 'next/link'
import type { SupabaseClient } from '@supabase/supabase-js'
import { EmptyState, Icon, IconTile, List, ListRow, NextStep, PageHeader, Result, SectionHead } from '@/core/components/v4'
import { roleAtLeast } from '@/core/lib/roles'
import { evalLayers } from '@/core/lib/proposal-checks'
import { MEMBER_TIERS } from '@/core/lib/instance'
import { moduleOn } from '@/core/lib/modules'
import { loadMyTier, loadOnSite, loadTierCounts, seesPeople, standingLine } from '@/core/lib/tiers'
import { OnSiteNow } from '@/core/components/tiers/Tiers'
import { STAYS_ON } from '@/modules/m20-stays/lib/config'
import { loadMyStay, myStayLine, stayCta } from '@/modules/m20-stays/lib/my-stay'
import { StayButtons, StayCard } from '@/modules/m20-stays/StayButtons'
import { CircleSeal } from '@/core/components/v4/CircleSeal'
import GapsNotice, { loadOpenGaps } from '@/modules/gaps/GapsNotice'
import { loadMenuState } from '@/core/lib/menu-server'
import { loadCircleRows } from '@/core/lib/circles-server'
import { fmtDate } from '@/core/lib/format'
import { cardFor } from '@/modules/info/lib'
import { todayIn } from '@/modules/schedule/store'
import { countWaiting } from '@/modules/whatsapp/ai/topics-server'
import type { Db } from '@/core/types/database'
import { Birthdays } from '@/modules/birthdays/BirthdayLines'
import { loadUpcoming } from '@/modules/birthdays/birthdays'
import Comings from '@/modules/ties/Comings'
import TiesNotices from '@/modules/ties/TiesNotices'
import { loadDayQuestions, loadStillComing, loadTies } from '@/modules/ties/ties'
import GuestTurns from '@/modules/guest-steps/GuestTurns'
import { loadGuestTurns } from '@/modules/guest-steps/lib'
import LightsStrip from '@/modules/lights/LightsStrip'
import { loadLights } from '@/modules/lights/server'
import NeedsTeam from './NeedsTeam'
import NowAndNext from './NowAndNext'
import { MyTasks, TeamTasks } from './TodayTasks'
import { loadMyDay } from './today-server'
import { nextDay, type Turn } from './today'
import './today.css'

const TZ = process.env.COMMUNITY_TIME_ZONE || 'UTC'
const dayWords = (iso: string) => fmtDate(`${iso}T12:00:00Z`, 'weekday', { timeZone: 'UTC' })

export interface TodayEvent { id: string; title: string; starts_at: string; ends_at?: string | null; location: string | null; all_day?: boolean | null }

/**
 * The portal's first page for everyone who has joined (Roux, 25 Dec 2026: "the first page should be effectively like the
 * task list … that's unique to that person"): your turns on the schedule, your tasks, your circles' tasks. What's on, votes
 * and your stay come after. Someone who hasn't joined gets NewcomerV4.
 */
export default async function TodayV4({ supabase, userId, role, firstName, communityName, events }: {
  supabase: Db; userId: string; role: string; firstName: string; communityName: string; events: TodayEvent[]
}) {
  const today = todayIn(TZ)
  const isMember = roleAtLeast(role, 'member')
  const isLead = roleAtLeast(role, 'circle_lead') || role === 'admin'
  const myStayP = STAYS_ON ? loadMyStay(supabase, userId) : Promise.resolve(null)
  const [mine, menu, myStay, gaps, tier, onSite, tierCounts, circles, proposals, ties, days, stillComing, guestTurns, lights, questions, files, birthdays] = await Promise.all([
    loadMyDay(supabase, userId, today),
    myStayP.then(stay => loadMenuState(supabase, userId, role, stay)),
    myStayP,
    loadOpenGaps(supabase),
    MEMBER_TIERS ? loadMyTier(supabase, userId) : null,
    MEMBER_TIERS ? loadOnSite(supabase, userId) : [],
    MEMBER_TIERS ? loadTierCounts(supabase) : null,
    loadCircleRows(supabase),
    isMember ? loadToVote(supabase, userId) : [],
    loadTies(supabase),
    STAYS_ON ? loadDayQuestions(supabase) : [],
    STAYS_ON ? loadStillComing(supabase) : [],
    STAYS_ON ? loadGuestTurns(supabase) : [],
    isLead ? loadLights(supabase) : null,
    role === 'admin' && moduleOn('whatsapp') ? countWaiting(supabase as unknown as SupabaseClient).catch(() => undefined) : undefined,
    role === 'admin' && moduleOn('chat') ? (supabase as unknown as SupabaseClient).rpc('chat_files_full').then(({ data }) => data as number | null) : null,
    STAYS_ON ? loadUpcoming(supabase) : [],
  ])

  // Looks after guests and their details
  const hosts = !!menu.counts.staysTeam || role === 'admin'
  const turnsToday = mine.turns.filter(t => t.day === today)
  const later = mine.turns.filter(t => t.day > today)
  const eventsToday = events.filter(e => todayOf(e.starts_at) <= today).slice(0, 4)
  const nextEvent = eventsToday.length ? null : events[0] ?? null
  // A person waiting on you, or your stay: not in the lists below. Late and due tasks are, so they aren't said twice
  const next = menu.next && !menu.next.stay && !menu.next.href.startsWith('/operations') ? menu.next : null
  // Someone waiting on you comes before the day's work; your own profile or a review comes after it
  const waiting = !!next && (!!next.who || next.href.startsWith('/admin'))
  const circleName = (slug: string) => circles.find(c => c.slug === slug)?.name ?? slug

  return (
    <div className="v4-page tdy">
      <PageHeader title="Today" subtitle={<><b>{dayWords(today)}</b>. Hello, {firstName}.{tier ? ` ${standingLine(tier, communityName)}` : ''}</>} />
      <NowAndNext focus={mine.focus} open={isLead} />
      <LightsStrip board={lights} />
      <div className="v4-split">
        <div>
          {next && waiting && <NextStep title={next.title} text={next.line} href={next.href} />}
          <TiesNotices ties={ties} timeZone={TZ} />

          {moduleOn('schedule') && (
            <section aria-label="Your turns">
              <SectionHead title="Your turns" action={{ href: '/schedule', label: 'Schedule →' }} />
              {turnsToday.length > 0
                ? <ul className="tdy-list tdy-turn">{turnsToday.map(t => <li key={t.id}><TurnRow turn={t} /></li>)}</ul>
                : <p className="tdy-none">You’re not on the schedule today.</p>}
              {later.length > 0 && <p className="tdy-later">Coming up: {later.slice(0, 3).map((t, i) => <span key={t.id}>{i > 0 && ', '}<b>{t.name}</b> {t.day === nextDay(today) ? 'tomorrow' : dayWords(t.day)}</span>)}</p>}
            </section>
          )}

          <GuestTurns turns={guestTurns} today={today} />

          <section aria-label="Your tasks">
            <SectionHead title="Your tasks" action={{ href: '/operations', label: 'Operations →' }} />
            <MyTasks tasks={mine.tasks} today={today} />
          </section>

          {(mine.circles.length > 0 || mine.team.length > 0) && (
            <section aria-label="Your team’s tasks" className="tdy-team">
              <SectionHead title={mine.step ? `You could help with: ${mine.step}` : mine.circles.length === 1 ? `${circleName(mine.circles[0])} tasks` : 'Your circles’ tasks'} />
              <TeamTasks tasks={mine.team} circles={mine.circles} today={today} />
            </section>
          )}
        </div>

        <div>
          {next && !waiting && <NextStep title={next.title} text={next.line} href={next.href} />}
          <GapsNotice gaps={gaps} userId={userId} />
          <NeedsTeam gaps={hosts ? gaps : []} questions={questions} files={files} ties={ties} days={days} arrivals={stillComing} birthdays={hosts ? birthdays : []} today={today} />
          {!hosts && <Birthdays rows={birthdays} today={today} />}
          <Comings comings={ties.comings} today={today} />

          <SectionHead title={nextEvent ? 'Next event' : 'On today'} action={{ href: '/calendar', label: 'Calendar →' }} />
          {eventsToday.length || nextEvent ? (
            <List>
              {(nextEvent ? [nextEvent] : eventsToday).map(e => (
                <ListRow key={e.id} href="/calendar" lead={<IconTile name="calendar" tone="grey" />} title={e.title} meta={[when(e, today), e.location].filter(Boolean).join(' · ')} />
              ))}
            </List>
          ) : <EmptyState title="Nothing in the calendar yet" icon="calendar" />}

          {proposals.length > 0 && (
            <>
              <SectionHead title="Waiting for your vote" action={{ href: '/governance', label: 'Governance →' }} />
              <List>
                {proposals.map(p => <ListRow key={p.id} href="/governance" lead={<IconTile name="scale" tone="grey" />} title={p.title} meta={closesIn(p.closes_at)} trail={<Result tone="attention" icon="clock">Voting</Result>} />)}
              </List>
            </>
          )}

          {/* Your stay (Sonia, 28 Nov and 6 Dec, #154): under the day's work, or first when it needs something from you */}
          {STAYS_ON && (
            <div className="tdy-stay">
              {myStay ? <StayCard cta={stayCta(true, true, myStay)} where={myStayLine(myStay).line} /> : tier?.tier !== 'on_site' && <StayButtons cta={stayCta(true, true, null)} className="stb-dash" />}
            </div>
          )}
          {seesPeople(tier?.tier) && onSite.length > 0 && <OnSiteNow compact list={onSite} total={tierCounts?.onSite ?? onSite.length} />}

          {mine.mine.length > 0 ? (
            <>
              <SectionHead title="Your circles" action={{ href: '/circles', label: 'All circles →' }} />
              <List>
                {mine.mine.map(slug => <ListRow key={slug} href={`/operations?circle=${slug}`} lead={<CircleSeal slug={slug} size={20} />} title={circleName(slug)} trail={<Icon name="right" />} />)}
              </List>
            </>
          ) : (
            <Link href="/circles" className="v4-card v4-card--link tdy-join">
              <b>Join a circle</b>
              <span>Its tasks then show here every day.</span>
            </Link>
          )}
        </div>
      </div>
    </div>
  )
}

/** One turn; a role with a card opens it: what it asks for, step by step */
function TurnRow({ turn: t }: { turn: Turn }) {
  const card = cardFor(t.name)
  const inside = (
    <>
      <span className="tdy-lead"><Icon name={t.section === 'meal' ? 'bowl' : t.section === 'crew' ? 'users' : 'clock'} size={20} /></span>
      <span className="tdy-main">
        <b>{t.name}</b>
        {t.times && <em>{t.times}</em>}
        {t.for && <em>This week: {t.for}</em>}
        <small>{t.with.length ? `With ${t.with.join(', ')}` : t.note}</small>
      </span>
      {card && <span className="tdy-end"><small>What to do</small><Icon name="right" size={16} /></span>}
    </>
  )
  return card ? <Link href={`/playbook/${card}`} prefetch={false} className="tdy-row">{inside}</Link> : <div className="tdy-row">{inside}</div>
}

/** Open proposals this person hasn't voted on: voting time not over, and not yet approved by its checks (as Governance lists them) */
async function loadToVote(supabase: Db, userId: string) {
  const [{ data }, { data: roles }] = await Promise.all([
    supabase.from('proposals').select('id, title, closes_at, votes:proposal_votes(vote, user_id, layer)').eq('status', 'open').order('closes_at', { ascending: true }).limit(20),
    supabase.rpc('open_proposal_voter_roles'),
  ])
  const roleOf = new Map((roles ?? []).map(r => [`${r.proposal_id}:${r.user_id}`, r.role]))
  const now = new Date().toISOString()
  return (data ?? []).filter(p => {
    const votes = (p.votes ?? []).map(v => ({ ...v, voter: { role: roleOf.get(`${p.id}:${v.user_id}`) ?? '' } }))
    return !(p.closes_at && p.closes_at < now) && !votes.some(v => v.user_id === userId) && !evalLayers({ votes }).isLive
  }).slice(0, 3)
}

const todayOf = (iso: string) => new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(iso))
const time = (iso: string) => fmtDate(iso, 'time', { timeZone: TZ })
function when(e: TodayEvent, today: string): string {
  const starts = todayOf(e.starts_at)
  if (starts > today) return e.all_day ? dayWords(starts) : `${dayWords(starts)} · ${time(e.starts_at)}`
  if (e.all_day) return 'All day'
  if (starts < today) return e.ends_at && todayOf(e.ends_at) === today ? `Until ${time(e.ends_at)}` : 'All day'
  return `${time(e.starts_at)}${e.ends_at && todayOf(e.ends_at) === today ? `–${time(e.ends_at)}` : ''}`
}
function closesIn(iso: string | null): string {
  if (!iso) return 'Open'
  const d = Math.ceil((new Date(iso).getTime() - Date.now()) / 864e5)
  return d <= 0 ? 'Closes today' : d === 1 ? 'Closes tomorrow' : `${d} days left`
}
