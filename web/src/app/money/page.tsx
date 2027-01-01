import type { SupabaseClient } from '@supabase/supabase-js'
import { redirect } from 'next/navigation'
import { EmptyState, PageHeader } from '@/core/components/v4'
import { isAdmin } from '@/core/lib/roles'
import { createClient } from '@/core/lib/supabase/server'
import MoneyPage from '@/modules/money/MoneyPage'
import { readMoney } from '@/modules/money/lib'
import { readBoard } from '@/modules/money/who'
import { wiseOn } from '@/modules/m20-stays/wise/server'

export const metadata = { title: 'Money' }
export const dynamic = 'force-dynamic'

/** Money in and out each month, and what is known for the months ahead (admins only; the database checks it too) */
export default async function Page() {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) redirect('/auth/login?next=/money')
  const [{ data: me }, { data, error }, { data: wise }] = await Promise.all([supabase.from('user_profiles').select('role').eq('id', user.id).maybeSingle(), (supabase as unknown as SupabaseClient).rpc('money_now'), (supabase as unknown as SupabaseClient).rpc('wise_board')])
  if (!isAdmin(me?.role ?? '')) redirect('/dashboard')
  const money = error ? null : readMoney(data)
  if (!money) {
    return (
      <div className="v4-page">
        <PageHeader title="Money" />
        <EmptyState icon="coins" title="The numbers can’t be read right now" text="Try again in a minute. If this page is new here, its database file still has to be run." />
      </div>
    )
  }
  return <MoneyPage money={money} board={readBoard(wise)} connected={wiseOn()} />
}
