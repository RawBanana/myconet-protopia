import { notFound, redirect } from 'next/navigation'
import { createClient } from '@/core/lib/supabase/server'
import { fetchCircleDirectory } from '@/core/lib/ops-permissions'
import InitiativeClient from '@/modules/m07-ops/InitiativeClient'
import { loadInitiatives } from '@/modules/m07-ops/lib/initiatives-data'
import { loadTaskOptions } from '@/modules/m07-ops/lib/task-options'
import type { Deliverable, Project } from '@/modules/m07-ops/types'

/** A project's page: the layer above tasks (LEXICON.md › project) */
export default async function InitiativePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) redirect('/auth/login')

  const [data, profile, projects, tasks, options, circleDirectory] = await Promise.all([
    loadInitiatives(supabase),
    supabase.from('user_profiles').select('role, lead_circles').eq('id', user.id).maybeSingle(),
    supabase.from('projects')
      .select('id, title, description, status, open_for_collaborators, circle, team_id, deadline, created_at, created_by, lead_user_id, people, tags')
      .eq('is_chores', false),
    supabase.from('deliverables')
      .select('id, project_id, title, assignee_id, assignee_name, people, team_id, created_by, priority, due_date, due_time, circle, needs_review, status, progress, notes, source, source_meeting_id, source_item, tags, repeats, created_at'),
    loadTaskOptions(supabase),
    fetchCircleDirectory(supabase),
  ])
  const initiative = data?.initiatives.find(i => i.id === id)
  if (!data || !initiative) notFound()

  return (
    <InitiativeClient
      initiative={initiative}
      initiatives={data.initiatives}
      projects={(projects.data ?? []).map((p): Project => ({ ...p, initiative_id: data.ofTask[p.id] ?? null }))}
      tasks={(tasks.data ?? []).map((t): Deliverable => ({ ...t, initiative_id: data.ofOwn[t.id] ?? null }))}
      {...options}
      circleDirectory={circleDirectory}
      userId={user.id}
      userRole={profile.data?.role ?? 'explorer'}
      leadCircles={profile.data?.lead_circles ?? []}
    />
  )
}
