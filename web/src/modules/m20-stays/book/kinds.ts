/**
 * The room step groups places by kind (the planning session's live test, 28 Nov: twenty bed rows overwhelm). A kind is
 * the place's name without its number: "Female dorm – bed 3" and "Female dorm – bed 7" are one kind, "Female dorm";
 * "Glass house 1" and "Glass house 2" are "Glass house". Places of one kind share a row, with how many are free.
 */
import type { BookRoom } from './book-server'

export function kindOf(name: string): string {
  const k = name.replace(/\s*[–—-]\s*(bed|room|unit)\s*\d+\s*$/i, '').replace(/\s+#?\d+\s*$/, '').trim()
  return k || name
}

/** "bed 3" or "3": what tells this place apart from the others of its kind */
export function unitOf(name: string): string {
  const kind = kindOf(name)
  const u = name.slice(kind.length).replace(/^\s*[–—-]\s*/, '').trim() || name
  return u[0].toUpperCase() + u.slice(1)
}

export interface RoomKind {
  name: string
  rooms: BookRoom[]
  /** A whole place (a cabin, a glass house): one card each, booked as itself, never "any one of its kind" */
  whole: boolean
  /** How many places share its kind's name (2 for each glass house): keeps them together, more first, at one price */
  family: number
}

/** Whole places: a kind is whole when any of its places has the "cabin" tag (the glass houses, the bamboo house) */
export const isWholeKind = (rooms: Pick<BookRoom, 'tags'>[]) => rooms.some(r => r.tags?.includes('cabin'))

/**
 * The cards of the place step (Sonia, 28 Nov: "glass houses should show up as separate rooms"): shared places stay
 * grouped by kind ("Female dorm", "Private Room"), each with its places in their natural order (bed 2 before bed 10);
 * a kind of whole places is one card per place, under the place's own name ("Glass house 1", "Glass house 2")
 */
export function groupKinds(rooms: BookRoom[]): RoomKind[] {
  const byKind = new Map<string, BookRoom[]>()
  for (const r of rooms) {
    const k = kindOf(r.name)
    byKind.set(k, [...(byKind.get(k) ?? []), r])
  }
  return [...byKind].flatMap(([name, list]): RoomKind[] => {
    const sorted = list.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }))
    if (!isWholeKind(sorted)) return [{ name, rooms: sorted, whole: false, family: sorted.length }]
    return sorted.map(r => ({ name: sorted.length > 1 ? r.name : name, rooms: [r], whole: true, family: sorted.length }))
  })
}

/** The card a place belongs to ("Female dorm" for bed 3, "Glass house 2" for itself) */
export function cardOf(kinds: RoomKind[], roomId: string): RoomKind | undefined {
  return kinds.find(k => k.rooms.some(r => r.id === roomId))
}

/* ── Names for a card that stands for several places (Sonia, 28 Nov: "make it clear 'Private rooms' 'Female dorm bed'") */

/** The last word in lower case ("Private Room" → "Private room"): the noun of a kind's name. A name of one word ("Campsite") keeps its capital */
const lastLower = (name: string) => name.replace(/\s\S+$/, w => w.toLowerCase())
/** "Private Room" → "Private rooms"; a name that already ends in s keeps it */
const plural = (name: string) => { const n = lastLower(name); return /s$/i.test(n) ? n : `${n}s` }
const isBed = (rooms: Pick<BookRoom, 'tags'>[]) => rooms.some(r => r.tags?.includes('dorm-bed'))

/**
 * A card's title: a whole place or a kind of one keeps its name ("Glass house 1", "Bamboo house"); a kind of several
 * beds is "<kind> bed" ("Female dorm bed"); a kind of several rooms is the plural ("Private rooms")
 */
export function cardLabel(k: Pick<RoomKind, 'name' | 'rooms' | 'whole'>): string {
  if (k.whole || k.rooms.length <= 1) return k.name
  return isBed(k.rooms) ? `${k.name} bed` : plural(k.name)
}

/** One of the card, to start a sentence: "Glass house 1", "A private room", "A female dorm bed" */
export function oneOf(k: Pick<RoomKind, 'name' | 'rooms' | 'whole'>): string {
  if (k.whole || k.rooms.length <= 1) return k.name
  return `A ${(isBed(k.rooms) ? `${k.name} bed` : lastLower(k.name)).toLowerCase()}`
}
/** The same inside a sentence: "a private room", "Glass house 1" */
export const oneIn = (k: Pick<RoomKind, 'name' | 'rooms' | 'whole'>) => oneOf(k).replace(/^A /, 'a ')

/**
 * The place as the guest chose it, for Check and send and the team's email: a whole place by its own name ("Glass house
 * 2"); a dorm bed as "Female dorm bed" (the team picks which); a room of a kind of several as "Private room" (the QA
 * pass, 29 Nov: "any one" was the team's wording, and guests saw it, in their email's subject too)
 */
export function chosenLabel(room: Pick<BookRoom, 'name' | 'tags' | 'capacity'>, all: Pick<BookRoom, 'name' | 'tags'>[], picked = false): string {
  const kind = kindOf(room.name)
  const same = all.filter(r => kindOf(r.name) === kind)
  if (picked || same.length <= 1 || isWholeKind(same)) return room.name
  return isBed([room]) || room.capacity === 1 ? `${kind} bed` : lastLower(kind)
}

/* ── Free nights (shared by the place cards, the calendar and "free on these dates") ─────────────────────────── */

/** A night as a local YYYY-MM-DD key */
export function key(d: Date) { return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` }

/** The nights a place is held, as local YYYY-MM-DD keys */
export function nightsOf(taken: BookRoom['taken']): Set<string> {
  const s = new Set<string>()
  for (const t of taken) {
    const d = new Date(t.starts_at); d.setHours(0, 0, 0, 0)
    const end = new Date(t.ends_at)
    for (let i = 0; d < end && i < 3660; i++) { s.add(key(d)); d.setDate(d.getDate() + 1) }
  }
  return s
}

/** Free on every night from check-in to the night before check-out (no dates: free) */
export function freeFor(room: BookRoom, checkIn: string, checkOut: string): boolean {
  if (!checkIn || !checkOut) return true
  const taken = nightsOf(room.taken)
  const d = new Date(`${checkIn}T00:00`)
  while (key(d) < checkOut) { if (taken.has(key(d))) return false; d.setDate(d.getDate() + 1) }
  return true
}

/**
 * The nights a kind is full (every bed or room of it taken), as one-night holds for the calendar: the calendar of a
 * kind shows a night free when any of its places is free that night
 */
export function fullNights(rooms: BookRoom[]): BookRoom['taken'] {
  if (!rooms.length) return []
  const sets = rooms.map(r => nightsOf(r.taken))
  const all = [...sets[0]].filter(n => sets.every(s => s.has(n))).sort()
  return all.map(n => { const d = new Date(`${n}T00:00`); d.setDate(d.getDate() + 1); return { starts_at: `${n}T00:00:00`, ends_at: `${key(d)}T00:00:00` } })
}

/** A kind, with what the pop-up shows: the first photo and description its places have, all photos, the tags */
export interface KindInfo extends RoomKind {
  /** What the card says (cardLabel): "Private rooms", "Female dorm bed", "Glass house 1" */
  label: string
  /** One of it, to start a sentence (oneOf): "A private room", "Glass house 1" */
  one: string
  photo: string | null
  photos: string[]
  description: string | null
  tags: string[]
  capacity: number | null
  pin: { x: number; y: number } | null
  prices: BookRoom['prices']
}
export function kindInfos(rooms: BookRoom[]): KindInfo[] {
  return groupKinds(rooms).map(k => {
    const withPhoto = k.rooms.find(r => r.photo || r.photos.length)
    const photos = [...new Set(k.rooms.flatMap(r => [r.photo, ...r.photos]).filter((p): p is string => !!p))].slice(0, 12)
    return {
      ...k, label: cardLabel(k), one: oneOf(k), photo: withPhoto?.photo ?? withPhoto?.photos[0] ?? null, photos,
      description: k.rooms.find(r => r.description)?.description ?? null,
      // A whole place counts as one even when its own tags forget it (Glass house 1 had none on 28 Nov)
      tags: [...new Set([...k.rooms.flatMap(r => r.tags), ...(k.whole ? ['cabin'] : [])])],
      capacity: k.rooms[0].capacity, pin: k.rooms.find(r => r.pin)?.pin ?? null,
      prices: k.rooms.find(r => r.prices)?.prices ?? null,
    }
  }).sort(nicestFirst)
}

/**
 * The nicest places first (Sonia, 28 Nov: "also show the nicest accommodations first"): whole places (glass houses,
 * the bamboo house, cabins: tag "cabin"), then private rooms (or no tag), then dorm beds, then campsites; within each, the highest
 * price a night first; at the same price, the kind with more places (each glass house counts its kind's two), then
 * by name. Read from the tags and prices
 * each place has, never from names.
 */
export function rankOf(k: Pick<KindInfo, 'tags'>): number {
  const t = new Set(k.tags)
  return t.has('cabin') ? 0 : t.has('campsite') ? 3 : t.has('dorm-bed') ? 2 : 1
}
const perNight = (p: KindInfo['prices']) => p?.night ?? (p?.week !== undefined ? p.week / 7 : p?.month !== undefined ? p.month / 30 : -1)
export function nicestFirst(a: KindInfo, b: KindInfo): number {
  // Campsites cost the same a person: the smallest first
  const camp = rankOf(a) === 3 && rankOf(b) === 3 ? (a.capacity ?? 0) - (b.capacity ?? 0) : 0
  return rankOf(a) - rankOf(b) || camp || perNight(b.prices) - perNight(a.prices) || b.family - a.family || a.name.localeCompare(b.name, undefined, { numeric: true })
}

/** The cards as a link asks for them: the place of its ?room= first, then the others like it, then the rest in their order */
export function linkedFirst(kinds: KindInfo[], roomId: string | null): KindInfo[] {
  const linked = roomId ? kinds.find(k => k.rooms.some(r => r.id === roomId)) : undefined
  if (!linked) return kinds
  const near = (k: KindInfo) => (k === linked ? 0 : rankOf(k) === rankOf(linked) ? 1 : 2)
  return [...kinds].sort((a, b) => near(a) - near(b))
}

/** How many of a card's places have a tag ("ensuite" counts as a private bathroom) */
export function shareOf(k: Pick<RoomKind, 'rooms'>, tag: 'desk' | 'private-bathroom'): 'all' | 'some' | 'none' {
  const has = (r: BookRoom) => r.tags.includes(tag) || (tag === 'private-bathroom' && r.tags.includes('ensuite'))
  const n = k.rooms.filter(has).length
  return n === 0 ? 'none' : n === k.rooms.length ? 'all' : 'some'
}

/** What's included, in plain words, from the tags and the capacity */
export function included(k: KindInfo): string[] {
  const t = new Set(k.tags)
  const out: string[] = []
  const camp = t.has('campsite')
  if (camp) out.push('A spot for your own tents, in the open or in the forest', 'Three meals a day', 'Shared bathrooms with hot showers')
  else if (t.has('dorm-bed')) out.push(`A bed in a shared dorm${t.has('female') ? ', women only' : t.has('male') ? ', men only' : ''}`)
  else if (t.has('private-room')) out.push('A private room')
  else if (t.has('cabin')) out.push('A whole cabin to yourself')
  if (k.capacity) out.push(camp ? `For up to ${k.capacity} people` : k.capacity === 1 ? 'Sleeps one' : `Sleeps up to ${k.capacity}`)
  // Only what a place has: no tag, nothing said (Sonia, 28 Nov: "a private bathroom", "which rooms have a desk")
  const bath = shareOf(k, 'private-bathroom'), desk = shareOf(k, 'desk')
  if (bath !== 'none') out.push(bath === 'all' ? (k.rooms.length > 1 ? 'Each has its own bathroom with a shower' : 'Your own bathroom with a shower') : 'Some have their own bathroom with a shower')
  if (desk !== 'none') out.push(desk === 'all' ? (k.rooms.length > 1 ? 'Each has a desk to work at' : 'A desk to work at') : 'Some have a desk to work at')
  if (k.rooms.length > 1) out.push(`${k.rooms.length} ${t.has('dorm-bed') ? 'beds' : 'like this'}`)
  return out
}

/**
 * A month of nights, for More about it (Sonia, 28 Nov: "display availability here underneath"; "i cannot see other
 * months?"): for each night of `month` (YYYY-MM), how many of the card's places are available (a whole place: 1 or
 * 0), and how many blank days come before the 1st in a week that starts on Monday. From the nights the page already
 * loaded (every booking still to come), no query of its own.
 */
export function monthNights(rooms: BookRoom[], month: string, today: string): { lead: number; nights: { day: string; free: number; past: boolean }[] } {
  const sets = rooms.map(r => nightsOf(r.taken))
  const d = new Date(`${month}-01T00:00`)
  const lead = (d.getDay() + 6) % 7
  const nights: { day: string; free: number; past: boolean }[] = []
  while (key(d).startsWith(month)) {
    const k = key(d)
    nights.push({ day: k, free: sets.filter(s => !s.has(k)).length, past: k < today })
    d.setDate(d.getDate() + 1)
  }
  return { lead, nights }
}

/** "2026-11" moved by n months */
export function addMonth(month: string, n: number): string {
  const d = new Date(`${month}-01T00:00`)
  d.setMonth(d.getMonth() + n)
  return key(d).slice(0, 7)
}

/** The available stretches among those nights, in words: "28 Nov – 9 Dec", "from 14 Dec" (still available at the end) */
export function freeStretches(nights: { day: string; free: number; past: boolean }[], fmt: (d: string) => string): string[] {
  const out: string[] = []
  let start: string | null = null
  nights.filter(n => !n.past).forEach((n, i, all) => {
    if (n.free > 0 && !start) start = n.day
    const last = i === all.length - 1
    if (start && (n.free === 0 || last)) {
      if (n.free > 0 && last) out.push(`from ${fmt(start)}`)
      else {
        const end = new Date(`${n.day}T00:00`) // the morning they leave: the first taken night
        out.push(`${fmt(start)} – ${fmt(key(end))}`)
      }
      start = null
    }
  })
  return out
}
