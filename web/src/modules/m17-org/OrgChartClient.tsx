'use client'

import { useServerState } from '@/core/lib/use-server-state'
import { useEffect, useState } from 'react'
import { type JoinRequest } from './JoinRequests'
import { createClient } from '@/core/lib/supabase/client'
import { useCircles, usePatchCircle } from '@/core/components/CirclesProvider'
import { isMissingIconColumn, type CircleSlug } from '@/core/lib/circles'
import { isAdmin } from '@/core/lib/roles'
import type { CircleDirectory } from '@/core/lib/ops-permissions'
import type { OrgMember, OrgPerson, OrgUnit } from './types'
import { canLeadCircle, MEMBER_SELECT, toMember } from './lib/org'
import { UnitEditModal, type UnitDraft } from './UnitEditModal'
import CirclesV4, { type CircleProject } from './CirclesV4'
import type { CircleExtras } from './lib/circle-extras'

export default function OrgChartClient({
  initialUnits, initialMembers, directory, people, userId, role, leadCircles, meetingCounts, pmCounts, joinRequests = [], teamProjects = [], projects = [], extras,
}: {
  initialUnits: OrgUnit[]
  initialMembers: OrgMember[]
  directory: CircleDirectory
  /** Everyone, for the member picker — only loaded for people who can edit something. */
  people: OrgPerson[]
  userId: string | null
  role: string
  leadCircles: string[]
  /** Meetings per circle this person can read; null when Meetings is off or signed out */
  meetingCounts?: Record<string, number> | null
  /** Open project-manager suggestions per circle this person decides */
  pmCounts?: Record<string, number>
  /** Open requests to join a circle, for its leads and admins (v4.35.0) */
  joinRequests?: JoinRequest[]
  /** Open projects that belong to a team (v4.37.0), listed on the team's card */
  teamProjects?: { id: string; title: string; team_id: string }[]
  /** Open projects with their circle, for each circle's page in the v4 look */
  projects?: CircleProject[]
  /** Photos, open tasks, meetings and guides for the v4 look (v4.63.0) */
  extras?: CircleExtras
}) {
  const circles = useCircles()
  const patchCircle = usePatchCircle()
  const supabase = createClient()
  const [units, setUnits] = useServerState(initialUnits)
  const [members, setMembers] = useServerState(initialMembers)
  const [requests, setRequests] = useServerState(joinRequests)
  const [editing, setEditing] = useState<{ unit: OrgUnit | null; circle: CircleSlug } | null>(null)
  const [toast, setToast] = useState<string | null>(null)

  useEffect(() => {
    if (!toast) return
    const t = setTimeout(() => setToast(null), 3000)
    return () => clearTimeout(t)
  }, [toast])

  const circleUnit = (c: CircleSlug) => units.find(u => u.kind === 'circle' && u.circle === c)
  const teamsOf = (c: CircleSlug) => units.filter(u => u.kind === 'team' && u.circle === c).sort((a, b) => a.sort_order - b.sort_order || a.name.localeCompare(b.name))
  const membersOf = (unitId: string) => members
    .filter(m => m.unit_id === unitId)
    .sort((a, b) => (a.role === b.role ? (a.person?.name ?? '').localeCompare(b.person?.name ?? '') : a.role === 'lead' ? -1 : 1))

  async function saveUnit(draft: UnitDraft): Promise<string | null> {
    if (!editing || !userId) return 'Sign in to edit.'
    let unit = editing.unit
    if (unit) {
      const { data, error } = await supabase.from('org_units').update({ name: draft.name, description: draft.description }).eq('id', unit.id).select('id, kind, circle, name, description, sort_order')
      if (error) return error.message
      if (!data?.length) return 'You can’t edit this. Circle leads edit their circle and its subcircles; subcircle leads edit their subcircle.'
      unit = data[0] as OrgUnit
    } else {
      const nextOrder = Math.max(0, ...teamsOf(editing.circle).map(t => t.sort_order)) + 1
      const { data, error } = await supabase.from('org_units')
        .insert({ kind: 'team', circle: editing.circle, name: draft.name, description: draft.description, sort_order: nextOrder, created_by: userId })
        .select('id, kind, circle, name, description, sort_order').single()
      if (error) return error.code === '42501' ? 'Only admins and this circle’s leads can add subcircles.' : error.message
      unit = data as OrgUnit
    }
    const saved = unit

    // The circle's seal (admins): saved on `circles`, and skipped quietly where the column isn't there yet
    if (saved.kind === 'circle' && draft.icon !== undefined) {
      const { data, error } = await supabase.from('circles').update({ icon: draft.icon }).eq('slug', saved.circle).select('slug')
      if (error && !isMissingIconColumn(error)) return error.message
      if (!error && !data?.length) return 'Only admins can change a circle’s seal.'
      if (!error) patchCircle(saved.circle, { icon: draft.icon })
    }

    // Members: remove the dropped ones first, then upsert the rest
    const before = members.filter(m => m.unit_id === saved.id)
    const removed = before.filter(m => !draft.members.some(d => d.user_id === m.user_id)).map(m => m.user_id)
    if (removed.length) {
      const { error } = await supabase.from('org_unit_members').delete().eq('unit_id', saved.id).in('user_id', removed)
      if (error) return error.message
    }
    if (draft.members.length) {
      const { error } = await supabase.from('org_unit_members')
        .upsert(draft.members.map(d => ({ unit_id: saved.id, ...d })), { onConflict: 'unit_id,user_id' })
      if (error) return error.message
    }
    const { data: fresh } = await supabase.from('org_unit_members').select(MEMBER_SELECT).eq('unit_id', saved.id)

    setUnits(list => (list.some(u => u.id === saved.id) ? list.map(u => (u.id === saved.id ? saved : u)) : [...list, saved]))
    setMembers(list => [...list.filter(m => m.unit_id !== saved.id), ...(fresh ?? []).map(toMember)])
    setEditing(null)
    setToast(editing.unit ? 'Saved' : 'Subcircle created')
    return null
  }

  async function deleteUnit(): Promise<string | null> {
    const unit = editing?.unit
    if (!unit) return null
    const { data, error } = await supabase.from('org_units').delete().eq('id', unit.id).select('id')
    if (error) return error.message
    if (!data?.length) return 'Only admins and this circle’s leads can delete subcircles.'
    setUnits(list => list.filter(u => u.id !== unit.id))
    setMembers(list => list.filter(m => m.unit_id !== unit.id))
    setEditing(null)
    setToast('Subcircle deleted')
    return null
  }

  const modals = (
    <>
      {editing && (
        <UnitEditModal
          unit={editing.unit}
          circle={editing.circle}
          members={editing.unit ? membersOf(editing.unit.id) : []}
          people={people}
          canDelete={canLeadCircle(editing.circle, role, leadCircles)}
          canEditSeal={isAdmin(role)}
          onClose={() => setEditing(null)}
          onSave={saveUnit}
          onDelete={deleteUnit}
        />
      )}
      {toast && (
        <div role="status" style={{
          position: 'fixed', bottom: 20, left: '50%', transform: 'translateX(-50%)', zIndex: 10000,
          background: 'var(--ink)', color: 'var(--surface)', fontSize: 13, fontWeight: 600,
          padding: '10px 18px', borderRadius: 10, boxShadow: '0 8px 24px rgba(0,0,0,0.2)',
        }}>
          {toast}
        </div>
      )}
    </>
  )

  // The v4 look: circle cards and a page per circle (Sonia's prototype)
  return (
    <>
      <CirclesV4
        units={units} members={members} directory={directory} people={people} userId={userId} role={role}
        leadCircles={leadCircles} meetingCounts={meetingCounts} pmCounts={pmCounts} requests={requests}
        teamProjects={teamProjects} projects={projects} extras={extras}
        onEdit={(unit, circle) => setEditing({ unit, circle })}
        onMemberAdded={(m, label) => { setMembers(prev => [...prev, m]); setToast(`${m.person?.name ?? 'They'} joined ${label}`) }}
        onDecided={(id, approved) => {
          const r = requests.find(x => x.id === id)
          setRequests(prev => prev.filter(x => x.id !== id))
          const cu = r ? circleUnit(r.circle) : undefined
          if (approved && r && cu) {
            setMembers(prev => [...prev, { unit_id: cu.id, user_id: r.user_id, role: 'member', title: null, person: people.find(p => p.id === r.user_id) ?? { id: r.user_id, name: r.name, username: null } }])
            setToast(`${r.name} joined ${circles.meta(r.circle).label}`)
          }
        }}
      />
      {modals}
    </>
  )
}
