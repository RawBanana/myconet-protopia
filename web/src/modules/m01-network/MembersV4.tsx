import Link from 'next/link'
import { PageHeader } from '@/core/components/v4'
import { profileColumns, loadBios } from '@/core/lib/public-profile'
import { COMMUNITY_NAME } from '@/core/lib/instance'
import { loadCircleRows } from '@/core/lib/circles-server'
import MembersEveryone, { type MemberCard } from './MembersEveryone'
import './members-v4.css'
import { LISTED } from '@/core/lib/listed'
import { MEMBER_TIERS } from '@/core/lib/instance'
import { loadMyTier, loadOnSite, loadTierCounts, seesPeople } from '@/core/lib/tiers'
import { OnSiteNow, TierNumbers } from '@/core/components/tiers/Tiers'
import { fmtDate } from '@/core/lib/format'
import type { Db } from '@/core/types/database'

type Activity = { id: string; who: string; act: string; href: string; ts: number }

/**
 * Members in the v4 look (Sonia's prototype, 19 Nov; "matches first", 20 Nov). Your best matches lead the
 * page, with your profile and members' activity beside them; then everyone as uniform
 * cards (with your match % on each) you can search and filter by circle.
 */
export default async function MembersV4({ supabase, userId, memberCount, activity, matchScores, tabs }: {
  supabase: Db
  userId: string | null
  memberCount: number
  activity: Activity[]
  matchScores: Record<string, number>
  /** People's tabs, under the title (the team only) */
  tabs?: React.ReactNode
}) {
  // Read separately and forgivingly: visitors may not see circles, offers or requests
  const [peopleRes, unitsRes, offersRes, requestsRes, circles, biosRes] = await Promise.all([
    supabase.from('user_profiles').select(profileColumns(!!userId, 'id, username, first_name, last_name, avatar_url, headline')).match(LISTED).order('first_name'),
    supabase.from('org_unit_members').select('user_id, org_units(kind, circle)'),
    supabase.from('user_offers').select('user_id, title, category').order('created_at', { ascending: false }),
    supabase.from('user_requests').select('user_id, title:request_text').order('created_at', { ascending: false }),
    loadCircleRows(supabase),
    // Design review's Filter (skills): only signed in, where bios are readable
    userId ? loadBios(supabase, null).then(data => ({ data, error: null })) : Promise.resolve({ data: [], error: null }),
  ])
  const circleBySlug = new Map(circles.map(c => [c.slug, { slug: c.slug, name: c.name, color: c.color ?? 'var(--ink-4)' }]))
  const circlesOf = new Map<string, string[]>()
  for (const r of (unitsRes.error ? [] : unitsRes.data ?? []) as any[]) {
    const u = Array.isArray(r.org_units) ? r.org_units[0] : r.org_units
    if (u?.kind === 'circle' && u.circle) circlesOf.set(r.user_id, [...new Set([...(circlesOf.get(r.user_id) ?? []), u.circle as string])])
  }
  const group = (rows: { user_id: string; title: string }[] | null | undefined) => {
    const m = new Map<string, string[]>()
    for (const r of rows ?? []) m.set(r.user_id, [...(m.get(r.user_id) ?? []), r.title])
    return m
  }
  const offers = group(offersRes.error ? [] : offersRes.data as any)
  const requests = group(requestsRes.error ? [] : requestsRes.data as any)
  const offerKinds = group(offersRes.error ? [] : ((offersRes.data ?? []) as any[]).filter(o => o.category).map(o => ({ user_id: o.user_id, title: o.category })))
  const skillsOf = new Map<string, string[]>()
  for (const b of (biosRes.error ? [] : biosRes.data ?? []) as { user_id: string; skills: unknown }[]) {
    if (Array.isArray(b.skills)) skillsOf.set(b.user_id, [...new Set((b.skills as unknown[]).filter((x): x is string => typeof x === 'string' && x.trim() !== '').map(x => x.trim()))])
  }

  const people: MemberCard[] = ((peopleRes.data ?? []) as any[]).map(p => ({
    id: p.id, username: p.username, avatar: p.avatar_url ?? null, headline: p.headline ?? null, you: p.id === userId,
    name: [p.first_name, p.last_name].filter(Boolean).join(' ') || p.username || 'Someone',
    circles: (circlesOf.get(p.id) ?? []).map(s => circleBySlug.get(s)).filter(Boolean) as MemberCard['circles'],
    offers: offers.get(p.id) ?? [], requests: requests.get(p.id) ?? [],
    offerKinds: [...new Set(offerKinds.get(p.id) ?? [])], skills: skillsOf.get(p.id) ?? [],
    score: p.id === userId ? null : matchScores[p.id] ?? null,
  })).sort((a, b) => Number(b.you) - Number(a.you) || a.name.localeCompare(b.name))

  // Design review (decision #22): people first. Title and its line, one toolbar row (views, search, Filter),
  // the people, then what's new. Best matches are the "Matches for you" view; finishing your profile is the
  // menu's next step; the visitor banner is the menu's Create account.
  // Member tiers (core/lib/tiers.ts): visitors, explorers and guests see two numbers; the extended community and
  // people on site see who is here, then everyone who shows themselves
  if (MEMBER_TIERS) {
    const [counts, me, onSite] = await Promise.all([loadTierCounts(supabase), loadMyTier(supabase, userId), loadOnSite(supabase, userId)])
    if (counts && !seesPeople(me?.tier)) return (
      <div className="v4-page">
        <PageHeader eyebrow="Community" title="People" subtitle={<>Who lives here, and who is part of {COMMUNITY_NAME} from afar.</>} />
        <TierNumbers counts={counts} action={!userId
          ? <><p>Join to meet the people behind the numbers.</p><Link href="/join" className="v4-btn v4-btn--primary">Join</Link><Link href="/auth/login" className="v4-btn v4-btn--secondary">Sign in</Link></>
          : me?.tier === 'guest'
            ? <p>You’ll meet everyone when you arrive, or once you join.</p>
            : <><p>Finish joining to meet the people behind the numbers.</p><Link href="/join" className="v4-btn v4-btn--primary">Finish joining</Link></>} />
      </div>
    )
    if (counts) {
      const here = new Set(onSite.map(p => p.id).filter(Boolean))
      const marked = people.map(p => ({ ...p, onSite: here.has(p.id) }))
      return (
        <div className="v4-page">
          <PageHeader
            eyebrow="Community"
            title="People"
            subtitle={<><b>{counts.onSite} on site now</b> · {counts.members} members. See what they offer and what they’re looking for.</>}
          />
          {tabs}
          <OnSiteNow id="on-site" list={onSite} total={counts.onSite} />
          <h2 className="tr-h2">Everyone who shows themselves <span>{people.length}</span></h2>
          <MembersEveryone people={marked} circles={[...circleBySlug.values()]} signedIn={!!userId} />
          <NewThisWeek activity={activity} />
        </div>
      )
    }
  }

  return (
    <div className="v4-page">
      <PageHeader
        eyebrow="Community"
        title="People"
        subtitle={<><b>{memberCount} people</b> live and work here. See what they offer and what they’re looking for.</>}
      />
      {tabs}
      <MembersEveryone people={people} circles={[...circleBySlug.values()]} signedIn={!!userId} />
      <NewThisWeek activity={activity} />
    </div>
  )
}

/** Under the people: who joined, offered or asked lately. "New this week" when there is something from the
 *  last seven days, else "Lately"; three rows and Show more. Hidden when there is nothing at all. */
function NewThisWeek({ activity }: { activity: Activity[] }) {
  if (activity.length === 0) return null
  const week = activity.filter(a => Date.now() - a.ts < 7 * 864e5)
  const list = week.length > 0 ? week : activity
  return (
    <section className="mbr-new" aria-labelledby="mbr-new-h">
      <h2 id="mbr-new-h">{week.length > 0 ? 'New this week' : 'Lately'}</h2>
      <ul className="mb4-lately">{list.slice(0, 3).map(a => <LatelyItem key={a.id} a={a} />)}</ul>
      {list.length > 3 && (
        <details className="mb4-lately__all">
          <summary>Show {list.length - 3} more</summary>
          <ul className="mb4-lately">{list.slice(3).map(a => <LatelyItem key={a.id} a={a} />)}</ul>
        </details>
      )}
    </section>
  )
}

function LatelyItem({ a }: { a: Activity }) {
  return (
    <li><Link href={a.href}><b>{a.who}</b> {a.act} <small>· {ago(a.ts)}</small></Link></li>
  )
}

function ago(ts: number) {
  const d = Math.floor((Date.now() - ts) / 864e5)
  if (d < 1) return 'today'
  if (d === 1) return 'yesterday'
  if (d < 7) return `${d} days ago`
  return fmtDate(ts, 'day')
}
