import { notFound, redirect } from 'next/navigation'
import { createClient } from '@/core/lib/supabase/server'
import { todayKey } from '@/modules/m20-stays/lib/show'
import { loadLinkOf } from '@/modules/growth/server'
import { peopleAccess } from '@/modules/people/board-server'
import LeadPage from '@/modules/people/LeadPage'
import { leadHref } from '@/modules/people/leads'
import { loadLead, loadTimeline } from '@/modules/people/leads-server'
import { loadPerson } from '@/modules/people/person-server'
import PersonPage from '@/modules/people/PersonPage'

export const dynamic = 'force-dynamic'

/**
 * One person for the team, with their timeline. The id is their account, `s-` and their place on a stay, or `l-` and their
 * lead when they only got in touch. Anyone else who has the link gets that person's profile, as members see it
 */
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

  const uuid = id.replace(/^[ls]-/, '')
  if (!/^[0-9a-f]{8}-[0-9a-f-]{27}$/i.test(uuid)) notFound()
  if (id.startsWith('l-')) {
    if (!access.admin) notFound()
    const [found, timeline, link] = await Promise.all([loadLead(supabase, uuid), loadTimeline(supabase, { lead: uuid }), loadLinkOf(supabase, uuid)])
    if (!found) notFound()
    const { lead, same } = found
    // They made an account or got a stay since: one page per person
    if (lead.profile_id || lead.person_id) redirect(leadHref(lead))
    return <LeadPage lead={lead} same={same} timeline={timeline} today={todayKey()} link={link} />
  }

  const [r, timeline] = await Promise.all([loadPerson(supabase, access, id), loadTimeline(supabase, id.startsWith('s-') ? { person: uuid } : { profile: uuid })])
  // Only admins get a lead's id. Without it, or when it can't be read, the rest of their page still shows
  const [found, link] = timeline?.lead_id ? await Promise.all([loadLead(supabase, timeline.lead_id).catch(() => null), loadLinkOf(supabase, timeline.lead_id)]) : [null, null]
  const { lead, same } = found ?? { lead: null, same: [] }
  if (r) return <PersonPage r={r} timeline={timeline} lead={lead} same={same} link={link} />
  // Not on Who's who (another of their stays carries their row): what the lead knows still shows
  if (!lead) notFound()
  return <LeadPage lead={lead} same={same} timeline={timeline} today={todayKey()} link={link} />
}
