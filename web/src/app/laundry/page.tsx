import { notFound, redirect } from 'next/navigation'
import { createClient } from '@/core/lib/supabase/server'
import { loadMyStay } from '@/modules/m20-stays/lib/my-stay'
import { laundryUser } from '@/modules/laundry/gate'
import { knownRooms, listRequests, readSettings } from '@/modules/laundry/store'
import { DEFAULT_SETTINGS, type LaundryRequest, type LaundrySettings } from '@/modules/laundry/parse'
import LaundryPage from '@/modules/laundry/LaundryPage'

export const dynamic = 'force-dynamic'

/**
 * Laundry: anyone signed in says "I have laundry" for their room and sees what they owe; admins see every room's
 * ledger (waiting to be weighed, owed, paid), weigh, mark paid and set the price, payment link and laundry number.
 */
export default async function Laundry() {
  const who = await laundryUser()
  if (who === 'off') notFound()
  if (who === 'signed-out') redirect('/auth/login?next=/laundry')

  let requests: LaundryRequest[] = []
  let settings: LaundrySettings = DEFAULT_SETTINGS
  let rooms: string[] = []
  let error = ''
  try {
    [requests, settings, rooms] = await Promise.all([
      listRequests(who.db, who.admin ? {} : { profileId: who.id }),
      readSettings(who.db),
      knownRooms(who.db),
    ])
  } catch (e) { error = e instanceof Error ? e.message : 'Could not read the laundry.' }

  // Their room and WhatsApp number from their current stay, to fill in the form
  let room = '', phone = ''
  try {
    const stay = await loadMyStay(await createClient(), who.id)
    room = stay?.room ?? ''
    if (stay?.personId) {
      const { data } = await who.db.from('stay_contacts').select('phone').eq('person_id', stay.personId).maybeSingle()
      phone = (data?.phone as string | null) ?? ''
    }
  } catch { /* the form stays empty */ }
  if (!room) room = [...requests].find(r => r.profile_id === who.id)?.room ?? ''
  if (!phone) phone = [...requests].find(r => r.profile_id === who.id && r.contact_phone)?.contact_phone ?? ''

  const shown = who.admin ? settings
    : { ...DEFAULT_SETTINGS, price_per_kg: settings.price_per_kg, currency: settings.currency, payment_link: settings.payment_link }
  return <LaundryPage admin={who.admin} me={who.id} initial={requests} settings={shown} rooms={rooms} room={room} phone={phone} initialError={error} />
}
