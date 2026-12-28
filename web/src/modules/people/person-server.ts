import type { SupabaseClient } from '@supabase/supabase-js'
import { eventBody, eventLabel } from '@/modules/m20-stays/lib/event-words'
import { statusOf, type Stage, type Status } from '@/modules/m20-stays/lib/stages'
import { legsOf, type Leg } from '@/modules/m20-stays/lib/rooms'
import type { Db } from '@/core/types/database'
import { loadBoard, type LaundryRow, type PeopleAccess } from './board-server'
import { amount, type BoardPerson } from './lenses'

/**
 * One person, everything in one place (/people/<id>): their row from Who's who, every stay, their tasks, laundry, roles,
 * open gaps, the last messages, and one history made from all of it. Read with the viewer's own session, for the stays team.
 */

export interface PersonStay { id: string; ref: string; status: Status; from: string | null; to: string | null; place: string | null; booker: boolean; stage: Stage
  /** Their room, or the rooms they go through, as the move window needs them and by name */
  legs: Leg[]; rooms: { name: string; from: string; to: string }[] }
export interface PersonTask { id: string; title: string; status: string; due: string | null; projectId: string | null }
export interface Happened { at: string; what: string; detail: string | null; href: string | null; kind: 'stay' | 'laundry' | 'message' | 'portal' }
export interface PersonRecord {
  person: BoardPerson
  today: string
  /** May change stays and rooms */
  admin: boolean
  /** The guest behind them when they have no profile (stay_people) */
  personId: string | null
  realName: string | null
  role: string | null
  joined: string | null
  stays: PersonStay[]
  with: { name: string; href: string | null; child: boolean }[]
  tasks: PersonTask[]
  laundry: LaundryRow[]
  gaps: { id: string; label: string }[]
  history: Happened[]
}

export async function loadPerson(supabase: Db, access: PeopleAccess, id: string): Promise<PersonRecord | null> {
  const db = supabase as unknown as SupabaseClient
  const isProfile = /^[0-9a-f]{8}-[0-9a-f-]{27}$/i.test(id)
  const none = Promise.resolve({ data: null })
  // What hangs on the profile doesn't wait for the board
  const [board, prof, real, tasks, gaps] = await Promise.all([
    loadBoard(supabase, access),
    isProfile ? supabase.from('user_profiles').select('role, created_at').eq('id', id).maybeSingle() : none,
    isProfile ? db.from('profile_real_names').select('first_name, last_name').eq('profile_id', id).maybeSingle() : none,
    isProfile ? supabase.from('deliverables').select('id, title, status, due_date, project_id').or(`assignee_id.eq.${id},people.cs.{${id}}`).neq('status', 'done').order('due_date', { ascending: true, nullsFirst: false }).limit(30) : none,
    // The questions still open about them; nothing until the data gaps change is applied
    isProfile ? db.from('data_gaps').select('*').eq('profile_id', id).limit(20) : none,
  ])
  const person = board.people.find(p => p.id === id)
  if (!person || !board.stays) return null
  const { stays: all, people, rooms } = board.stays
  const place = new Map(rooms.map(r => [r.id, r.name]))

  const me = people.filter(p => person.profileId ? p.profile_id === person.profileId : `s-${p.id}` === person.id)
  // Someone with no profile is one person by their email across stays, as Requests and payments groups them
  const email = person.profileId ? null : me[0]?.email
  const mine = email ? people.filter(p => !p.profile_id && p.email === email) : me
  const stays = all.filter(s => mine.some(p => p.stay_id === s.id)).sort((a, b) => (b.check_in ?? b.created_at).localeCompare(a.check_in ?? a.created_at))
  const stayIds = stays.map(s => s.id)
  const phone = person.contact?.phone?.replace(/\D/g, '')

  const [events, messages] = await Promise.all([
    stayIds.length ? supabase.from('stay_events').select('id, stay_id, at, kind, body').in('stay_id', stayIds).order('at', { ascending: false }).limit(60) : Promise.resolve({ data: [] }),
    // Only admins get rows back
    phone ? db.from('whatsapp_messages').select('id, direction, body, created_at').eq('contact_phone', phone).order('created_at', { ascending: false }).limit(5) : Promise.resolve({ data: [] }),
  ])

  const laundry = board.laundryOf.get(person.id) ?? []
  const history: Happened[] = [
    ...(events.data ?? []).map((e): Happened => ({ at: e.at, what: eventLabel(e.kind), detail: e.body ? eventBody(e.body) : null, href: `/admin/stays/${e.stay_id}`, kind: 'stay' })),
    ...laundry.flatMap((l): Happened[] => [
      { at: l.requested_at, what: 'Asked for laundry', detail: l.room, href: '/laundry', kind: 'laundry' },
      ...(l.weighed_at ? [{ at: l.weighed_at, what: 'Laundry weighed', detail: `${Number(l.weight_kg)} kg · ${amount(Number(l.amount ?? 0), l.currency)}`, href: '/laundry', kind: 'laundry' as const }] : []),
      ...(l.paid_at ? [{ at: l.paid_at, what: 'Laundry paid', detail: amount(Number(l.amount ?? 0), l.currency), href: '/laundry', kind: 'laundry' as const }] : []),
    ]),
    ...((messages.data ?? []) as { direction: string; body: string | null; created_at: string }[]).map((m): Happened => ({ at: m.created_at, what: m.direction === 'inbound' ? 'Wrote on WhatsApp' : 'We wrote on WhatsApp', detail: m.body, href: '/admin/inbox', kind: 'message' })),
    ...(prof.data?.created_at ? [{ at: prof.data.created_at, what: 'Profile made', detail: null, href: null, kind: 'portal' as const }] : []),
  ].sort((a, b) => b.at.localeCompare(a.at))

  const real_ = real.data as { first_name: string | null; last_name: string | null } | null
  const realName = [real_?.first_name, real_?.last_name].filter(Boolean).join(' ')
  return {
    person, today: board.today, admin: access.admin, personId: person.profileId ? null : me[0]?.id ?? null,
    realName: realName && realName !== person.name ? realName : null,
    role: prof.data?.role ?? null, joined: prof.data?.created_at ?? null,
    stays: stays.map(s => ({ id: s.id, stage: s.stage, legs: legsOf(s, board.stays!.plans), rooms: legsOf(s, board.stays!.plans).map(l => ({ name: (l.item && place.get(l.item)) || 'No room', from: l.from, to: l.to })), ref: s.ref, status: statusOf(s.stage, s.closed_as, s.booked_before, s.arrived_at), from: s.check_in, to: s.check_out, place: s.item_id ? place.get(s.item_id) ?? null : null, booker: mine.some(p => p.stay_id === s.id && p.is_booker) })),
    with: person.stayId ? people.filter(p => p.stay_id === person.stayId && !mine.includes(p)).map(p => ({ name: [p.first_name, p.last_name].filter(Boolean).join(' '), href: p.is_child ? null : `/people/${p.profile_id ?? `s-${p.id}`}`, child: p.is_child })) : [],
    tasks: (tasks.data ?? []).map(t => ({ id: t.id, title: t.title, status: t.status, due: t.due_date, projectId: t.project_id })),
    laundry,
    gaps: openGaps(gaps.data as Record<string, unknown>[] | null),
    history,
  }
}

/** The open questions, whatever the gap list calls them: only rows not answered yet */
function openGaps(rows: Record<string, unknown>[] | null): PersonRecord['gaps'] {
  return (rows ?? []).filter(g => !g.answered_at && !g.closed_at && (!g.status || g.status === 'open'))
    .map(g => ({ id: String(g.id), label: String(g.question ?? g.title ?? g.field ?? g.kind ?? 'Something is missing') }))
}

