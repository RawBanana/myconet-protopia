/** A pitch for a tent: a place to stay, never counted as a bed */
export const isCampsite = (r: { tags?: string[] | null }) => (r.tags ?? []).includes('campsite')

/** What kind of room a bed is, for the Calendar's groups and the side panel's Room list: Cabins, Private rooms, Dorm: female, Dorm: male, Campsites */
export function roomGroup(r: { name: string; tags?: string[] | null }): string {
  const t = r.tags ?? []
  if (isCampsite(r)) return 'Campsites'
  if (t.includes('female')) return 'Dorm: female'
  if (t.includes('male')) return 'Dorm: male'
  if (t.includes('private-room') || /private room/i.test(r.name)) return 'Private rooms'
  return 'Cabins'
}
export const ROOM_GROUPS = ['Cabins', 'Private rooms', 'Dorm: female', 'Dorm: male', 'Campsites']
