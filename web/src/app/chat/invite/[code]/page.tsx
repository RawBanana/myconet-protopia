import type { Metadata } from 'next'
import { notFound, redirect } from 'next/navigation'
import type { SupabaseClient } from '@supabase/supabase-js'
import { createClient } from '@/core/lib/supabase/server'
import { moduleOn } from '@/core/lib/modules'
import InvitePage, { type Invite } from '@/modules/chat/InvitePage'
import { inviteCode } from '@/modules/chat/lib'

export const dynamic = 'force-dynamic'
// The address lets people in: it stays out of search engines and of other sites' logs
export const metadata: Metadata = { robots: { index: false }, referrer: 'no-referrer' }

/** A chat group's link. Says which group it is, never who is in it (chat_invite_look) */
export default async function ChatInvite({ params }: { params: Promise<{ code: string }> }) {
  if (!moduleOn('chat')) notFound()
  const code = inviteCode((await params).code)
  const supabase = await createClient()
  const [{ data: { user } }, look] = await Promise.all([
    supabase.auth.getUser(), code ? (supabase as unknown as SupabaseClient).rpc('chat_invite_look', { p_invite: code }) : { data: null }])
  const invite = (look.data ?? null) as Invite | null
  if (user && invite?.slug) redirect(`/chat?t=${invite.slug}`)
  return <InvitePage code={code ?? ''} invite={invite} signedIn={!!user} />
}
