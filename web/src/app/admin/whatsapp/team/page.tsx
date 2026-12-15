import { notFound, redirect } from 'next/navigation'
import { moduleOn } from '@/core/lib/modules'
import { adminUser } from '@/modules/whatsapp/messages'
import TeamAdmin from '@/modules/whatsapp/team/TeamAdmin'

export const dynamic = 'force-dynamic'

/** Admin › WhatsApp › Team: morning task lists and questions to the team on WhatsApp, and what their replies changed */
export default async function AdminWhatsAppTeamPage() {
  if (!moduleOn('whatsapp')) notFound()
  const who = await adminUser()
  if (who === 'signed-out') redirect('/auth/login')
  if (!who) redirect('/dashboard')
  return <TeamAdmin />
}
