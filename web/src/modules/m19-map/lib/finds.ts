import type { IconName } from '@/core/components/v4'
import type { PinTone } from '@/core/components/v4/SiteMap'
import type { Fit, Mark, Pair } from './geo'

/**
 * Finds and trails on the Map page (tables `finds`, `trails`, `trail_stops`; instance migration
 * 20270327900000). A find is something someone made or came across; a trail joins finds and places, and
 * shows them one at a time.
 */
export type FindKind = 'find' | 'art' | 'special' | 'bench' | 'sign'

export interface Find {
  id: string
  name: string
  kind: FindKind
  /** On its pin instead of its kind's icon, when someone picked one */
  emoji: string | null
  note: string | null
  photo_path: string | null
  map_x: number | null
  map_y: number | null
  /** From the phone of whoever stood there; empty when the spot was tapped on the picture */
  lat: number | null
  lng: number | null
  hidden: boolean
  on_website: boolean
  created_by: string | null
  by: { first_name: string | null; last_name: string | null; username: string | null } | null
}

/** One stop: a find or a place, and what people read before it's shown. With an answer, the clue is a riddle */
export interface TrailStop { find_id: string | null; place_id: string | null; clue: string | null; answer: string | null }
export interface Trail { id: string; name: string; note: string | null; on_website: boolean; treasure: boolean; stops: TrailStop[]; walked: Pair[] | null; drawn: Pair[] | null }

/** The pictures from the air, and how they line up with GPS (table `map_setup`, one row) */
export interface MapSetup { aerial_url: string | null; website_url: string | null; marks: Mark[]; fit: Fit | null }
export const SETUP_SELECT = 'aerial_url, website_url, marks, fit'

export const FIND_SELECT = 'id, name, kind, emoji, note, photo_path, map_x, map_y, lat, lng, hidden, on_website, created_by, by:user_profiles(first_name, last_name, username)'
export const TRAIL_SELECT = 'id, name, note, on_website, treasure, walked, drawn, stops:trail_stops(find_id, place_id, clue, answer, position)'

export const FIND_META: Record<FindKind, { label: string; plural: string; icon: IconName; tone: PinTone }> = {
  find: { label: 'Find', plural: 'Finds', icon: 'spark', tone: 'yellow' },
  art: { label: 'Art', plural: 'Art', icon: 'star', tone: 'red' },
  special: { label: 'Special place', plural: 'Special places', icon: 'heart', tone: 'violet' },
  bench: { label: 'Bench', plural: 'Benches', icon: 'bench', tone: 'green' },
  sign: { label: 'Mystery sign', plural: 'Mystery signs', icon: 'help', tone: 'blue' },
}
export const FIND_KINDS = Object.keys(FIND_META) as FindKind[]
export const isFindKind = (k: unknown): k is FindKind => typeof k === 'string' && k in FIND_META

export const finderName = (f: Pick<Find, 'by'>) =>
  [f.by?.first_name, f.by?.last_name].filter(Boolean).join(' ') || f.by?.username || null

export const photoUrl = (path: string) => `${process.env.NEXT_PUBLIC_SUPABASE_URL}/storage/v1/object/public/finds/${path}`

/** Who changes a find: whoever added it, and the team (admins and circle leads), as the database says */
export const isMapTeam = (role: string) => role === 'admin' || role === 'circle_lead'

/** A stop's id among the map's pins: a find's pin starts with `f:` */
export const FIND_PIN = 'f:'
export const stopPin = (s: TrailStop) => s.find_id ? FIND_PIN + s.find_id : s.place_id ?? ''
export const stopFromPin = (pin: string): Pick<TrailStop, 'find_id' | 'place_id'> =>
  pin.startsWith(FIND_PIN) ? { find_id: pin.slice(FIND_PIN.length), place_id: null } : { find_id: null, place_id: pin }

/** To tap; the phone's keyboard has the rest. Bench, sign, key, gem, mushroom, frog, butterfly, shell, moon, fire, mask, eye */
export const EMOJI_IDEAS = ['\u{1FA91}', '\u{1FAA7}', '\u{1F5DD}\u{FE0F}', '\u{1F48E}', '\u{1F344}', '\u{1F438}', '\u{1F98B}', '\u{1F41A}', '\u{1F319}', '\u{1F525}', '\u{1F3AD}', '\u{1F441}\u{FE0F}']
/** The X on a treasure map */
export const TREASURE = '\u{274C}'

/** The last emoji in what someone typed, whole (a flag or a family is several characters); null when there's none */
export function oneEmoji(text: string): string | null {
  const signs = [...new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(text)].map(s => s.segment)
  return signs.filter(s => s.length <= 16 && /^(\p{Extended_Pictographic}|\p{Regional_Indicator}{2})/u.test(s)).at(-1) ?? null
}

const plain = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim().replace(/^(the|an?|el|la|los|las|una?) (?=.)/, '')
/** Capitals, accents, punctuation and a leading "the" don't matter. Several right answers are split with commas */
export const solves = (given: string, answer: string) => plain(given) !== '' && answer.split(',').some(a => plain(a) === plain(given))

/** Moves an item one place up or down; the same list when it can't go further */
export function moved<T>(list: T[], at: number, by: 1 | -1): T[] {
  const to = at + by
  if (to < 0 || to >= list.length) return list
  const next = [...list]
  ;[next[at], next[to]] = [next[to], next[at]]
  return next
}

/** The size that fits inside `max` without enlarging */
export function fit(w: number, h: number, max: number) {
  const k = Math.min(1, max / Math.max(w, h))
  return { w: Math.max(1, Math.round(w * k)), h: Math.max(1, Math.round(h * k)) }
}

/**
 * The photo as a JPEG of at most 1600 px. Drawing it again also drops what the phone wrote into the file, like
 * where it was taken, so the original never leaves the phone. Null when the browser can't read it.
 */
export async function smallPhoto(file: File): Promise<Blob | null> {
  const url = URL.createObjectURL(file)
  try {
    const img = new Image()
    img.src = url
    await img.decode()
    const { w, h } = fit(img.naturalWidth, img.naturalHeight, 1600)
    const canvas = document.createElement('canvas')
    canvas.width = w
    canvas.height = h
    const ctx = canvas.getContext('2d')
    if (!ctx) return null
    ctx.drawImage(img, 0, 0, w, h)
    return await new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg', 0.82))
  } catch {
    return null
  } finally {
    URL.revokeObjectURL(url)
  }
}

/** How far someone got on a trail, kept on this phone: a walk outlives a reload */
const seenKey = (trail: string) => `trail-seen-${trail}`
export function stopsSeen(trail: string): number {
  try { return Math.max(1, Number(localStorage.getItem(seenKey(trail))) || 1) } catch { return 1 }
}
export function keepStopsSeen(trail: string, n: number) {
  try { localStorage.setItem(seenKey(trail), String(n)) } catch { /* private window: it starts over */ }
}
