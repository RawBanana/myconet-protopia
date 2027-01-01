import type { SupabaseClient } from '@supabase/supabase-js'

/**
 * Data gaps: what the portal doesn't know yet (instance/migrations/20270227900000_protopia_data_gaps.sql). The database
 * finds them, asks on WhatsApp and fills in the answers; this reads the list and words it. Reads run with the viewer's
 * own session: the team gets everything, anyone else only what is missing about themselves.
 */
export type GapKind = 'email' | 'phone' | 'leaving' | 'diet' | 'birthday' | 'event_lead' | 'event_people' | 'event_price' | 'project_lead' | 'step_lead' | 'stay_price' | 'stay_price_check' | 'stay_paid' | 'project_place' | 'other'
export type GapStatus = 'open' | 'asked' | 'check' | 'answered' | 'skipped' | 'gone'

export interface Gap {
  id: string; kind: GapKind; about: string; question: string | null; priority: number; status: GapStatus
  profile_id: string | null; year_item_id: string | null; initiative_id: string | null; step_id: string | null; stay_id: string | null
  asked_to: string | null; asked_at: string | null; tries: number
  answer: string | null; answered_by: string | null; answered_at: string | null; via: 'portal' | 'whatsapp' | null
}
export interface GapSettings { whatsapp_on: boolean; ask_from: string; ask_until: string; ask_self: boolean; per_day: number; ask_people: string[]; ask_plans: string[] }
/** Someone on the team's WhatsApp list; `cannot`: why they can't be asked right now, in words */
export interface GapPerson { user_id: string; name: string; cannot: string | null }

/** One thing said on WhatsApp by someone who may say anything there (20270228900000): where it went, or still to sort */
export interface Capture {
  id: string; kind: string; said: string; label: string; place: string | null; link: string | null; status: 'saved' | 'confirm' | 'to_sort'; created_at: string
  /** What it saved: the gap, the person */
  made_id: string | null
  /** A correction: which detail, and what it is now */
  new: { field?: string; value?: unknown } | null
}
/** Someone to choose: a lead, whose details, who does it */
export interface Person { id: string; name: string }

/** Still missing: nobody asked, a question out, or an answer someone must read */
export const OPEN: GapStatus[] = ['open', 'asked', 'check']

export const KIND_LABEL: Record<GapKind, string> = {
  email: 'Email', phone: 'WhatsApp number', leaving: 'Leaving date', diet: 'What they eat', birthday: 'Birthday', event_lead: 'Lead', event_people: 'Number of people', event_price: 'Price', project_lead: 'Lead', step_lead: 'Lead', stay_price: 'Agreed total', stay_price_check: 'Is the total agreed?', stay_paid: 'Payment', project_place: 'Place in the order', other: 'Question',
}
/** "No email", for a badge beside a person's name */
export const MISSING_LABEL: Record<GapKind, string> = {
  email: 'No email', phone: 'No WhatsApp number', leaving: 'No leaving date', diet: 'Diet unknown', birthday: 'Birthday unknown', event_lead: 'No lead', event_people: 'No number of people', event_price: 'No price', project_lead: 'No lead', step_lead: 'No lead', stay_price: 'No agreed price', stay_price_check: 'Price to confirm', stay_paid: 'Payment not recorded', project_place: 'No place in the order', other: 'Question open',
}
export const PLACEHOLDER: Record<GapKind, string> = {
  email: 'name@example.com', phone: '+506 8888 7777', leaving: '', diet: '', birthday: '', event_lead: 'First name', event_people: '40', event_price: '$450 per person', project_lead: 'First name', step_lead: 'First name', stay_price: '$450 for the whole stay, or nothing', stay_price_check: 'yes, or the right total', stay_paid: 'yes, no, or how much', project_place: 'now, next, at the end, or a step’s name', other: 'Your answer',
}
/** The words data_gap_answer understands for a diet (private.gap_read_diet) */
export const DIETS = [
  { value: 'everything', label: 'Everything' }, { value: 'vegetarian', label: 'Vegetarian' }, { value: 'vegan', label: 'Vegan' },
  { value: 'gluten free', label: 'Gluten free' }, { value: 'dairy free', label: 'Dairy free' },
]
/** Several diets at once ("vegan and gluten free"); Everything stands alone, and vegan replaces vegetarian */
export function toggleDietWord(value: string, word: string): string {
  const now = value ? value.split(' and ') : []
  if (word === 'everything') return now.includes('everything') ? '' : 'everything'
  let next = now.includes(word) ? now.filter(w => w !== word) : [...now.filter(w => w !== 'everything'), word]
  if (word === 'vegan' && next.includes('vegan')) next = next.filter(w => w !== 'vegetarian')
  if (word === 'vegetarian' && next.includes('vegetarian')) next = next.filter(w => w !== 'vegan')
  return DIETS.map(d => d.value).filter(w => next.includes(w)).join(' and ')
}

/** A diet answer in parts: the diets, something else they don't eat (null while Other is off) and their allergies */
export interface DietAnswer { words: string; other: string | null; allergies: string }
/** "vegan and gluten free; other: no cilantro; allergies: peanuts", the way the database reads it */
export function readDietAnswer(value: string): DietAnswer {
  // Only the start is trimmed, so a space being typed stays
  const parts = value.split(';').map(p => p.trimStart())
  const tagged = (tag: string) => parts.find(p => p.toLowerCase().startsWith(`${tag}:`))
  const other = tagged('other'), allergies = tagged('allergies')
  return {
    words: parts.filter(p => p.trim() && p !== other && p !== allergies).map(p => p.trim()).join(' and '),
    other: other === undefined ? null : other.slice(6).trimStart(),
    allergies: allergies === undefined ? '' : allergies.slice(10).trimStart(),
  }
}
export function writeDietAnswer(a: DietAnswer): string {
  const clean = (t: string) => t.replace(/;/g, ',').replace(/\s+/g, ' ')
  return [a.words, a.other !== null && `other: ${clean(a.other)}`, a.allergies && `allergies: ${clean(a.allergies)}`].filter(Boolean).join('; ')
}
/** Ready to save: a diet chosen, or Other with words */
export const dietReady = (a: DietAnswer) => !!a.words || !!a.other?.trim()

const GROUPS = [
  { key: -1, title: 'Prices and payments' },
  { key: 0, title: 'The next steps' },
  { key: 1, title: 'People here now' }, { key: 2, title: 'Arriving in the next two weeks' }, { key: 6, title: 'Arriving later' }, { key: 3, title: 'Events' }, { key: 4, title: 'Projects' }, { key: 5, title: 'Later steps and other questions' },
]
const KIND_ORDER: GapKind[] = ['stay_paid', 'stay_price_check', 'stay_price', 'email', 'leaving', 'diet', 'phone', 'birthday', 'event_lead', 'event_people', 'event_price', 'project_lead', 'project_place', 'step_lead', 'other']
// Leads and questions of the order of events come first while their step is next
const groupOf = (x: Gap) => x.stay_id ? -1 : x.kind === 'step_lead' || x.kind === 'other' ? (x.priority === 1 ? 0 : 5) : x.kind === 'birthday' ? x.priority : Math.min(x.priority, 5)

/** Missing about someone who is here now: ask them in person */
export const isHere = (x: Pick<Gap, 'kind' | 'priority' | 'stay_id'>) => !x.stay_id && x.kind !== 'step_lead' && x.kind !== 'other' && x.priority === 1
/** The group "People here now", and the address that opens the page on it */
export const HERE = 1
export const HERE_HREF = '/data-gaps?show=here#gaps'

/** Who to walk over to, and what to ask, for Today: the one with most to answer first */
export function hereLine(gaps: Pick<Gap, 'kind' | 'about' | 'priority' | 'profile_id' | 'stay_id'>[]): { title: string; who: { about: string; asks: string }[]; more: number } | null {
  const by = new Map<string, { about: string; own: boolean; kinds: GapKind[] }>()
  for (const x of gaps.filter(isHere)) {
    const key = x.profile_id ?? x.about
    const who = by.get(key) ?? { about: x.about, own: !!x.profile_id, kinds: [] }
    who.kinds.push(x.kind)
    by.set(key, who)
  }
  // Someone with a profile is asked for their birthday on their own Today, so that alone is no reason to walk over
  for (const [key, who] of by) if (who.own && who.kinds.every(k => k === 'birthday')) by.delete(key)
  const people = [...by.values()].sort((a, b) => b.kinds.length - a.kinds.length || a.about.localeCompare(b.about))
  if (!people.length) return null
  return {
    title: people.length === 1 ? 'Ask 1 person who is here now' : `Ask ${people.length} people who are here now`,
    who: people.slice(0, 2).map(p => ({ about: p.about, asks: p.kinds.sort((a, b) => KIND_ORDER.indexOf(a) - KIND_ORDER.indexOf(b)).map(k => ASK[k] ?? 'a question').join(', ') })),
    more: Math.max(0, people.length - 2),
  }
}
const ASK: Partial<Record<GapKind, string>> = { email: 'email address', phone: 'WhatsApp number', leaving: 'leaving date', diet: 'what they eat', birthday: 'birthday' }

export interface Subject { key: string; about: string; gaps: Gap[] }
/** The open gaps as people read them: by where they are, then one block per person or event with all it's missing */
export function grouped(gaps: Gap[]): { key: number; title: string; subjects: Subject[] }[] {
  return GROUPS.map(g => {
    const bySubject = new Map<string, Subject>()
    for (const x of gaps) {
      if (!OPEN.includes(x.status) || groupOf(x) !== g.key) continue
      const key = x.stay_id ?? x.profile_id ?? x.year_item_id ?? x.initiative_id ?? x.step_id ?? `${x.kind === 'other' ? x.id : x.about}`
      const s = bySubject.get(key) ?? { key, about: x.about, gaps: [] }
      s.gaps.push(x)
      bySubject.set(key, s)
    }
    const subjects = [...bySubject.values()].sort((a, b) => b.gaps.length - a.gaps.length || a.about.localeCompare(b.about))
    for (const s of subjects) s.gaps.sort((a, b) => KIND_ORDER.indexOf(a.kind) - KIND_ORDER.indexOf(b.kind))
    return { ...g, subjects }
  }).filter(g => g.subjects.length)
}

export const LEADS: GapKind[] = ['event_lead', 'project_lead', 'step_lead']
/** Where the rest of it is, to look something up before answering */
export function openLink(g: Gap): { href: string; label: string } | null {
  if (g.stay_id) return { href: `/admin/stays/${g.stay_id}`, label: 'Open the stay' }
  if (g.profile_id) return { href: `/people/${g.profile_id}`, label: 'Open the person' }
  if (g.year_item_id) return { href: '/calendar/year', label: 'Open the year' }
  if (g.initiative_id) return { href: `/operations/projects/${g.initiative_id}`, label: 'Open the project' }
  if (g.step_id) return { href: '/order', label: 'Open the order' }
  return null
}

/** The question about yourself, for your own dashboard */
export function ownQuestion(kind: GapKind): string {
  switch (kind) {
    case 'email': return 'What is your email address?'
    case 'phone': return 'What is your WhatsApp number, with the country code?'
    case 'leaving': return 'What day do you leave?'
    case 'diet': return 'What do you eat?'
    case 'birthday': return 'When is your birthday?'
    default: return 'Can you answer this?'
  }
}

const COLS = 'id, kind, about, question, priority, status, profile_id, year_item_id, initiative_id, step_id, stay_id, asked_to, asked_at, tries, answer, answered_by, answered_at, via'

export async function readGaps(db: SupabaseClient): Promise<Gap[]> {
  // What is still missing, and what was answered or left out lately
  const since = new Date(Date.now() - 14 * 864e5).toISOString()
  const [open, done] = await Promise.all([
    db.from('data_gaps').select(COLS).in('status', OPEN).order('priority').limit(500),
    db.from('data_gaps').select(COLS).in('status', ['answered', 'skipped']).gte('answered_at', since).order('answered_at', { ascending: false }).limit(60),
  ])
  if (open.error || done.error) throw new Error((open.error ?? done.error)!.message)
  return [...open.data, ...done.data] as Gap[]
}
/** Everything still to sort, and what was saved in the last week. Nothing for anyone but admins, or before the table exists */
export async function readCaptures(db: SupabaseClient): Promise<Capture[]> {
  const cols = 'id, kind, said, label, place, link, status, created_at, made_id, new'
  const [sort, saved] = await Promise.all([
    db.from('whatsapp_captures').select(cols).in('status', ['to_sort', 'confirm']).order('created_at', { ascending: false }).limit(200),
    db.from('whatsapp_captures').select(cols).eq('status', 'saved').gte('created_at', new Date(Date.now() - 7 * 864e5).toISOString()).order('created_at', { ascending: false }).limit(50),
  ])
  return [...(sort.data ?? []), ...(saved.data ?? [])] as Capture[]
}
/** The full question of each open price and payment, by gap id: it holds the amount and the dates. Empty before 20270405900000 */
export async function readQuestions(db: SupabaseClient): Promise<Record<string, string>> {
  const { data } = await db.rpc('data_gap_questions')
  return Object.fromEntries(((data ?? []) as { id: string; question: string }[]).map(x => [x.id, onPage(x.question)]))
}
/** The WhatsApp question without how to reply: the page has buttons for that */
export const onPage = (q: string) => { const t = q.replace(/\s*Say (yes|"yes")[^.]*\.$/, ''); return t.charAt(0).toUpperCase() + t.slice(1) }
export async function readPeople(db: SupabaseClient): Promise<Person[]> {
  const [people, tests] = await Promise.all([
    db.from('user_profiles').select('id, first_name, last_name').eq('approved', true).not('first_name', 'is', null).order('first_name').limit(1000),
    db.from('presence').select('profile_id').eq('presence', 'test'),
  ])
  const test = new Set((tests.data ?? []).map(x => x.profile_id))
  return (people.data ?? []).map(p => ({ id: p.id as string, name: [p.first_name, p.last_name].map(x => (x ?? '').trim()).filter(Boolean).join(' ') })).filter(p => p.name && !test.has(p.id))
}
export async function readGapSettings(db: SupabaseClient): Promise<GapSettings | null> {
  const { data, error } = await db.from('data_gap_settings').select('whatsapp_on, ask_from, ask_until, ask_self, per_day, ask_people, ask_plans').maybeSingle()
  if (error) throw new Error(error.message)
  return data as GapSettings | null
}
export async function readGapPeople(db: SupabaseClient): Promise<GapPerson[]> {
  const { data, error } = await db.rpc('data_gap_people')
  if (error) throw new Error(error.message)
  return (data ?? []) as GapPerson[]
}

const TIME = /^([01]\d|2[0-3]):[0-5]\d(:\d\d)?$/
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
/** Only the settings that were sent, checked */
export function cleanSettings(raw: unknown): Partial<GapSettings> {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
  const out: Partial<GapSettings> = {}
  if (typeof r.whatsapp_on === 'boolean') out.whatsapp_on = r.whatsapp_on
  if (typeof r.ask_self === 'boolean') out.ask_self = r.ask_self
  for (const k of ['ask_from', 'ask_until'] as const) if (k in r) {
    if (typeof r[k] !== 'string' || !TIME.test(r[k])) throw new Error('Give the time as HH:MM.')
    out[k] = r[k]
  }
  if ('per_day' in r) {
    const n = Number(r.per_day)
    if (!Number.isInteger(n) || n < 1 || n > 20) throw new Error('Between 1 and 20 questions a day.')
    out.per_day = n
  }
  for (const k of ['ask_people', 'ask_plans'] as const) if (k in r) {
    const v = r[k]
    if (!Array.isArray(v) || !v.every(x => typeof x === 'string' && UUID.test(x))) throw new Error('Choose people from the list.')
    out[k] = [...new Set(v as string[])]
  }
  return out
}
