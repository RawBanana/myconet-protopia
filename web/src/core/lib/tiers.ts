import { cache } from 'react'
import { MEMBER_TIERS } from './instance'
import { fmtDate } from '@/core/lib/format'
import type { Db } from '@/core/types/database'

/**
 * Member tiers (supabase/migrations/20270108000000_member_tiers.sql; Sonia, 28 Nov 2026). Where someone is, read
 * from stays and room bookings each time; roles still decide what they may do. Words: LEXICON.md › Members.
 *
 *   Explorer            hasn't joined, no stay                    sees the two numbers
 *   Guest               a stay coming, hasn't joined              sees the two numbers
 *   On site             a stay or room booking covers today       sees who is on site (hidden people: name and photo)
 *   Extended community  joined, or stayed before; not here now    sees who is on site (hidden people: name only)
 *
 * The database decides what each person may learn; these only ask it.
 */
export type Tier = 'explorer' | 'guest' | 'on_site' | 'extended'

export const TIER_LABEL: Record<Tier, string> = {
  explorer: 'Explorer',
  guest: 'Guest',
  on_site: 'On site',
  extended: 'Extended community',
}

/** Members and up see who is on site; the others see the two numbers */
export const seesPeople = (t: Tier | null | undefined) => t === 'on_site' || t === 'extended'

export type TierCounts = { onSite: number; members: number }
export type MyTier = { tier: Tier; until: string | null; nextArrival: string | null }
export type OnSitePerson = {
  id: string | null; name: string; avatar: string | null; username: string | null; shown: boolean; you: boolean
}

/** The two numbers anyone may see, visitors too. Null when the tiers are off. */
export async function loadTierCounts(supabase: Db): Promise<TierCounts | null> {
  if (!MEMBER_TIERS) return null
  const { data, error } = await supabase.rpc('tier_counts')
  const row = (Array.isArray(data) ? data[0] : data)
  if (error || !row) return null
  return { onSite: row.on_site, members: row.members }
}

/** Your own tier, asked once per request. Null when signed out or the tiers are off. */
export const loadMyTier = cache(async (supabase: Db, userId: string | null): Promise<MyTier | null> => {
  if (!MEMBER_TIERS || !userId) return null
  const { data, error } = await supabase.rpc('my_tier')
  const row = (Array.isArray(data) ? data[0] : data) as { tier: Tier; until: string | null; next_arrival: string | null } | null
  if (error || !row) return null
  return { tier: row.tier, until: row.until, nextArrival: row.next_arrival }
})

/** Who is on site now, as far as you may know (nobody, for explorers, guests and visitors) */
export async function loadOnSite(supabase: Db, userId: string | null): Promise<OnSitePerson[]> {
  if (!MEMBER_TIERS || !userId) return []
  const { data, error } = await supabase.rpc('people_on_site')
  if (error) return []
  return ((data ?? []))
    .map(p => ({
      id: p.id, avatar: p.avatar_url, username: p.username, shown: p.shown, you: p.is_me,
      name: [p.first_name, p.last_name].filter(Boolean).join(' ') || 'Someone',
    }))
    .sort((a, b) => Number(b.you) - Number(a.you) || a.name.localeCompare(b.name))
}

/** "Stayed at <community>: Mar–May 2026 · Jan 2027" for a profile, as far as you may see it. Empty when none. */
export async function loadStayedLine(supabase: Db, profileId: string): Promise<{ line: string; nowHere: boolean } | null> {
  if (!MEMBER_TIERS) return null
  const { data, error } = await supabase.rpc('stayed_months', { p_profile: profileId })
  const rows = (error ? [] : data ?? [])
  if (!rows.length) return null
  return { line: rows.map(r => monthSpan(r.from_month, r.to_month)).join(' · '), nowHere: rows.some(r => r.now_here) }
}

const MONTH = (iso: string) => fmtDate(`${iso}T12:00:00Z`, 'month', { timeZone: 'UTC' })
const YEAR = (iso: string) => iso.slice(0, 4)

/** Mar 2026 · Mar–May 2026 · Nov 2026–Jan 2027 */
export function monthSpan(from: string, to: string): string {
  if (from.slice(0, 7) === to.slice(0, 7)) return `${MONTH(from)} ${YEAR(from)}`
  if (YEAR(from) === YEAR(to)) return `${MONTH(from)}–${MONTH(to)} ${YEAR(to)}`
  return `${MONTH(from)} ${YEAR(from)}–${MONTH(to)} ${YEAR(to)}`
}

/** 12 Jan */
export const dayMonth = (iso: string) => fmtDate(`${iso}T12:00:00Z`, 'day', { timeZone: 'UTC' })

/** Where you stand, in one sentence for the Dashboard: "You're on site until 12 Jan." */
export function standingLine(t: MyTier, community: string): string {
  switch (t.tier) {
    case 'on_site': return t.until ? `You’re on site until ${dayMonth(t.until)}.` : 'You’re on site.'
    case 'extended': return t.nextArrival
      ? `You’re in the extended community. Your stay starts ${dayMonth(t.nextArrival)}.`
      : 'You’re in the extended community.'
    case 'guest': return t.nextArrival ? `Your stay starts ${dayMonth(t.nextArrival)}.` : `You’re a guest of ${community}.`
    default: return `You’re exploring ${community}.`
  }
}

/** "4 people on site now", "1 person" */
export const people = (n: number) => `${n} ${n === 1 ? 'person' : 'people'}`
