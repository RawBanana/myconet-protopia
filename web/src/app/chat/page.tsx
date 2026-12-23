import { notFound, redirect } from 'next/navigation'
import type { SupabaseClient } from '@supabase/supabase-js'
import { createClient } from '@/core/lib/supabase/server'
import { moduleOn } from '@/core/lib/modules'
import { EmptyState } from '@/core/components/v4'
import ChatPage from '@/modules/chat/ChatPage'
import type { ChatHome, Message } from '@/modules/chat/lib'
import { chatError } from '@/modules/chat/server'

export const dynamic = 'force-dynamic'

/** The community chat. The database decides which topics each person is in (chat_home) and gives nobody any other */
export default async function Chat({ searchParams }: { searchParams: Promise<{ t?: string }> }) {
  if (!moduleOn('chat')) notFound()
  const { t } = await searchParams
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) redirect(`/auth/login?next=${encodeURIComponent(t ? `/chat?t=${t}` : '/chat')}`)
  const db = supabase as unknown as SupabaseClient
  const { data, error } = await db.rpc('chat_home')
  if (error) return <div className="v4-page"><p role="alert">{chatError(error)}</p></div>
  const home = data as ChatHome
  if (!home.access.length) {
    return <div className="v4-page"><EmptyState icon="chat" title="The chat opens when you join" text="Everyone who has joined, or has a stay coming, talks here." action={{ label: 'Start joining', href: '/join' }} /></div>
  }
  const topic = home.topics.find(x => x.slug === t)
  const { data: first } = topic ? await db.rpc('chat_history', { p_topic: topic.id }) : { data: null }
  return <ChatPage first={home} opened={t ?? null} messages={(first ?? null) as Message[] | null} />
}
