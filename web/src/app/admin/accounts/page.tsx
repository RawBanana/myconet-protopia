import { redirect } from 'next/navigation'
import type { SupabaseClient } from '@supabase/supabase-js'
import { createClient } from '@/core/lib/supabase/server'
import { EmptyState, PageHeader } from '@/core/components/v4'
import AccountsPage from '@/modules/accounts/AccountsPage'
import type { Board } from '@/modules/accounts/accounts'
import { peopleAccess } from '@/modules/people/board-server'
import { PeopleTabs } from '@/modules/people/PeopleTabs'

export const metadata = { title: 'Accounts and logins' }
export const dynamic = 'force-dynamic'

/** Every account the community has with others, and who holds what. The database decides who sees which (accounts_board) */
export default async function AccountsRoute({ searchParams }: { searchParams: Promise<{ open?: string }> }) {
  const supabase = await createClient()
  const [{ data: { user } }, { open }] = await Promise.all([supabase.auth.getUser(), searchParams])
  if (!user) redirect(`/auth/login?next=${encodeURIComponent(open ? `/admin/accounts?open=${open}` : '/admin/accounts')}`)
  const [{ data, error }, access] = await Promise.all([(supabase as unknown as SupabaseClient).rpc('accounts_board'), peopleAccess(supabase, user.id)])
  const tabs = access?.host ? <PeopleTabs on="accounts" /> : null
  if (error || !data) {
    return (
      <div className="v4-page">
        <PageHeader title="Accounts and logins" />
        {tabs}
        <EmptyState icon="key" title={error ? 'This couldn’t be read just now' : 'For the people who look after the accounts'}
          text={error ? 'Reload to try again.' : 'An admin can let you in, under Who can see this.'} />
      </div>
    )
  }
  return <AccountsPage board={data as Board} tabs={tabs} openId={open ?? null} />
}
