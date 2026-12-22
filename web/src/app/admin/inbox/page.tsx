import { notFound, redirect } from 'next/navigation'
import type { SupabaseClient } from '@supabase/supabase-js'
import { createServiceClient } from '@/core/lib/supabase/service'
import { moduleOn } from '@/core/lib/modules'
import { adminUser, readMessages, type WhatsAppMessage } from '@/modules/whatsapp/messages'
import { canSend, inboxAddress, readEmails, type EmailMessage } from '@/modules/inbox/email'
import { readBookings, type InboxBooking } from '@/modules/inbox/bookings'
import { inboxOn } from '@/modules/inbox/gate'
import { STAYS_ON } from '@/modules/m20-stays/lib/config'
import Inbox from '@/modules/inbox/Inbox'

export const dynamic = 'force-dynamic'

/**
 * Admin › Inbox: WhatsApp, email and portal booking requests in one list, each marked with where it came from, as they
 * arrive (admins only). Was Admin › WhatsApp (Roux, 21 Dec 2026).
 */
export default async function AdminInboxPage() {
  if (!inboxOn()) notFound()
  const who = await adminUser()
  if (who === 'signed-out') redirect('/auth/login')
  if (!who) redirect('/dashboard')

  const db = createServiceClient() as unknown as SupabaseClient
  const whatsapp = moduleOn('whatsapp')
  const email = inboxAddress()
  const errors: string[] = []
  const [messages, emails, bookings] = await Promise.all([
    whatsapp ? readMessages(db).catch((e: Error) => { errors.push(e.message || 'Could not read WhatsApp.'); return [] as WhatsAppMessage[] }) : [],
    email ? readEmails(db).catch((e: Error) => { errors.push(e.message || 'Could not read emails.'); return [] as EmailMessage[] }) : [],
    STAYS_ON ? readBookings(db) : ([] as InboxBooking[]),
  ])
  return (
    <Inbox initial={messages} initialEmails={emails} initialBookings={bookings} initialError={errors.join(' ')}
      whatsapp={whatsapp} email={email} canSendEmail={canSend()} bookingsOn={STAYS_ON} />
  )
}
