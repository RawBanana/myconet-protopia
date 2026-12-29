/**
 * Rooms that can stand in for each other, as the database sees it (private.bed_kind): what comes before the number of
 * their code, D1-3 → D1, R4 → R. A whole house (tag cabin) is a kind of its own, and so is a room without a code.
 */
import { roomGroup } from './room-group'

type R = { id: string; name: string; code?: string | null; tags?: string[] | null }
export function roomKind(r: R): string {
  const kind = (r.code ?? '').replace(/-?[0-9]+$/, '')
  return !kind || (r.tags ?? []).includes('cabin') || roomGroup(r) === 'Cabins' ? `only:${r.id}` : kind
}
/** As it's said: "a private room" is one of several, a house has its name */
export function kindLabel(r: R): string {
  const g = roomGroup(r)
  return roomKind(r).startsWith('only:') ? r.name : g === 'Private rooms' ? 'Private room' : g === 'Dorm: female' ? 'Female dorm' : g === 'Dorm: male' ? 'Male dorm' : r.name
}
