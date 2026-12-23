import { notFound, redirect } from 'next/navigation'
import type { SupabaseClient } from '@supabase/supabase-js'
import { createServiceClient } from '@/core/lib/supabase/service'
import { moduleOn } from '@/core/lib/modules'
import { adminUser, readMessages, type WhatsAppMessage } from '@/modules/whatsapp/messages'
import { canSend, inboxAddress, readEmails, type EmailMessage } from '@/modules/inbox/email'
import { readBookings, type InboxBooking } from '@/modules/inbox/bookings'
import { canSendInstagram, instagramOn, readInstagram, type IgContact, type IgMessage } from '@/modules/inbox/instagram'
import { inboxOn } from '@/modules/inbox/gate'
import { STAYS_ON } from '@/modules/m20-stays/lib/config'
import Inbox from '@/modules/inbox/Inbox'

export const dynamic = 'force-dynamic'

/**
 * Admin › Inbox: WhatsApp, email, Instagram DMs and portal booking requests in one list, each marked with where it came from, as they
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
  const instagram = instagramOn()
  const [messages, emails, ig, bookings] = await Promise.all([
    whatsapp ? readMessages(db).catch((e: Error) => { errors.push(e.message || 'Could not read WhatsApp.'); return [] as WhatsAppMessage[] }) : [],
    email ? readEmails(db).catch((e: Error) => { errors.push(e.message || 'Could not read emails.'); return [] as EmailMessage[] }) : [],
    instagram ? readInstagram(db).catch((e: Error) => { errors.push(e.message || 'Could not read Instagram.'); return { messages: [] as IgMessage[], contacts: [] as IgContact[] } }) : { messages: [] as IgMessage[], contacts: [] as IgContact[] },
    STAYS_ON ? readBookings(db) : ([] as InboxBooking[]),
  ])
  return (
    <Inbox initial={messages} initialEmails={emails} initialBookings={bookings} initialError={errors.join(' ')}
      initialInstagram={ig.messages} initialIgContacts={ig.contacts}
      whatsapp={whatsapp} email={email} canSendEmail={canSend()} instagram={instagram} canSendInstagram={canSendInstagram()} bookingsOn={STAYS_ON} />
  )
}
