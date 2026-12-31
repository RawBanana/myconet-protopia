import { redirect } from 'next/navigation'
import { EmptyState, PageHeader } from '@/core/components/v4'
import { createClient } from '@/core/lib/supabase/server'
import { peopleAccess } from '@/modules/people/board-server'
import { loadLeads } from '@/modules/people/leads-server'
import LeadsPage from '@/modules/people/LeadsPage'
import { PeopleTabs } from '@/modules/people/PeopleTabs'

export const metadata = { title: 'Leads' }
export const dynamic = 'force-dynamic'

/** People › Leads: everyone new, for admins (it shows what they wrote) */
export default async function Leads() {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) redirect('/auth/login?next=%2Fpeople%2Fleads')
  const [access, leads] = await Promise.all([peopleAccess(supabase, user.id), loadLeads(supabase)])
  if (!access?.host) redirect('/people')
  if (!access.admin) return <div className="v4-page"><PageHeader title={<span translate="no">Leads</span>} /><PeopleTabs on="leads" /><EmptyState icon="lock" title="For admins" text="Leads show what people wrote to us. Someone’s own page has the timeline of their stay." /></div>
  return <LeadsPage leads={leads} />
}
