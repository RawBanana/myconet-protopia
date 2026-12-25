import { meetingCountsByCircle } from '@/modules/m18-meetings/lib/counts'
import { suggestionCountsByCircle } from '@/modules/m07-ops/lib/pm-data'
import { createClient } from '@/core/lib/supabase/server'
import { Suspense } from 'react'
import OrgChartClient from '@/modules/m17-org/OrgChartClient'
import { fetchCircleDirectory } from '@/core/lib/ops-permissions'
import { MEMBER_SELECT, toMember, toPerson } from '@/modules/m17-org/lib/org'
import type { OrgPerson, OrgUnit } from '@/modules/m17-org/types'
import type { JoinRequest } from '@/modules/m17-org/JoinRequests'
import { isJoiningOrAbove } from '@/core/lib/roles'
import { loadCircleExtras } from '@/modules/m17-org/lib/circle-extras'

/** M17 Org chart — public; admins, circle leads and team leads edit their parts. */
export default async function OrgPage({ searchParams }: { searchParams: Promise<{ c?: string }> }) {
  const { c: openCircle } = await searchParams
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()

  let role = 'explorer'
  let leadCircles: string[] = []
  if (user) {
    const { data: profile } = await supabase.from('user_profiles').select('role, lead_circles').eq('id', user.id).maybeSingle()
    role = profile?.role ?? 'explorer'
    leadCircles = profile?.lead_circles ?? []
  }

  const decides = !!user && (role === 'admin' || role === 'circle_lead')
  // Together, not one after the other: each was its own trip to the database
  const [unitsRes, membersRes, directory, meetingCounts, allPm, requestsRes, projectsRes, teamProjectsRes] = await Promise.all([
    supabase.from('org_units').select('id, kind, circle, name, description, sort_order').order('sort_order'),
    supabase.from('org_unit_members').select(MEMBER_SELECT),
    fetchCircleDirectory(supabase),
    user ? meetingCountsByCircle(supabase) : Promise.resolve(null),
    user ? suggestionCountsByCircle(supabase) : Promise.resolve({} as Record<string, number>),
    // People asking to join a circle: the database shows each lead only their circles' requests (admins: all)
    decides ? supabase.from('circle_join_requests')
      .select('id, circle, user_id, note, created_at, person:user_profiles!circle_join_requests_user_id_fkey(id, first_name, last_name, username)')
      .eq('status', 'pending').order('created_at') : Promise.resolve({ data: [] }),
    supabase.from('projects').select('id, title, status, circle').in('status', ['pending', 'backlog', 'in_progress', 'review', 'paused']).order('title'),
    supabase.from('projects').select('id, title, team_id').not('team_id', 'is', null).in('status', ['pending', 'backlog', 'in_progress', 'review']),
  ])
  // The Project manager button only for the circles this person decides (admins: all)
  const pmCounts = Object.fromEntries(Object.entries(allPm).filter(([c]) => role === 'admin' || (role === 'circle_lead' && leadCircles.includes(c))))
  const members = (membersRes.data ?? []).map(toMember)

  // The member picker needs everyone — only for people who might edit (admins,
  // circle leads, or team leads)
  const mightEdit = role === 'admin' || role === 'circle_lead' || members.some(m => m.user_id === user?.id && m.role === 'lead')
  const joinRequests: JoinRequest[] = (requestsRes.data ?? []).map((r: any) => ({
    id: r.id, circle: r.circle, user_id: r.user_id, note: r.note, created_at: r.created_at,
    name: toPerson(Array.isArray(r.person) ? r.person[0] : r.person)?.name ?? 'Someone',
  }))

  // The v4 look also shows photos, each circle's open tasks, meetings and guides (v4.63.0)
  const peopleIds = [...new Set([...members.map(m => m.user_id), ...Object.values(directory.leads).flat().map(l => l.id), ...directory.admins.map(a => a.id)])]
  const [{ data: everyone }, extras] = await Promise.all([
    user && mightEdit ? supabase.from('user_profiles').select('id, first_name, last_name, username').order('first_name') : Promise.resolve({ data: [] }),
    loadCircleExtras(supabase, { signedIn: !!user, canReadGuides: !!user && isJoiningOrAbove(role), peopleIds, openCircle: openCircle ?? null }),
  ])
  const people = (everyone ?? []).map(toPerson).filter((p): p is OrgPerson => !!p)

  return (
    <Suspense>
    <OrgChartClient
      initialUnits={(unitsRes.data ?? []) as OrgUnit[]}
      initialMembers={members}
      directory={directory}
      people={people}
      joinRequests={joinRequests}
      projects={projectsRes.data ?? []}
      teamProjects={(teamProjectsRes.data ?? []).map(p => ({ ...p, team_id: p.team_id! }))}
      userId={user?.id ?? null}
      role={role}
      leadCircles={leadCircles}
      meetingCounts={meetingCounts}
      pmCounts={pmCounts}
      extras={extras}
    />
    </Suspense>
  )
}
