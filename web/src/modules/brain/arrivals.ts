/**
 * What people wrote when they applied, next to the work in the order of events (Roux, 29 Dec 2026): someone who arrives
 * soon can be given a part of a step, or something of their own. Plain rules, no AI: each idea shows the word it comes from,
 * and what someone wrote stays inside the portal. Pure functions, no database. Tests: arrivals.test.ts.
 */
import type { PathStep } from './lib.ts'
import type { Work, World } from './who.ts'

/**
 * Subjects, as the starts of words in English and Spanish. A `=` at the end: that word only. Said by nearly everyone
 * ("community", "nature", "help") isn't here: it would fit anyone to anything
 */
const SUBJECTS: Record<string, string[]> = {
  land: ['farm', 'garden', 'permacultur', 'compost', 'seed', 'soil', 'harvest', 'planting', 'crops', 'orchard', 'agricult', 'agrofor', 'beekeep', 'animal care', 'chicken', 'food forest', 'foraging', 'granja', 'huert', 'jardin', 'cultiv', 'siembra', 'sembrar', 'cosecha', 'agricola'],
  kitchen: ['cook', 'kitchen', 'chef=', 'chefs=', 'baker', 'baking', 'meal', 'ferment', 'nutrition', 'breakfast', 'brunch', 'dinner', 'cocin', 'comida', 'desayuno', 'cena=', 'panader'],
  building: ['construct', 'carpent', 'bamboo', 'architect', 'woodwork', 'wood=', 'repair', 'plumb', 'electrician', 'solar', 'off-grid', 'weld', 'mason', 'handyman', 'natural building', 'tiny house', 'water system', 'maintenance', 'builder', 'build a house', 'construir', 'construccion', 'bambu', 'madera', 'reparar', 'arquitect', 'plomer', 'mantenimiento'],
  art: ['art=', 'arts=', 'artist', 'artwork', 'sculpt', 'mural', 'draw', 'paint', 'ceramic', 'potter', 'craft', 'music', 'singing', 'singer', 'theat', 'dance', 'dancing', 'design', 'arte=', 'artes=', 'escult', 'dibuj', 'pintura', 'pintar', 'musica', 'baile', 'teatro', 'diseno'],
  media: ['film', 'video', 'photo', 'social media', 'marketing', 'storytell', 'story=', 'stories', 'writing', 'writer', 'content creat', 'reel=', 'reels=', 'interview', 'branding', 'instagram', 'journalis', 'fotogra', 'redes sociales', 'escritor', 'escribir', 'entrevista', 'mercadeo'],
  tech: ['software', 'website', 'web design', 'web develop', 'developer', 'programmer', 'programming', 'coding', 'automation', 'automate', 'ai=', 'open source', 'data scien', 'technolog', 'tecnolog', 'programador', 'desarrollador', 'automatiza', 'ia='],
  care: ['yoga', 'breathwork', 'massage', 'meditat', 'healing', 'healer', 'bodywork', 'therap', 'herbal', 'martial art', 'masaje', 'respiracion', 'terapeut', 'sanacion'],
  hosting: ['hosting', 'hospitality', 'welcom', 'guest', 'reception', 'housekeep', 'cleaning', 'laundry', 'hostel', 'hotel', 'booking', 'beds=', 'rooms=', 'hospital', 'huesped', 'recibir', 'bienvenid', 'limpieza', 'lavander', 'reserva', 'camas='],
  groups: ['facilitat', 'sociocra', 'conflict', 'mediation', 'nonviolent', 'governance', 'event plan', 'organizing events', 'organising events', 'host events', 'facilita', 'mediacion', 'gobernanza'],
  teaching: ['teach', 'workshop', 'mentor', 'educat', 'coach', 'lesson', 'classes', 'curriculum', 'ensen', 'taller', 'clases=', 'educacion', 'profesor'],
  business: ['entrepreneur', 'startup', 'business', 'project manage', 'fundrais', 'grant=', 'grants=', 'accounting', 'accountant', 'bookkeep', 'sales=', 'investor', 'finance', 'emprend', 'negocio', 'contabil', 'ventas=', 'recaudacion'],
  outdoors: ['camping', 'campsite', 'campground', 'hiking', 'trail', 'river', 'rewild', 'wildlife', 'bird', 'reforest', 'tree', 'sendero', 'senderismo', 'acampar', 'rio=', 'aves=', 'arbol'],
  safety: ['fire safety', 'firefight', 'first aid', 'nurse', 'paramedic', 'doctor=', 'lifeguard', 'safety', 'primeros auxilios', 'enfermer', 'bomber', 'seguridad'],
}

const plain = (s: string) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
const RULES = Object.entries(SUBJECTS).map(([subject, words]) => ({
  subject,
  // Longest first, so "food forest" is read before a shorter word inside it
  find: new RegExp(`(?<![\\p{L}\\p{N}])(?:${[...words].sort((a, b) => b.length - a.length).map(w => (w.endsWith('=') ? `${plain(w.slice(0, -1))}(?![\\p{L}\\p{N}])` : `${plain(w)}[\\p{L}]*`)).join('|')})`, 'gu'),
}))
// "I can't cook", "no me gusta cocinar", "never farmed": not something to offer
const NOT = /(?:^|[^\p{L}])(?:not|no|never|don['’]?t|can['’]?t|cannot|didn['’]?t|won['’]?t|without|nunca|sin|tampoco)(?:[^\p{L}.,;:!?\n]+[\p{L}'’]+){0,4}[^\p{L}.,;:!?\n]*$/u

/** The subjects in a text, each with the words it was found by, as they were written */
export function subjects(text: string): Map<string, string> {
  // One letter stays one letter, so a place in the plain text is the same place in what was written
  const as = [...text.normalize('NFC')], low = as.map(ch => plain(ch)[0] ?? ' ').join('')
  const out = new Map<string, string>()
  for (const { subject, find } of RULES) {
    for (const m of low.matchAll(find)) {
      if (NOT.test(low.slice(Math.max(0, m.index - 60), m.index))) continue
      out.set(subject, as.slice(m.index, m.index + m[0].length).join(''))
      break
    }
  }
  return out
}

/** What we know someone can or wants to do: subject → the word, and whether they picked it as a skill or wrote it */
export type Knows = Map<string, { word: string; as: 'skill' | 'wrote' }>
export function knows(skills: string[], texts: (string | null | undefined)[]): Knows {
  const out: Knows = new Map()
  for (const s of skills) for (const subject of subjects(s).keys()) if (!out.has(subject)) out.set(subject, { word: s, as: 'skill' })
  for (const t of texts) if (t) for (const [subject, word] of subjects(t)) if (!out.has(subject)) out.set(subject, { word, as: 'wrote' })
  return out
}

/** The first subject both share */
export function shared(k: Knows | undefined, about: Iterable<string>) {
  if (!k?.size) return null
  const hits = [...about].flatMap(s => k.get(s) ?? [])
  return hits.find(h => h.as === 'skill') ?? hits[0] ?? null
}
const circleOf = (x: Work, w: World) => w.circles.find(c => c.key === x.circle)?.name ?? ''
/** A website's name says nothing about the work: "list it on Booking.com" isn't for who likes to welcome guests */
const SITE = /[\p{L}\p{N}-]+\.(?:com|org|net|co|io)(?![\p{L}\p{N}])|hostelworld/giu
/** What the work itself says: "order wood" is for a carpenter, also when the farm asks for it. Its circle and the task it's part of are other reasons, and said as such */
export const subjectsOfWork = (x: Work) => [...subjects(x.title.replace(SITE, ' ')).keys()]
export const subjectsOfStep = (s: PathStep) => [...subjects([s.title, ...s.checks.map(c => c.label), s.why, s.unlocks].filter(Boolean).join('. ')).keys()]

/** Someone who arrives in the two weeks after the day looked at. `id` is null for someone with no account yet */
export interface Arrival { key: string; id: string | null; name: string; day: string }
/** Who comes, once each, on their first day. Someone here on the day itself isn't arriving */
export function arriving(nights: { day: string; profile_id: string | null; name?: string | null }[], day: string): Arrival[] {
  const key = (n: { profile_id: string | null; name?: string | null }) => n.profile_id ?? `n-${n.name}`
  const now = new Set(nights.filter(n => n.day === day).map(key))
  const out = new Map<string, Arrival>()
  for (const n of [...nights].sort((a, b) => a.day.localeCompare(b.day))) {
    if ((n.profile_id || n.name) && !now.has(key(n)) && !out.has(key(n))) out.set(key(n), { key: key(n), id: n.profile_id, name: n.name ?? '', day: n.day })
  }
  return [...out.values()]
}

/** What someone applied with, kept to what helps to find them something to do */
export interface Application { hours: number | null; skills: string[]; about: string; brings: string; wish: string }
/** A stay as the team reads it, with who is on it */
export interface StayRow {
  check_in: string | null; hours_per_week: number | null; skills: string[] | null; wish: string | null; answers: Record<string, unknown> | null
  stay_people: { profile_id: string | null; first_name: string | null; is_booker: boolean; is_child: boolean }[]
}
export interface BioRow { user_id: string; skills: string[] | null; interests: string[] | null }
const str = (v: unknown) => (typeof v === 'string' ? v.trim() : '')
/** The person who booked wrote the application: what it says is theirs, not of who comes along. By profile, else by first name and day */
export function applicationOf(a: { id: string | null; name: string; day?: string }, stays: StayRow[]): Application | null {
  const first = plain(a.name.trim().split(/\s+/)[0] ?? '')
  const mine = stays.filter(s => s.stay_people.some(p => p.is_booker && !p.is_child && (a.id ? p.profile_id === a.id : !p.profile_id && s.check_in === a.day && !!first && plain(str(p.first_name).split(/\s+/)[0]) === first)))
  // Two people of one name on one day: no guessing whose it is
  if (!mine.length || (!a.id && mine.length > 1)) return null
  const s = mine[0]
  return { hours: s.hours_per_week, skills: s.skills ?? [], about: str(s.answers?.about), brings: str(s.answers?.what_brings_you), wish: str(s.wish) }
}

/** Per profile what we know, from their applications and their profiles */
export function knowsAll(ids: Iterable<string>, stays: StayRow[], bios: BioRow[]): Map<string, Knows> {
  const bio = new Map(bios.map(b => [b.user_id, b]))
  return new Map([...ids].map(id => {
    const a = applicationOf({ id, name: '' }, stays), b = bio.get(id)
    return [id, knows([...(a?.skills ?? []), ...(b?.skills ?? []), ...(b?.interests ?? [])], [a?.brings, a?.about, a?.wish])]
  }))
}

export interface Fit { step: PathStep; /** An open task nobody has; null: the step itself, with something of their own */ work: Work | null; word: string; as: 'skill' | 'wrote'; /** Not what it says itself fits, but its circle or the task it's part of */ circle: string | null; parent: string | null }
const WEIGHT: Partial<Record<PathStep['state'], number>> = { now: 6, next: 5, slipping: 4, running: 3, later: 2, holds: 1 }
const free = (x: Work) => !x.ownerId && !x.ownerName && !x.others.length

/**
 * What each of them could take on, the soonest in the order first. One free task is offered to one person, whoever has
 * the best reason; a step that fits without a free task is offered as a place for something of their own
 */
export function fits(who: { key: string; id: string | null; knows: Knows }[], steps: PathStep[], work: Record<string, Work[]>, w: World, each = 2): Map<string, Fit[]> {
  const out = new Map<string, Fit[]>(who.map(p => [p.key, []]))
  const all: { p: string; f: Fit; score: number }[] = []
  const about = steps.filter(s => WEIGHT[s.state] && s.initiative_id).map(s => ({ s, name: [...subjects(s.title).keys()], own: subjectsOfStep(s), list: (work[s.initiative_id!] ?? []).filter(free).map(x => ({ x, of: subjectsOfWork(x), circle: circleOf(x, w) })) }))
  for (const p of who) for (const { s, name, own, list } of about) {
    for (const { x, of, circle } of list) {
      // Leading a task on the board takes an account
      if (x.kind === 'card' && !p.id) continue
      const own = shared(p.knows, of), part = own ?? shared(p.knows, subjects(x.parent ?? '').keys()), hit = part ?? shared(p.knows, subjects(circle).keys())
      if (hit) all.push({ p: p.key, f: { step: s, work: x, ...hit, circle: part ? null : circle, parent: !own && part ? x.parent : null }, score: WEIGHT[s.state]! * 10 + (own ? 5 : -45) + (hit.as === 'skill' ? 2 : 0) })
    }
    // A step named after it is a better place than one that only mentions it
    const named = shared(p.knows, name), hit = named ?? shared(p.knows, own)
    if (hit) all.push({ p: p.key, f: { step: s, work: null, ...hit, circle: null, parent: null }, score: WEIGHT[s.state]! * 10 + (named ? 2 : -50) + (hit.as === 'skill' ? 1 : 0) })
  }
  const gone = new Set<string>()
  // First everyone's best, then the next: nobody gets two while another could still have one
  for (let round = 0; round < each; round++) for (const { p, f } of all.sort((a, b) => b.score - a.score)) {
    const mine = out.get(p)!
    if (mine.length > round || (f.work && gone.has(f.work.id)) || mine.some(m => m.step.id === f.step.id && (!m.work || !f.work))) continue
    mine.push(f)
    if (f.work) gone.add(f.work.id)
  }
  return out
}
