import { createClient } from '@/core/lib/supabase/server'
import { notFound } from 'next/navigation'
import { computeMatch } from '@/modules/m01-network/lib/match-score'
import UserProfileClient, { type BioData } from './UserProfileClient'
import { PUBLIC_PROFILE_COLUMNS, SIGNED_IN_PROFILE_COLUMNS, loadMyVisibility, loadProfileSections, profileDetailsOf, type SectionKey, type Visibility } from '@/core/lib/public-profile'
import { isJoiningOrAbove } from '@/core/lib/roles'
import { HOSTING_QUESTIONS, SECTION_VISIBILITY } from '@/core/lib/instance'
import { loadHostingFacts } from '@/core/lib/hosting-questions'
import { loadStayedLine } from '@/core/lib/tiers'
import { Button, Icon } from '@/core/components/v4'
import { loadProfileBadges } from '@/modules/m08-contributions/badges'
import { GapBadges, loadOpenGaps } from '@/modules/gaps/GapsNotice'
import '@/modules/m01-network/profile-review.css'

export default async function PublicProfilePage({ params }: { params: Promise<{ username: string }> }) {
  const { username } = await params
  const supabase = await createClient()

  const { data: { user } } = await supabase.auth.getUser()

  // Profile being viewed + viewer's own data (for sidebar/right panel) fetched in parallel
  // Visitors may read the public card only (name, headline, bio, links); select('*') would be refused
  const profileQuery = user
    ? supabase.from('user_profiles').select(SIGNED_IN_PROFILE_COLUMNS).eq('username', username).maybeSingle()
    : supabase.from('user_profiles').select(PUBLIC_PROFILE_COLUMNS).eq('username', username).maybeSingle()
  const [profileRes, viewerProfileRes, viewerBioRes] = await Promise.all([
    profileQuery,
    user ? supabase.from('user_profiles').select('username, avatar_url, first_name, headline, role').eq('id', user.id).maybeSingle() : Promise.resolve({ data: null }),
    user ? supabase.from('user_bio').select('values_principles, skills, interests, goals, places_traveling, personality_details').eq('user_id', user.id).maybeSingle() : Promise.resolve({ data: null }),
  ])

  const found = profileRes.data
  // With each person's own eyes, a visitor gets no row of someone who shares nothing with Anyone: say so, not 404
  if (!found && !user && SECTION_VISIBILITY) {
    return (
      <div className="v4-page v4-page--wide pfr">
        <div className="pfr-locked">
          <Icon name="lock" size={20} />
          <span>This profile is for members.</span>
          <div className="pfr-locked__acts">
            <Button href="/auth/login?mode=register">Create account</Button>
            <Button variant="secondary" href="/auth/login">Sign in</Button>
          </div>
        </div>
      </div>
    )
  }
  if (!found) notFound()
  // City, country and kinds of people: joining members and up, and yourself (decision #71)
  const [subjectDetails, viewerDetails] = user
    ? await Promise.all([profileDetailsOf(supabase, found.id), profileDetailsOf(supabase, user.id)])
    : [null, null]
  let profile = { ...found, ...subjectDetails } as Record<string, any> & { id: string }
  const viewerRole = (viewerProfileRes.data)?.role ?? 'explorer'

  // Each person's own eyes (SECTION_VISIBILITY): the database returns only the sections this reader may see, visitors
  // included (a section set to Anyone). Null when the switch is off or the migration isn't applied: as before.
  const sections = SECTION_VISIBILITY ? (await loadProfileSections(supabase, [found.id]))?.[0] ?? null : null
  let shown: SectionKey[] | null = null
  let sectionBio: Record<string, any> | null = null
  if (sections) {
    shown = sections.shown
    const { id: _id, shown: _shown, values_principles, what_creating, skills, interests, personality_details, archetypes, goals, places_traveling, ...card } = sections
    profile = { ...profile, ...card }
    sectionBio = { user_id: found.id, values_principles, what_creating, skills, interests, personality_details, archetypes, goals, places_traveling }
  }

  // The rest of the profile is for people who have signed up (with the eyes: whatever the database returns)
  const none = Promise.resolve({ data: null })
  const [bioRes, offersRes, requestsRes, growthRes, gaps] = await Promise.all([
    sections ? Promise.resolve({ data: sectionBio }) : user ? supabase.from('user_bio').select('*').eq('user_id', profile.id).maybeSingle() : none,
    // What people offer is public (decision #71)
    supabase.from('user_offers').select('*').eq('user_id', profile.id).eq('is_active', true),
    user || sections ? supabase.from('user_requests').select('*').eq('user_id', profile.id).eq('is_active', true) : none,
    // Returned only to the people this person chose (the database checks)
    supabase.from('user_growth').select('fears, traumas, visibility').eq('user_id', profile.id).maybeSingle(),
    // What the portal doesn't know about them: the team sees it, and each person their own (modules/gaps)
    user ? loadOpenGaps(supabase) : Promise.resolve([]),
  ])

  // Compute match score between viewer and profile being viewed.
  // Merge city/country from each user_profile so the match function can score location proximity.
  const isOwn = user?.id === profile.id
  const viewerBioWithLoc = viewerBioRes.data && viewerProfileRes.data
    ? { ...viewerBioRes.data, city: viewerDetails?.city, country: viewerDetails?.country }
    : viewerBioRes.data
  const subjectBioWithLoc = bioRes.data
    ? { ...bioRes.data, city: (profile as any).city, country: (profile as any).country }
    : null
  const match = (!isOwn && user && viewerBioWithLoc && subjectBioWithLoc)
    ? computeMatch(viewerBioWithLoc as any, subjectBioWithLoc as any)
    : null

  // The v4 look lists this person's circles beside the profile (read forgivingly: visitors may not see them)
  let circles: { slug: string; lead: boolean }[] = []
  const [unitsRes, leadRes] = await Promise.all([
    supabase.from('org_unit_members').select('role, org_units(kind, circle)').eq('user_id', profile.id),
    supabase.rpc('public_circle_directory'),
  ])
  const out = new Map<string, boolean>()
  for (const r of (leadRes.error ? [] : leadRes.data ?? [])) {
    if (r.id === profile.id && r.role === 'circle_lead') for (const c of (r.lead_circles ?? []) as string[]) out.set(c, true)
  }
  for (const r of (unitsRes.error ? [] : unitsRes.data ?? [])) {
    const u = Array.isArray(r.org_units) ? r.org_units[0] : r.org_units
    if (u?.circle && !out.get(u.circle)) out.set(u.circle, u.kind === 'circle' && r.role === 'lead')
  }
  circles = [...out].map(([slug, lead]) => ({ slug, lead }))

  // Your own profile's "Still to add" counts the hosting questions too (only you read your answers here)
  const hosting = isOwn && HOSTING_QUESTIONS ? await loadHostingFacts(supabase, profile.id) : null
  // "Stayed at <community>: Mar–May 2026" (member tiers; the database says who may see it)
  const stayed = user ? await loadStayedLine(supabase, profile.id) : null
  // The badges they chose to share (M08)
  const badges = user ? await loadProfileBadges(supabase, profile.id) : []
  // Your own profile says who sees each tab
  const visibility: Visibility | null = isOwn && sections ? await loadMyVisibility(supabase, profile.id, (growthRes.data)?.visibility) : null

  return (<>
    {gaps.some(g => g.profile_id === profile.id) && <div className="gap-profile"><GapBadges gaps={gaps} profileId={profile.id} own={isOwn} /></div>}
    <UserProfileClient
      profile={profile as any} bio={(bioRes.data ?? null) as BioData | null} offers={offersRes.data ?? []} requests={requestsRes.data ?? []}
      isOwn={isOwn} signedIn={!!user} fullProfile={isOwn || (!!user && isJoiningOrAbove(viewerRole))} growth={growthRes.data ?? null} match={match} circles={circles} hosting={hosting}
      shown={shown} visibility={visibility} stayed={stayed} badges={badges}
    />
  </>)
}
