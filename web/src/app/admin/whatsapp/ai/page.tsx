import { notFound, redirect } from 'next/navigation'
import { moduleOn } from '@/core/lib/modules'
import { adminUser } from '@/modules/whatsapp/messages'
import AiAdmin from '@/modules/whatsapp/ai/AiAdmin'

export const dynamic = 'force-dynamic'

/** Admin › WhatsApp › AI assistant: its settings, the questions people asked it, and a box to try it (admins only) */
export default async function AdminWhatsAppAiPage() {
  if (!moduleOn('whatsapp')) notFound()
  const who = await adminUser()
  if (who === 'signed-out') redirect('/auth/login')
  if (!who) redirect('/dashboard')
  return <AiAdmin />
}
