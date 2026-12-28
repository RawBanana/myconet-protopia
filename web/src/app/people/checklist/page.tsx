import { redirect } from 'next/navigation'
import type { SupabaseClient } from '@supabase/supabase-js'
import { EmptyState } from '@/core/components/v4'
import { createClient } from '@/core/lib/supabase/server'
import { peopleAccess } from '@/modules/people/board-server'
import { loadSteps } from '@/modules/guest-steps/lib'
import StepsPage from '@/modules/guest-steps/StepsPage'

export const dynamic = 'force-dynamic'

/** The standard guest checklist, for the hosting team */
export default async function GuestChecklistPage() {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) redirect('/auth/login?next=%2Fpeople%2Fchecklist')
  const [access, steps, people] = await Promise.all([
    peopleAccess(supabase, user.id), loadSteps(supabase), (supabase as unknown as SupabaseClient).rpc('handover_people'),
  ])
  if (!access?.host) redirect('/people')
  if (!steps) return <div className="v4-page"><EmptyState title="The guest checklist isn’t switched on yet" icon="tasks" /></div>
  return <StepsPage initial={steps} people={(people.data ?? []) as { id: string; name: string }[]} admin={access.admin} />
}
