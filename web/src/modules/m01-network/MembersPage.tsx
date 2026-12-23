import { createClient } from '@/core/lib/supabase/server'
import { profileColumns, profileDetailsOf, withProfileDetails, loadBios } from '@/core/lib/public-profile'
import { computeMatch, type Bio, type MatchResult } from '@/modules/m01-network/lib/match-score'
import { isJoiningOrAbove } from '@/core/lib/roles'
import MembersV4 from '@/modules/m01-network/MembersV4'
import { LISTED } from '@/core/lib/listed'

/** The community: who is here and who shows themselves (/members, and /people for everyone but the team). `tabs`: People's
 *  own tabs, for the team */
export default async function MembersPage({ tabs }: { tabs?: React.ReactNode }) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()

  const [memberCountRes, recentRes, recentJoinsRes, recentOffersRes, recentSeeksRes] = await Promise.all([
    supabase.from('user_profiles').select('id', { count: 'exact', head: true }).match(LISTED),
    supabase.from('user_profiles')
      // Visitors get the public columns; the hidden ones (location, user types) are just missing
      .select(profileColumns(!!user, 'id, username, first_name, last_name, avatar_url') as 'id, username, first_name, last_name, avatar_url')
      .match(LISTED)
      .order('created_at', { ascending: false })
      .limit(8),
    supabase.from('user_profiles')
      .select('id, first_name, last_name, username, created_at')
      .match(LISTED)
      .order('created_at', { ascending: false })
      .limit(6),
    supabase.from('user_offers')
      .select('id, title, created_at, user_profiles(first_name, last_name, username)')
      .order('created_at', { ascending: false })
      .limit(6),
    supabase.from('user_requests')
      .select('id, title:request_text, created_at, user_profiles(first_name, last_name, username)')
      .order('created_at', { ascending: false })
      .limit(6),
  ])

  const memberCount = memberCountRes.count ?? 0
  // City, country and kinds of people come separately: joining members and up only (decision #71)
  const recentUsers = (user ? await withProfileDetails(supabase, recentRes.data) : (recentRes.data ?? []).map(u => ({ ...u, city: null, country: null, user_types: null })))
    .filter(u => u.id !== user?.id)

  let myBio: Bio = null
  const recentMatchScores: Record<string, MatchResult> = {}
  const matchScores: Record<string, number> = {}
  let joined = false

  if (user) {
    const [profileRes, allProfilesRes, allBiosRes, myBioRes] = await Promise.all([
      supabase.from('user_profiles').select('role').eq('id', user.id).maybeSingle(),
      supabase.from('user_profiles')
        .select('id, username, first_name, last_name, avatar_url')
        .match(LISTED)
        .neq('id', user.id),
      loadBios(supabase, null).then(data => ({ data })),
      supabase.from('user_bio').select('*').eq('user_id', user.id).maybeSingle(),
    ])

    joined = isJoiningOrAbove((profileRes.data)?.role ?? 'explorer')
    const allProfiles = await withProfileDetails(supabase, allProfilesRes.data)
    const profile = profileRes.data ? { ...profileRes.data, ...(await profileDetailsOf(supabase, user.id)) } : null

    myBio = myBioRes.data ? { ...myBioRes.data, city: profile?.city, country: profile?.country } as Bio : null

    const profileLocById = new Map<string, { city?: string | null; country?: string | null }>()
    for (const p of allProfiles) profileLocById.set(p.id, { city: p.city, country: p.country })
    const bioMap: Record<string, Bio> = {}
    for (const b of allBiosRes.data ?? []) {
      const loc = profileLocById.get(b.user_id) ?? {}
      bioMap[b.user_id] = { ...b, city: loc.city, country: loc.country } as Bio
    }

    const scored = allProfiles
      .map(p => {
        const { score, reasons } = computeMatch(myBio, bioMap[p.id] ?? null)
        return { profile: p, score, reasons }
      })
      .sort((a, b) => b.score - a.score)
    // Everyone's score with you, for the v4 member cards (only when you've told us about yourself)
    // Matches open at joining (#71): before that the cards show no score
    if (myBio && joined) for (const m of scored) matchScores[m.profile.id] = m.score

    if (myBio) {
      for (const u of recentUsers) {
        recentMatchScores[u.id] = computeMatch(myBio, bioMap[u.id] ?? null)
      }
    }
  }

  type MemberActivity = { id: string; who: string; act: string; href: string; ts: number }
  const memberActivity: MemberActivity[] = [
    ...(recentJoinsRes.data ?? []).filter((m: any) => m.id !== user?.id).map((m: any) => {
      const name = [m.first_name, m.last_name].filter(Boolean).join(' ') || m.username || 'Someone'
      return { id: 'join-' + m.id, who: name, act: 'joined the community', href: `/u/${m.username}`, ts: new Date(m.created_at).getTime() }
    }),
    ...(recentOffersRes.data ?? []).map((o: any) => {
      const p = o.user_profiles as any
      const name = [p?.first_name, p?.last_name].filter(Boolean).join(' ') || p?.username || 'Someone'
      const title = (o.title as string).length > 50 ? (o.title as string).slice(0, 48) + '…' : o.title
      return { id: 'offer-' + o.id, who: name, act: `posted an offer — "${title}"`, href: `/u/${p?.username}`, ts: new Date(o.created_at).getTime() }
    }),
    ...(recentSeeksRes.data ?? []).map((s: any) => {
      const p = s.user_profiles as any
      const name = [p?.first_name, p?.last_name].filter(Boolean).join(' ') || p?.username || 'Someone'
      const title = (s.title as string).length > 50 ? (s.title as string).slice(0, 48) + '…' : s.title
      return { id: 'seek-' + s.id, who: name, act: `is looking for — "${title}"`, href: `/u/${p?.username}`, ts: new Date(s.created_at).getTime() }
    }),
  ]
    .sort((a, b) => b.ts - a.ts)
    .slice(0, 10)

  // The v4 look: the same data, laid out as Sonia's prototype (MembersV4)
  return (
    <MembersV4 supabase={supabase} userId={user?.id ?? null} memberCount={memberCount} activity={memberActivity} matchScores={matchScores} tabs={tabs} />
  )
}
