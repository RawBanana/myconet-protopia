/**
 * Who gets the "thank you, please leave a review" email: guests, never the people who live or work here. Someone is
 * team or staff when the stay says so (stay_staff.guest_type) or the booker does (schedule_people.stay_type).
 */
const OURS = ['team', 'staff']

export function thankable<S extends { id: string }>(
  stays: S[],
  stayTypes: { stay_id: string; guest_type: string | null }[],
  bookers: { stay_id: string; profile_id: string | null }[],
  personTypes: { profile_id: string; stay_type: string | null }[],
): S[] {
  const ours = new Set(personTypes.filter(p => OURS.includes(p.stay_type ?? '')).map(p => p.profile_id))
  const skip = new Set([
    ...stayTypes.filter(t => OURS.includes(t.guest_type ?? '')).map(t => t.stay_id),
    ...bookers.filter(b => b.profile_id && ours.has(b.profile_id)).map(b => b.stay_id),
  ])
  return stays.filter(s => !skip.has(s.id))
}
