import { redirect } from 'next/navigation'
import type { SupabaseClient } from '@supabase/supabase-js'
import { createClient } from '@/core/lib/supabase/server'

export const dynamic = 'force-dynamic'

/** From a conversation to the person: finds who a phone, email or Instagram account belongs to and opens their page. Admins only (the database decides) */
export default async function OpenLead({ searchParams }: { searchParams: Promise<{ phone?: string; email?: string; instagram?: string }> }) {
  const q = await searchParams
  const kind = (['phone', 'email', 'instagram'] as const).find(k => q[k])
  const { data } = kind ? await ((await createClient()) as unknown as SupabaseClient).rpc('lead_find', { p_kind: kind, p_value: q[kind] }) : { data: null }
  redirect(data ? `/people/l-${data}` : '/people/leads')
}
