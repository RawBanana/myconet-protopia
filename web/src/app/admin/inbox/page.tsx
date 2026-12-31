import { notFound, redirect } from 'next/navigation'
import type { SupabaseClient } from '@supabase/supabase-js'
import { createServiceClient } from '@/core/lib/supabase/service'
import { moduleOn } from '@/core/lib/modules'
import { adminUser, readMessages, type WhatsAppMessage } from '@/modules/whatsapp/messages'
import { canSend, inboxAddress, readEmails, type EmailMessage } from '@/modules/inbox/email'
import { readBookings, type InboxBooking } from '@/modules/inbox/bookings'
import { canSendInstagram, instagramOn, readInstagram, type IgContact, type IgMessage } from '@/modules/inbox/instagram'
import { inboxOn } from '@/modules/inbox/gate'
import { readPeople } from '@/modules/inbox/people'
import { readChatItems } from '@/modules/inbox/chat'
import { readContacts } from '@/modules/whatsapp/contacts'
import { readQuestions } from '@/modules/whatsapp/ai/store'
import { STAYS_ON } from '@/modules/m20-stays/lib/config'
import Inbox from '@/modules/inbox/Inbox'

export const dynamic = 'force-dynamic'

/**
 * Admin › Inbox: WhatsApp, email, Instagram DMs, portal booking requests and chat messages that need someone in one list, each marked with where it came from, as they
 * arrive (admins only). Was Admin › WhatsApp (Roux, 21 Dec 2026).
 */
export default async function AdminInboxPage({ searchParams }: { searchParams: Promise<{ open?: string }> }) {
  if (!inboxOn()) notFound()
  const who = await adminUser()
  if (who === 'signed-out') redirect('/auth/login')
  if (!who) redirect('/dashboard')

  const { open } = await searchParams
  const db = createServiceClient() as unknown as SupabaseClient
  const whatsapp = moduleOn('whatsapp')
  const email = inboxAddress()
  const errors: string[] = []
  const instagram = instagramOn()
  // Contacts, the AI's open questions and who's who come with the page, so nothing moves when they'd arrive later
  const [messages, emails, ig, bookings, cl, ai, people, chat] = await Promise.all([
    whatsapp ? readMessages(db).catch((e: Error) => { errors.push(e.message || 'Could not read WhatsApp.'); return [] as WhatsAppMessage[] }) : [],
    email ? readEmails(db).catch((e: Error) => { errors.push(e.message || 'Could not read emails.'); return [] as EmailMessage[] }) : [],
    instagram ? readInstagram(db).catch((e: Error) => { errors.push(e.message || 'Could not read Instagram.'); return { messages: [] as IgMessage[], contacts: [] as IgContact[] } }) : { messages: [] as IgMessage[], contacts: [] as IgContact[] },
    STAYS_ON ? readBookings(db) : ([] as InboxBooking[]),
    whatsapp ? readContacts(db).catch(() => null) : null,
    whatsapp ? readQuestions(db, 'open', 1).catch(() => null) : null,
    STAYS_ON ? readPeople() : [],
    readChatItems(),
  ])
  return (
    <Inbox initial={messages} initialEmails={emails} initialBookings={bookings} initialError={errors.join(' ')}
      initialInstagram={ig.messages} initialIgContacts={ig.contacts}
      initialContacts={cl ? cl.contacts : undefined} initialLabels={cl ? cl.labels : undefined} initialAiOpen={ai?.open ?? 0} people={people} initialChat={chat} initialOpen={open && /^(wa|em|ig):./.test(open) ? open : null}
      whatsapp={whatsapp} email={email} canSendEmail={canSend()} instagram={instagram} canSendInstagram={canSendInstagram()} bookingsOn={STAYS_ON} />
  )
}
