import { notFound, redirect } from 'next/navigation'
import type { SupabaseClient } from '@supabase/supabase-js'
import { createClient } from '@/core/lib/supabase/server'
import { moduleOn } from '@/core/lib/modules'
import { EmptyState, PageHeader } from '@/core/components/v4'
import ShoppingPage from '@/modules/shopping/ShoppingPage'
import type { Board } from '@/modules/shopping/ops'

export const dynamic = 'force-dynamic'

/** Shopping: what we need, when it's bought or delivered, and what it costs. The database decides who sees prices */
export default async function Shopping() {
  if (!moduleOn('shopping')) notFound()
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) redirect('/auth/login?next=/shopping')
  const { data, error } = await (supabase as unknown as SupabaseClient).rpc('supply_board')
  if (error || !data) {
    return (
      <div className="v4-page">
        <PageHeader title="Shopping" />
        <EmptyState icon="cart" title={error ? 'The list can’t be read right now' : 'For people who are here'} text={error ? (error.code === 'PGRST202' ? 'It needs a database change that hasn’t been applied yet (instance/migrations/20270304900000_protopia_supply.sql).' : error.message) : 'Once you’ve joined or arrived, you can add what’s needed here.'} />
      </div>
    )
  }
  return <ShoppingPage initial={data as Board} />
}
