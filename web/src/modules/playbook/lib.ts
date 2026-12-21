/**
 * The Playbook's words and rules shared by its pages, its editor and its API. Who reads what is decided by the
 * database (instance/migrations/20270213900000_protopia_playbook.sql); nothing here widens it.
 */
export type Audience = 'everyone' | 'residents' | 'team'

export interface PlaybookPage {
  id: string; slug: string; section: string; title: string; summary: string; body: string
  audience: Audience; sort: number; updated_at: string
}
export type PlaybookEntry = Omit<PlaybookPage, 'body'>
export interface PlaybookVersion {
  id: number; title: string; section: string; summary: string; body: string; audience: Audience; sort: number; written_at: string
}

/** In reading order: the public layer first */
export const AUDIENCES: { id: Audience; label: string; title: string; help: string }[] = [
  { id: 'everyone', label: 'Everyone', title: 'Visiting and staying', help: 'Public: visitors read it without an account' },
  { id: 'residents', label: 'Residents', title: 'Living here', help: 'People with a confirmed stay, and the team' },
  { id: 'team', label: 'Team', title: 'Running the place', help: 'Circle leads, project leads and admins' },
]
export const audienceOf = (id: Audience) => AUDIENCES.find(a => a.id === id)!

export const LIMITS = { section: 80, title: 120, summary: 240, body: 60_000 }

/** "Kitchen & meals" → "kitchen-meals" */
export const slugify = (text: string) =>
  text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 80).replace(/-+$/, '')

const plain = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()

/** Pages with every word asked for, best first: words in the title or summary count more than in the text */
export function searchPages<T extends Pick<PlaybookPage, 'title' | 'summary' | 'section' | 'body'>>(pages: T[], query: string): T[] {
  const words = plain(query).split(/[^a-z0-9]+/).filter(Boolean)
  if (!words.length) return pages
  return pages
    .map(p => {
      const head = plain(`${p.title} ${p.summary} ${p.section}`), body = plain(p.body)
      return { p, all: words.every(w => head.includes(w) || body.includes(w)), score: words.filter(w => head.includes(w)).length }
    })
    .filter(x => x.all)
    .sort((a, b) => b.score - a.score)
    .map(x => x.p)
}

/** The layers with their sections, in order; a section sits where its first page does */
export function grouped<T extends PlaybookEntry>(pages: T[]): { audience: Audience; sections: { name: string; pages: T[] }[] }[] {
  const sorted = [...pages].sort((a, b) => a.sort - b.sort || a.title.localeCompare(b.title))
  return AUDIENCES.map(a => {
    const sections = new Map<string, T[]>()
    for (const p of sorted) if (p.audience === a.id) sections.set(p.section, [...(sections.get(p.section) ?? []), p])
    return { audience: a.id, sections: [...sections].map(([name, list]) => ({ name, pages: list })) }
  }).filter(g => g.sections.length)
}

export interface PageInput { slug: string; section: string; title: string; summary: string; body: string; audience: Audience; sort: number }

/** What the editor sent, checked; a string says what's wrong */
export function readInput(raw: unknown): PageInput | string {
  const b = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
  const text = (k: string) => (typeof b[k] === 'string' ? (b[k] as string).trim() : '')
  const title = text('title'), section = text('section'), summary = text('summary'), body = text('body')
  if (!title) return 'Give the page a title.'
  if (!section) return 'Say which section it goes in.'
  for (const [name, value] of Object.entries({ title, section, summary, body })) {
    const max = LIMITS[name as keyof typeof LIMITS]
    if (value.length > max) return `The ${name === 'body' ? 'text' : name} is too long (${max} characters at most).`
  }
  const audience = AUDIENCES.find(a => a.id === b.audience)?.id
  if (!audience) return 'Choose who can read it.'
  const slug = slugify(text('slug') || title)
  if (!slug || slug === 'edit') return 'Use another title: the address can’t be made from this one.'
  const sort = Number(b.sort)
  return { slug, section, title, summary, body, audience, sort: Number.isInteger(sort) && sort >= 0 && sort <= 1_000_000 ? sort : 1000 }
}
