import { notFound, redirect } from 'next/navigation'
import { createServiceClient } from '@/core/lib/supabase/service'
import { moduleOn } from '@/core/lib/modules'
import { adminUser, readMessages, type WhatsAppMessage } from '@/modules/whatsapp/messages'
import WhatsAppInbox from '@/modules/whatsapp/WhatsAppInbox'

export const dynamic = 'force-dynamic'

/** Admin › WhatsApp: every message the community's WhatsApp number receives, as it arrives (admins only) */
export default async function AdminWhatsAppPage() {
  if (!moduleOn('whatsapp')) notFound()
  const who = await adminUser()
  if (who === 'signed-out') redirect('/auth/login')
  if (!who) redirect('/dashboard')

  let initial: WhatsAppMessage[] = []
  let error = ''
  try { initial = await readMessages(createServiceClient()) } catch (e) { error = e instanceof Error ? e.message : 'Could not read the messages.' }
  return <WhatsAppInbox initial={initial} initialError={error} />
}
