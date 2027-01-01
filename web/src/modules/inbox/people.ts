import { createClient } from '@/core/lib/supabase/server'
import { loadBoard, peopleAccess } from '@/modules/people/board-server'
import type { BoardPerson } from '@/modules/people/lenses'

/**
 * Who each person in Admin › Inbox is, the way People decides it (modules/people: the team's word on presence first,
 * then a booked stay's dates; a cancelled stay doesn't make someone "Not coming" when they're here). Read once when the
 * page opens, with the admin's own session, so it shows what People shows them. Best effort: none on error.
 */
export type InboxPerson = Pick<BoardPerson, 'id' | 'profileId' | 'name' | 'where' | 'type' | 'bed' | 'from' | 'to' | 'ongoing' | 'away' | 'back' | 'stayId'> & {
  /** Digits only */
  phone: string | null
  email: string | null
}

export async function readPeople(): Promise<InboxPerson[]> {
  try {
    const supabase = await createClient()
    const { data: { user } } = await supabase.auth.getUser()
    const access = await peopleAccess(supabase, user?.id ?? null)
    if (!access?.host) return []
    const board = await loadBoard(supabase, access)
    return board.people.map(p => ({
      id: p.id, profileId: p.profileId, name: p.name, where: p.where, type: p.type, bed: p.bed, from: p.from, to: p.to,
      ongoing: p.ongoing, away: p.away, back: p.back, stayId: p.stayId,
      phone: p.contact?.phone ? p.contact.phone.replace(/[^0-9]/g, '') || null : null,
      email: p.contact?.email ? p.contact.email.toLowerCase() : null,
    }))
  } catch (e) {
    console.error('Inbox: could not read People', e)
    return []
  }
}
