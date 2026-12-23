import { redirect } from 'next/navigation'
import type { SupabaseClient } from '@supabase/supabase-js'
import { createClient } from '@/core/lib/supabase/server'
import { stayAccess } from '@/modules/m20-stays/lib/server'
import { readGapPeople, readGaps, readGapSettings, type Gap, type GapPerson, type GapSettings } from '@/modules/gaps/store'
import GapsPage from '@/modules/gaps/GapsPage'

export const dynamic = 'force-dynamic'

/** Data gaps: everything the portal doesn't know yet, to fill in here or to ask the team on WhatsApp. Admins and the hospitality lead */
export default async function DataGaps() {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) redirect('/auth/login?next=/data-gaps')
  const db = supabase as unknown as SupabaseClient
  let gaps: Gap[] = [], settings: GapSettings | null = null, people: GapPerson[] = [], error = ''
  const [access, read] = await Promise.all([
    stayAccess(supabase, user.id),
    Promise.all([readGaps(db), readGapSettings(db), readGapPeople(db)]).catch((e: unknown) => (e instanceof Error ? e.message : 'Could not read the list.')),
  ])
  if (!access.admin && !access.host) redirect('/dashboard')
  if (typeof read === 'string') error = read
  else [gaps, settings, people] = read
  return <GapsPage gaps={gaps} settings={settings} people={people} admin={access.admin} initialError={error} />
}
