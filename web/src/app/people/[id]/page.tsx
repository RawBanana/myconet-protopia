import { notFound, redirect } from 'next/navigation'
import { createClient } from '@/core/lib/supabase/server'
import { peopleAccess } from '@/modules/people/board-server'
import { loadPerson } from '@/modules/people/person-server'
import PersonPage from '@/modules/people/PersonPage'

export const dynamic = 'force-dynamic'

/** One person for the team. Anyone else who has the link gets that person's profile, as members see it */
export default async function Person({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) redirect(`/auth/login?next=${encodeURIComponent(`/people/${id}`)}`)
  const access = await peopleAccess(supabase, user.id)
  if (!access?.host) {
    const { data } = /^[0-9a-f-]{36}$/i.test(id) ? await supabase.from('user_profiles').select('username').eq('id', id).maybeSingle() : { data: null }
    if (data?.username) redirect(`/u/${data.username}`)
    notFound()
  }
  const r = await loadPerson(supabase, access, id)
  if (!r) notFound()
  return <PersonPage r={r} />
}
