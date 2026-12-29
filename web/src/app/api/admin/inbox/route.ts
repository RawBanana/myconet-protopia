import { NextRequest, NextResponse } from 'next/server'
import { inboxAdmin } from '@/modules/inbox/gate'
import { inboxAddress, readEmails } from '@/modules/inbox/email'
import { readChatItems } from '@/modules/inbox/chat'
import { readBookings } from '@/modules/inbox/bookings'
import { instagramOn, readInstagram } from '@/modules/inbox/instagram'
import { STAYS_ON } from '@/modules/m20-stays/lib/config'

/**
 * GET /api/admin/inbox?since=<ISO time>: emails, Instagram DMs and booking requests added or changed since then (admins only),
 * and all the chat messages that need someone.
 * Admin › Inbox asks every few seconds while it's open; WhatsApp comes from /api/admin/whatsapp as before.
 * A part that isn't set up (no migration yet) gives its error in words and the rest still comes.
 */
export async function GET(req: NextRequest) {
  const gate = await inboxAdmin()
  if (gate instanceof NextResponse) return gate
  const raw = req.nextUrl.searchParams.get('since')
  const since = raw && !Number.isNaN(Date.parse(raw)) ? new Date(raw).toISOString() : undefined
  const [emails, instagram, bookings, chat] = await Promise.all([
    inboxAddress() ? readEmails(gate.db, since).then(rows => ({ rows, error: '' }), (e: Error) => ({ rows: [], error: e.message })) : { rows: [], error: '' },
    instagramOn() ? readInstagram(gate.db, since).then(r => ({ ...r, error: '' }), (e: Error) => ({ messages: [], contacts: [], error: e.message })) : { messages: [], contacts: [], error: '' },
    STAYS_ON ? readBookings(gate.db, since) : [],
    readChatItems(),
  ])
  return NextResponse.json({
    emails: emails.rows, emailError: emails.error,
    instagram: instagram.messages, instagramContacts: instagram.contacts, instagramError: instagram.error, bookings, chat,
  }, { headers: { 'Cache-Control': 'no-store' } })
}
