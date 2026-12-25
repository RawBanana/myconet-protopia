import type { SupabaseClient } from '@supabase/supabase-js'
import {
  Card, EmptyState, Icon, IconTile, List, ListRow, NextStep, PageHeader, Result, SectionHead, StatusPill, Tag, statusFromDb,
} from '@/core/components/v4'
import { roleAtLeast } from '@/core/lib/roles'
import { evalLayers } from '@/core/lib/proposal-checks'
import { ACTIVE_PROJECT_STATUSES } from '@/core/lib/project-status'
import { loadCircleRows } from '@/core/lib/circles-server'
import { JOIN_AT_ONCE, MEMBER_TIERS } from '@/core/lib/instance'
import { loadMyTier, loadOnSite, loadTierCounts, seesPeople, standingLine } from '@/core/lib/tiers'
import { OnSiteNow, TierNumbers } from '@/core/components/tiers/Tiers'
import { STAYS_ON } from '@/modules/m20-stays/lib/config'
import { loadMyStay, myStayLine, stayCta } from '@/modules/m20-stays/lib/my-stay'
import { StayButtons, StayCard } from '@/modules/m20-stays/StayButtons'
import { CircleSeal } from '@/core/components/v4/CircleSeal'
import GapsNotice, { loadOpenGaps } from '@/modules/gaps/GapsNotice'
import YourTasks, { type DashTask, type Focus } from './YourTasks'
import NowAndNext from './NowAndNext'
import { loadMenuState } from '@/core/lib/menu-server'
import { loadJoinPath, JOIN_REVIEWER } from '@/core/lib/join-path'
import { JoinPathView } from '@/modules/m05-join/JoinPathView'
import Link from 'next/link'
import { fmtDate } from '@/core/lib/format'
import type { Db } from '@/core/types/database'

/**
 * My dashboard in the v4 look (DESIGN-SYSTEM.md › v4; Sonia's prototype, 19 Nov). One next step on top, then what's yours: your tasks
 * (My tasks lives here now), your project, the next event, open proposals, your circles.
 */
export default async function DashboardV4({ supabase, userId, role, firstName, communityName, application, events }: {
  supabase: Db
  userId: string | null
  role: string
  firstName: string
  communityName: string
  application: { status: string; created_at?: string | null } | null
  events: { id: string; title: string; starts_at: string; ends_at?: string | null; location: string | null; all_day?: boolean | null }[]
}) {
  const isJoining = roleAtLeast(role, 'joining')
  const isMember = roleAtLeast(role, 'member')
  const isLead = roleAtLeast(role, 'circle_lead') || role === 'admin'

  // Asked now, with the rest, and used below: their stay (the first card is Stay with us, or Your stay once they have
  // one; Sonia, 28 Nov), the menu's next step, and where they are (member tiers)
  const myStayP = STAYS_ON && userId ? loadMyStay(supabase, userId) : Promise.resolve(null)
  const reviewP = userId
    ? Promise.all([myStayP.then(stay => loadMenuState(supabase, userId, role, stay)), !isJoining ? loadJoinPath(supabase, userId, role) : null])
    : Promise.resolve(null)
  const tiersP = MEMBER_TIERS
    ? Promise.all([loadTierCounts(supabase), loadMyTier(supabase, userId), loadOnSite(supabase, userId)])
    : Promise.resolve([null, null, []] as [null, null, []])
  const [tasksRes, proposalsRes, votesRes, unitsRes, circles, pendingAppsRes, projectsRes, voterRolesRes, myStay, review, [tierCounts, myTier, onSite], gaps, focusRes] = await Promise.all([
    userId
      ? supabase.from('deliverables').select('id, title, status, due_date, project_id, circle, initiative_id, projects(id, title, initiative_id)')
          .eq('assignee_id', userId).order('due_date', { ascending: true, nullsFirst: false }).limit(60)
      : Promise.resolve({ data: [] as any[] }),
    supabase.from('proposals').select('id, title, closes_at, votes:proposal_votes(vote, user_id, layer)').eq('status', 'open').order('closes_at', { ascending: true }).limit(20),
    userId ? supabase.from('proposal_votes').select('proposal_id').eq('user_id', userId) : Promise.resolve({ data: [] as any[] }),
    userId ? supabase.from('org_unit_members').select('org_units(kind, circle)').eq('user_id', userId) : Promise.resolve({ data: [] as any[] }),
    loadCircleRows(supabase),
    isLead ? supabase.from('applications').select('id', { count: 'exact', head: true }).eq('status', 'pending') : Promise.resolve({ count: 0 }),
    supabase.from('projects').select('id, title, status, circle, sprint_name').in('status', [...ACTIVE_PROJECT_STATUSES]).limit(60),
    // Each voter's role, as Governance reads it (app/governance/page.tsx): the checks count circle leads and advisors
    supabase.rpc('open_proposal_voter_roles'),
    myStayP, reviewP, tiersP,
    // What the portal doesn't know: all of it for the team, about themselves for everyone else
    userId ? loadOpenGaps(supabase) : Promise.resolve([]),
    // What the community does now and next (Living brain): those tasks come first. Nothing where it isn't set up
    userId ? (supabase as unknown as SupabaseClient).rpc('brain_focus') : Promise.resolve({ data: null }),
  ])

  const tasks: DashTask[] = ((tasksRes.data ?? []) as any[]).map(t => ({
    id: t.id, title: t.title, status: t.status, due: t.due_date, projectId: t.project_id,
    projectTitle: (Array.isArray(t.projects) ? t.projects[0] : t.projects)?.title ?? null, circle: t.circle,
    initiative: t.initiative_id ?? (Array.isArray(t.projects) ? t.projects[0] : t.projects)?.initiative_id ?? null,
  }))
  const open = tasks.filter(t => t.status !== 'done')
  const voted = new Set(((votesRes.data ?? []) as any[]).map(v => v.proposal_id))
  const voterRole = new Map(((voterRolesRes.data ?? []))
    .map(r => [`${r.proposal_id}:${r.user_id}`, r.role]))
  // The same rule as Governance's Voting list: not yet approved by its checks, voting time not over. Before, the
  // dashboard listed four "Voting" proposals while Governance showed one (newcomer check, 23 Nov).
  const now = Date.now()
  const proposals = ((proposalsRes.data ?? []))
    .filter(p => {
      if (p.closes_at && new Date(p.closes_at).getTime() < now) return false
      const votes = (p.votes ?? []).map(v => ({ ...v, voter: { role: voterRole.get(`${p.id}:${v.user_id}`) ?? '' } }))
      return !evalLayers({ votes }).isLive
    })
    .slice(0, 4)
  const toVote = proposals.find(p => !voted.has(p.id))
  const circleByslug = new Map(circles.map(c => [c.slug, c]))
  const myCircleSlugs = [...new Set(((unitsRes.data ?? []) as any[])
    .map(r => (Array.isArray(r.org_units) ? r.org_units[0] : r.org_units))
    .filter(u => u?.kind === 'circle' && u.circle).map(u => u.circle as string))]
  const pendingApps = (pendingAppsRes as { count: number | null }).count ?? 0

  // The project to show: the one with most of your open tasks, else one in progress
  const projects = (projectsRes.data ?? [])
  const mineByProject = new Map<string, number>()
  for (const t of open) if (t.projectId) mineByProject.set(t.projectId, (mineByProject.get(t.projectId) ?? 0) + 1)
  const featuredId = [...mineByProject.entries()].sort((a, b) => b[1] - a[1])[0]?.[0]
  const featured = projects.find(p => p.id === featuredId) ?? projects.find(p => p.status === 'in_progress') ?? null
  const nextEvent = events[0] ?? null
  // An event that has started is "Happening now", with when it ends (decision #149)
  const eventRunning = !!nextEvent && new Date(nextEvent.starts_at).getTime() <= Date.now()

  // The one next step, by role (the green box). Words: LEXICON.md
  let next: { title: string; text: string; href: string } | null = !userId
    ? { title: 'Create account', text: `Join ${communityName} in two steps.`, href: '/auth/signup' }
    : !isJoining
      ? application
        ? { title: 'Your application is being read', text: 'A circle lead answers within a week.', href: '/join' }
        : { title: 'Start joining', text: `Tell the community who you are. Two short steps.`, href: '/join' }
      : !isMember
        ? { title: 'Your first agreement', text: 'One accepted agreement makes you a member.', href: '/operations' }
        : isLead && pendingApps > 0
          ? { title: `${pendingApps} join application${pendingApps > 1 ? 's' : ''}`, text: 'Accept or decline them this week.', href: '/join' }
          : toVote
            ? { title: `Vote on ${toVote.title}`, text: closesIn(toVote.closes_at), href: '/governance' }
            : open[0]
              ? { title: open[0].title, text: `Your task${open[0].projectTitle ? ` on ${open[0].projectTitle}` : ''}${open[0].due ? ` · due ${day(open[0].due)}` : ''}`, href: taskHref(open[0]) }
              : { title: 'Find a task to help on', text: 'Offer what you can give.', href: '/operations' }

  // Design review: the page is named as in the menu, the greeting says where you stand, and the next step is the
  // menu's own (core/lib/menu-server.ts), so the two never disagree. Explorers see their three join steps first.
  // No step from the menu ("nextStepMine": nothing waiting on them, nothing late or due): no green box either (decisions #134)
  // Their stay's step is the Your stay card at the top of the page, so no second green box says it (decision #154)
  if (review) next = review[0].next && !review[0].next.stay ? { title: review[0].next.title, text: review[0].next.line, href: review[0].next.href } : null
  const joinPath = review?.[1] ?? null
  // Member tiers: where you are says it (on site until…, extended community, your stay starts…), not the role
  const standing = myTier ? standingLine(myTier, communityName)
    : !isJoining ? `You’re exploring ${communityName}.` : !isMember ? 'You’re a joining member.' : null
  // The newcomer path (design/decisions.md #80, #81): one checklist while exploring, a calm yellow card while the
  // stewards read the application, and a welcome on the first days as a joining member (until they're in a circle)
  const waiting = !!application && (application.status === 'pending' || application.status === 'reviewing')
  const newcomerView = !userId ? null
    : !isJoining && waiting ? 'waiting'
    : !isJoining && joinPath ? 'checklist'
    : isJoining && !isMember && myCircleSlugs.length === 0 ? 'welcome-in'
    : null
  // Before joining (Sonia, 25 Nov; decision #94): only the way in, nothing of the community's work below it
  const onlyWayIn = newcomerView === 'checklist' || newcomerView === 'waiting'
  const stepHref = (key: string) => `/join?step=${key}`
  const sentOn = application?.created_at ? fmtDate(application.created_at, 'day') : null
  const startHere = !isJoining && (
    <>
      <SectionHead title="Start here" />
      <List>
        <ListRow href="/about" lead={<IconTile name="book" tone="grey" />} title={`About ${communityName}`} meta="What we're building and how we live" trail={<Icon name="right" />} />
        <ListRow href="/members" lead={<IconTile name="users" tone="grey" />} title="Meet the members" meta="What people offer and look for" trail={<Icon name="right" />} />
      </List>
    </>
  )

  return (
    <div className="v4-page">
      <PageHeader title="Dashboard" subtitle={<>Welcome, {firstName}.{standing && newcomerView !== 'checklist' ? ` ${standing}` : ''}</>} />

      {/* What the whole community works towards first, above everyone's own things (Roux, 24 Dec 2026) */}
      {!onlyWayIn && isJoining && <NowAndNext focus={(focusRes.data ?? []) as Focus[]} open={isLead} />}
      <div className={onlyWayIn ? 'nc-only' : 'v4-split'}>
        <div>
          {userId && gaps.length > 0 && <GapsNotice gaps={gaps} userId={userId} team={!!review?.[0]?.counts.staysTeam || role === 'admin'} />}
          {/* Join the portal / Stay with us / Your stay as buttons, first on the page (Sonia, 28 Nov) */}
          {/* With a stay: the Your stay card with its five steps (Sonia, 6 Dec, #154) */}
          {STAYS_ON && userId && (myStay
            ? <StayCard cta={stayCta(true, isJoining, myStay)} where={myStayLine(myStay).line} />
            : <StayButtons cta={stayCta(true, isJoining, myStay)} className="stb-dash" />)}
          {tierCounts && (seesPeople(myTier?.tier)
            ? (onSite.length > 0 ? <OnSiteNow compact list={onSite} total={tierCounts.onSite} /> : <TierNumbers counts={tierCounts} />)
            : <TierNumbers counts={tierCounts} />)}
          {newcomerView === 'checklist' && joinPath ? (
            <section className="v4-card nc-check" aria-labelledby="nc-check-h">
              {/* What the portal is and what's in it, before the way in (Sonia, 27 Nov: "this gives little background to
                  what the portal is; say what people can find here"). Same words as the visitor's Welcome (WelcomeV4) */}
              <h2 id="nc-check-h" className="nc-h">{communityName}’s portal</h2>
              <p className="nc-sub">One place where the people of {communityName} meet, plan and decide together.</p>
              <ul className="nc-here" aria-label="What you’ll find here">
                <li><a href="/members"><IconTile name="users" tone="grey" /><b>People</b><small>Who they are and what they offer</small></a></li>
                <li><a href="/calendar"><IconTile name="calendar" tone="grey" /><b>Calendar</b><small>Events, and who’s staying</small></a></li>
                <li><a href="/amenities"><IconTile name="home" tone="grey" /><b>The space</b><small>Where people live and work</small></a></li>
                <li className="off"><span><IconTile name="handshake" tone="grey" off /><b>Work together</b><small>Tasks and decisions, once you’ve joined</small></span></li>
              </ul>
              {JOIN_AT_ONCE ? (
                // Joining at once (decision #107): no steps to track, one button
                <>
                  <h3 className="nc-join">Join in a few minutes</h3>
                  <p className="nc-sub">A photo, a line about you and where you’re based. You’re in straight away.</p>
                  <a className="v4-btn v4-btn--primary nc-go" href="/join">Start joining</a>
                </>
              ) : <>
              <h3 className="nc-join">{joinPath.doneCount === 0
                ? `Join in ${joinPath.steps.length === 2 ? 'two' : 'three'} short steps`
                : `Joining: ${joinPath.doneCount} of ${joinPath.steps.length} done`}</h3>
              <ol className="nc-steps">
                {joinPath.steps.map((st, i) => {
                  const now = joinPath.next?.key === st.key
                  return (
                    <li key={st.key} className={`${st.done ? 'done' : ''}${now ? ' now' : ''}`}>
                      <a href={stepHref(st.key)} aria-current={now ? 'step' : undefined}>
                        <span className="nc-n" aria-hidden="true">{st.done ? <Icon name="check" size={16} /> : i + 1}</span>
                        <span className="nc-t"><b>{st.title}</b><small>{[
                          'Who we are and the values we live by',
                          joinPath.steps.length === 2 ? 'A few short questions, then Join the community' : 'A photo, a line, what you’d like to offer',
                          `${JOIN_REVIEWER.charAt(0).toUpperCase() + JOIN_REVIEWER.slice(1)} answers within a week`,
                        ][i]}</small></span>
                        <span className="nc-min">{st.done ? 'Done' : `${st.minutes} min`}</span>
                      </a>
                    </li>
                  )
                })}
              </ol>
              {joinPath.next && (
                <a className="v4-btn v4-btn--primary nc-go" href={stepHref(joinPath.next.key)}>
                  {joinPath.doneCount === 0 ? 'Start with step 1' : `Go to step ${joinPath.steps.indexOf(joinPath.next) + 1}`}
                </a>
              )}
              </>}
            </section>
          ) : newcomerView === 'waiting' ? (
            <>
              <section className="nc-wait" aria-labelledby="nc-wait-h">
                <small>Joining</small>
                <h2 id="nc-wait-h">With the stewards</h2>
                <p>{sentOn ? `Asked on ${sentOn}. ` : ''}{JOIN_REVIEWER.charAt(0).toUpperCase() + JOIN_REVIEWER.slice(1)} welcomes you within a week.</p>
              </section>
              <div className="v4-eyebrow rv-cardlabel">Meanwhile</div>
              <List>
                <ListRow href="/members" lead={<IconTile name="users" tone="grey" />} title="Meet the members" meta="What people offer and look for" trail={<Icon name="right" />} />
                <ListRow href="/calendar" lead={<IconTile name="calendar" tone="grey" />} title="What’s on" meta="Events you can come to" trail={<Icon name="right" />} />
                <ListRow href="/amenities" lead={<IconTile name="home" tone="grey" />} title="The space" meta="Where people live and work" trail={<Icon name="right" />} />
              </List>
            </>
          ) : newcomerView === 'welcome-in' ? (
            <>
              <section className="nc-in" aria-labelledby="nc-in-h">
                <h2 id="nc-in-h">Welcome in, {firstName}</h2>
                <p>{JOIN_AT_ONCE ? '' : 'The stewards said yes. '}{MEMBER_TIERS ? `You’re in the extended community of ${communityName}.` : `You’re a joining member of ${communityName}.`}</p>
              </section>
              <NextStep title="Join a circle" text="Pick the part of community life you’d like to help with." href="/circles" />
              <div className="v4-eyebrow rv-cardlabel">Now open to you</div>
              <div className="v4-tags nc-open">
                <Tag icon="handshake">Offer help on tasks</Tag><Tag icon="chat">Meeting notes</Tag><Tag icon="calendar">Post events</Tag><Tag icon="bed">Book a bed</Tag>
              </div>
            </>
          ) : (
            <>
              {next && <NextStep title={next.title} text={next.text} href={next.href} />}
              {joinPath && (
                <div className="v4-card jr-dash">
                  <JoinPathView path={joinPath} hrefs={{ values: stepHref('values'), profile: stepHref('profile'), application: stepHref('application') }} />
                </div>
              )}
              {startHere}
            </>
          )}

          {featured && !onlyWayIn && (<>
            {/* Design review (#47): a small label says what each card is; shown only with the switch on (rv-only) */}
            <div className="v4-eyebrow rv-only rv-cardlabel">{mineByProject.get(featured.id) ? 'Your main task' : 'In progress now'}</div>
            <Card href={`/operations/${featured.id}`}>
              <div className="v4-card-head">
                <IconTile name="board" />
                <div>
                  <b>{featured.title}</b>
                  <small>{featured.circle ? `${circleByslug.get(featured.circle)?.name ?? featured.circle} circle` : 'Whole community'}</small>
                </div>
              </div>
              <div className="v4-tags">
                <StatusPill status={statusFromDb(featured.status)} />
                {mineByProject.get(featured.id) ? <Tag icon="check">{mineByProject.get(featured.id)} of your subtasks</Tag> : null}
                {featured.sprint_name ? <Tag>Sprint · {featured.sprint_name}</Tag> : null}
              </div>
            </Card>
          </>)}

          {nextEvent && !onlyWayIn && (<>
            <div className="v4-eyebrow rv-only rv-cardlabel">{eventRunning ? 'Happening now' : 'Next event'}</div>
            <Card href="/calendar" className="v4-mt">
              <div className="v4-card-head">
                <IconTile name="calendar" tone="red" />
                <div>
                  <b>{nextEvent.title}</b>
                  <small>{eventRunning ? nowUntil(nextEvent.starts_at, nextEvent.ends_at, nextEvent.all_day) : when(nextEvent.starts_at, nextEvent.all_day)}{nextEvent.location ? ` · ${nextEvent.location}` : ''}</small>
                </div>
              </div>
              <div className="v4-tags"><Tag icon="right">Open Calendar</Tag></div>
            </Card>
          </>)}

        </div>

        {!onlyWayIn && <div>
          {userId && isJoining && <YourTasks tasks={tasks} focus={(focusRes.data ?? []) as Focus[]} />}

          <SectionHead title="Open proposals" action={{ href: '/governance', label: 'Open Governance →' }} />
          {/* Before membership: say when you vote, never "you'll vote here" (decisions #74, #78) */}
          {!userId ? (
            <p className="v4-hint"><Link href="/auth/login">Sign in</Link> to read proposals · <Link href="/auth/signup">Create account</Link></p>
          ) : <>
          {!isMember && <p className="v4-hint">You’ll vote once you’re a member.</p>}
          {proposals.length ? (
            <List>
              {proposals.map(p => (
                <ListRow key={p.id} href="/governance" lead={<IconTile name="scale" tone="yellow" />} title={p.title} meta={closesIn(p.closes_at)}
                  trail={voted.has(p.id) ? <StatusPill status="done" label="You voted" /> : <><span className="rv-hide"><StatusPill status="doing" label="Open" /></span><span className="rv-only"><Result tone="attention" icon="clock">Voting</Result></span></>} />
              ))}
            </List>
          ) : <EmptyState title="No open proposals" text={!isMember ? 'When someone proposes something, it shows here.' : "When someone proposes something, you'll vote here."} icon="scale" />}
          </>}

          {myCircleSlugs.length > 0 && (
            <>
              <SectionHead title="Your circles" action={{ href: '/circles', label: 'See all circles →' }} />
              <List>
                {myCircleSlugs.map(slug => {
                  const c = circleByslug.get(slug)
                  return (
                    <ListRow key={slug} href="/circles"
                      lead={<CircleSeal slug={slug} size={20} />}
                      title={c?.name ?? slug} trail={<Icon name="right" />} />
                  )
                })}
              </List>
            </>
          )}
        </div>}
      </div>
    </div>
  )
}

const TZ = process.env.COMMUNITY_TIME_ZONE || 'UTC'
function day(iso: string) { return fmtDate(iso, 'weekday', { timeZone: TZ }) }
/** A running event: "Now until 13:00", with the day when it ends on another day ("Now until Sat 5 Dec · 13:00"). */
function nowUntil(startIso: string, endIso?: string | null, allDay?: boolean | null) {
  if (!endIso) return allDay ? 'Now · all day' : `Now · since ${time(startIso)}`
  // An all-day event ends at the start of the day after its last day
  if (allDay) { const last = new Date(new Date(endIso).getTime() - 1).toISOString(); return day(last) === day(new Date().toISOString()) ? 'Now · all day' : `Now until ${day(last)}` }
  return day(endIso) === day(new Date().toISOString()) ? `Now until ${time(endIso)}` : `Now until ${day(endIso)} · ${time(endIso)}`
}
function time(iso: string) { return fmtDate(iso, 'time', { timeZone: TZ }) }
function when(iso: string, allDay?: boolean | null) { return allDay ? day(iso) : `${day(iso)} · ${time(iso)}` }
function closesIn(iso: string | null) {
  if (!iso) return 'Open'
  const d = Math.ceil((new Date(iso).getTime() - Date.now()) / 864e5)
  return d <= 0 ? 'Closes today' : d === 1 ? 'Closes tomorrow' : `${d} days left`
}
export function taskHref(t: { id: string; projectId: string | null }) {
  return t.projectId ? `/operations/${t.projectId}` : `/operations?task=${t.id}`
}
