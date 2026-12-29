import { redirect } from 'next/navigation'
import type { SupabaseClient } from '@supabase/supabase-js'
import { moduleOn } from '@/core/lib/modules'
import { createClient } from '@/core/lib/supabase/server'
import { todayKey } from '@/modules/m20-stays/lib/show'
import { stayAccess } from '@/modules/m20-stays/lib/server'
import { readCaptures, readGapPeople, readGaps, readGapSettings, readPeople, readQuestions, type Gap, type GapPerson, type GapSettings } from '@/modules/gaps/store'
import GapsPage from '@/modules/gaps/GapsPage'

export const dynamic = 'force-dynamic'

/** Data gaps: everything the portal doesn't know yet, to fill in here or to ask the team on WhatsApp. Admins and the hospitality lead */
export default async function DataGaps({ searchParams }: { searchParams: Promise<{ show?: string }> }) {
  const here = (await searchParams).show === 'here'
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) redirect('/auth/login?next=/data-gaps')
  const db = supabase as unknown as SupabaseClient
  let gaps: Gap[] = [], settings: GapSettings | null = null, people: GapPerson[] = [], error = ''
  const [access, captures, read, questions, everyone] = await Promise.all([
    stayAccess(supabase, user.id),
    readCaptures(db),
    Promise.all([readGaps(db), readGapSettings(db), readGapPeople(db)]).catch((e: unknown) => (e instanceof Error ? e.message : 'Could not read the list.')),
    readQuestions(db), readPeople(db),
  ])
  if (!access.admin && !access.host) redirect('/dashboard')
  if (typeof read === 'string') error = read
  else [gaps, settings, people] = read
  return <GapsPage gaps={gaps} settings={settings} people={people} everyone={everyone} questions={questions} captures={access.admin ? captures : []} today={todayKey()} admin={access.admin} here={here} guests={access.admin && moduleOn('whatsapp')} initialError={error} />
}
