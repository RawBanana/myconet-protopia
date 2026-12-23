/**
 * What kind of stay it is, like the "guest type or event" column of the team's sheet (Sonia, 28 Nov: "let's try to match
 * the files the team is already using"). Worked out from the nights and the hours a week offered; the team can set it on
 * the stay instead (stay_staff.guest_type), e.g. Event, which no rule can tell.
 *
 * The rule (for the team to adjust): 10+ hours a week = Volunteer · 28+ nights = Digital nomad · otherwise Guest.
 * Apprentice is never worked out (Sonia, 4 Dec: only someone the team approved is an apprentice, and the apprentice
 * price follows the type): the team sets it.
 */
export type GuestType = 'guest' | 'digital_nomad' | 'volunteer' | 'apprentice' | 'event' | 'team' | 'staff'
/** Team (lives and works here) and Staff (paid, comes in for set duties): Roux, 21 Dec 2026, for the weekly schedule
 *  (instance/migrations/20270210900200_protopia_schedule_stay_types.sql). Never worked out: the team sets them. */
export const GUEST_TYPES: GuestType[] = ['guest', 'digital_nomad', 'volunteer', 'apprentice', 'event', 'team', 'staff']
export const GUEST_TYPE_LABEL: Record<GuestType, string> = {
  guest: 'Guest', digital_nomad: 'Digital nomad', volunteer: 'Volunteer', apprentice: 'Apprentice', event: 'Event',
  team: 'Team', staff: 'Staff',
}

export function nightsBetween(checkIn: string | null, checkOut: string | null): number | null {
  if (!checkIn || !checkOut) return null
  return Math.max(0, Math.round((Date.parse(`${checkOut}T00:00:00Z`) - Date.parse(`${checkIn}T00:00:00Z`)) / 86400000))
}

export function guestTypeOf(nights: number | null, hoursPerWeek: number | null, set?: string | null): { type: GuestType; set: boolean } {
  if (set && (GUEST_TYPES as string[]).includes(set)) return { type: set as GuestType, set: true }
  const h = hoursPerWeek ?? 0, n = nights ?? 0
  if (h >= 10) return { type: 'volunteer', set: false }
  if (n >= 28) return { type: 'digital_nomad', set: false }
  return { type: 'guest', set: false }
}
