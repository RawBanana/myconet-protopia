import { notFound, redirect } from 'next/navigation'
import { createClient } from '@/core/lib/supabase/server'
import { loadMyStay } from '@/modules/m20-stays/lib/my-stay'
import { laundryUser } from '@/modules/laundry/gate'
import { knownRooms, listEvents, listFailedLaundry, staffAlertRefs, listRequests, loadPlaces, loadStaysAround, namesOf, readSettings } from '@/modules/laundry/store'
import { DEFAULT_SETTINGS, type LaundryRequest, type LaundrySettings } from '@/modules/laundry/parse'
import { matchFailures, placeKeys, type EventLite, type PlaceLite, type StayLite } from '@/modules/laundry/ops'
import LaundryPage from '@/modules/laundry/LaundryPage'
import LaundryOps from '@/modules/laundry/LaundryOps'

export const dynamic = 'force-dynamic'

/**
 * Laundry. The team that runs it (admins and the hosting circle's leads) gets the operations view: every bag from
 * asking to paid, by stage, by guest and by money, with who is staying where and what changed when. Anyone else signed
 * in says "I have laundry" for their room and sees what they owe.
 */
export default async function Laundry() {
  const who = await laundryUser()
  if (who === 'off') notFound()
  if (who === 'signed-out') redirect('/auth/login?next=/laundry')

  if (who.team) {
    const [read, settings, places, stays, events, failed] = await Promise.all([
      listRequests(who.db, { limit: 1500 }).then(rows => ({ rows, error: '' }), (e: unknown) => ({ rows: [] as LaundryRequest[], error: e instanceof Error ? e.message : 'Could not read the laundry.' })),
      readSettings(who.db).catch(() => DEFAULT_SETTINGS),
      loadPlaces(who.db).catch(() => []),
      loadStaysAround(who.db).catch(() => []),
      listEvents(who.db).catch(() => []),
      listFailedLaundry(who.db).catch(() => []),
    ])
    const [names, refs] = await Promise.all([
      namesOf(who.db, events.map(e => e.by_user ?? '')),
      failed.length ? staffAlertRefs(read.rows, settings.staff_phones) : Promise.resolve(new Map<string, string>()),
    ])
    const failures = matchFailures(read.rows, failed, refs)
    const placeById = new Map(places.map(p => [p.id, p]))
    const placeList: PlaceLite[] = places.map(p => ({ id: p.id, name: p.name, code: p.code, label: p.code || p.name, keys: placeKeys(p.name, p.code) }))
    const stayList: StayLite[] = stays.map(s => {
      const p = s.item_id ? placeById.get(s.item_id) : undefined
      const first = s.people[0]
      return {
        id: s.id, stage: s.stage, check_in: s.check_in, check_out: s.check_out,
        name: first ? `${first.name}${s.people.length > 1 ? ` +${s.people.length - 1}` : ''}` : 'Guest',
        place: p ? (p.code || p.name) : null, keys: p ? placeKeys(p.name, p.code) : [],
        phone: s.people.find(x => x.phone)?.phone ?? null,
        profile_ids: s.people.map(x => x.profile_id).filter((x): x is string => !!x),
      }
    })
    const log: EventLite[] = events.map(e => ({ request_id: e.request_id, kind: e.kind, at: e.at, weight_kg: e.weight_kg, note: e.note, by_name: e.by_user ? names[e.by_user] ?? null : null }))
    return <LaundryOps me={who.id} admin={who.admin} initial={read.rows} settings={settings} places={placeList} stays={stayList} events={log} failures={failures} initialError={read.error} />
  }

  let requests: LaundryRequest[] = []
  let settings: LaundrySettings = DEFAULT_SETTINGS
  let rooms: string[] = []
  let error = ''
  try {
    [requests, settings, rooms] = await Promise.all([
      listRequests(who.db, { profileId: who.id }),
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

  const shown = { ...DEFAULT_SETTINGS, price_per_kg: settings.price_per_kg, currency: settings.currency, payment_link: settings.payment_link }
  return <LaundryPage admin={false} me={who.id} initial={requests} settings={shown} rooms={rooms} room={room} phone={phone} initialError={error} />
}
