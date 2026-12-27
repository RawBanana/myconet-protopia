import type { SupabaseClient } from '@supabase/supabase-js'
import { redirect } from 'next/navigation'
import { EmptyState, PageHeader } from '@/core/components/v4'
import { createClient } from '@/core/lib/supabase/server'
import { pickable, teamUser } from '@/modules/year/gate'
import HandoverPage from '@/modules/ties/HandoverPage'
import type { Handover } from '@/modules/ties/ties'

export const metadata = { title: 'Hand over' }
export const dynamic = 'force-dynamic'

/** What people who leave still hold, to pass on. The team sees everyone, anyone else only their own (the database decides) */
export default async function HandoverRoute() {
  const who = await teamUser()
  if (who === 'signed-out') redirect('/auth/login?next=/handover')
  const db = who === 'not-team' ? await createClient() as unknown as SupabaseClient : who.db
  const [board, here] = await Promise.all([db.rpc('handover_board'), db.rpc('handover_people')])
  // Everyone, until 20270324900000_protopia_handover_people.sql has run
  const people = here.error ? await pickable(db) : (here.data ?? []) as { id: string; name: string }[]
  if (board.error) {
    return (
      <div className="v4-page">
        <PageHeader title="Hand over" back={{ href: '/dashboard', label: 'Today' }} />
        <EmptyState icon="handshake" title="This couldn’t be read just now" text="Reload to try again." />
      </div>
    )
  }
  return <HandoverPage board={(board.data ?? []) as Handover[]} people={people} team={who !== 'not-team'} />
}
