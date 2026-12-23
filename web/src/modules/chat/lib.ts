/** The community chat's shapes and the small decisions the page makes (instance/migrations/20270221900000_protopia_chat.sql) */

export type Audience = 'community' | 'arriving' | 'here' | 'team'
export type NotifyLevel = 'all' | 'mentions' | 'off'

export interface Topic {
  id: string; slug: string; name: string; about: string; audience: Audience
  /** The portal may read this topic to find ideas; the page says so to everyone in it */
  portalReads: boolean
  sort: number; notify: NotifyLevel; seen: number; unread: number; mentions: number
  last: { id: number; name: string; mine: boolean; body: string; at: string } | null
}
export interface ChatHome { me: string; admin: boolean; access: Audience[]; topics: Topic[] }

export interface Message {
  id: number; topic: string; author: string; name: string; avatar: string | null
  body: string; at: string; edited: boolean; removed: boolean; ref: string
  reply: { id: number; name: string; body: string; removed: boolean } | null
  mentions: { id: string; name: string }[]
  reactions: { emoji: string; n: number; mine: boolean; names: string[] }[]
  reports: number
  /** Only in the sender's browser, until the server answers */
  state?: 'sending' | 'failed'
}
export interface Person { id: string; name: string; avatar: string | null }

export const AUDIENCES: { key: Audience; label: string; line: string }[] = [
  { key: 'community', label: 'Everyone', line: 'Everyone who joined the portal or has a stay' },
  { key: 'arriving', label: 'Coming or here', line: 'People with a confirmed stay, coming or here, and the team' },
  { key: 'here', label: 'On site', line: 'People on site now, and the team' },
  { key: 'team', label: 'Team', line: 'Circle leads, task leads and admins' },
]
export const audienceOf = (a: Audience) => AUDIENCES.find(x => x.key === a) ?? AUDIENCES[0]

/** What people can react with; the database accepts only these (chat_react). Written as codes: they are words people send,
 *  not interface icons */
export const REACTIONS = ['\u{1F44D}', '\u2764\uFE0F', '\u{1F602}', '\u{1F525}', '\u{1F64F}', '\u{1F389}']

/** Newer rows over older ones, in order. A message still being sent gives way to the saved one with the same ref */
export function merge(have: Message[], got: Message[]): Message[] {
  const refs = new Set(got.map(m => m.ref))
  const byId = new Map(have.filter(m => !(m.state && refs.has(m.ref))).map(m => [m.id, m]))
  for (const m of got) byId.set(m.id, m)
  // Being sent: a negative number, always last, in the order they were written
  return [...byId.values()].sort((a, b) => (a.id < 0 ? 1 : 0) - (b.id < 0 ? 1 : 0) || (a.id < 0 ? b.id - a.id : a.id - b.id))
}

/** The same person writing again within five minutes: no second name and photo */
export function follows(prev: Message | undefined, m: Message): boolean {
  return !!prev && prev.author === m.author && !m.reply && +new Date(m.at) - +new Date(prev.at) < 5 * 60_000
}

export type Piece = { kind: 'text' | 'link' | 'mention'; text: string }

/** A message's text with its links and the names it mentions */
export function pieces(body: string, names: string[]): Piece[] {
  const out: Piece[] = []
  const quoted = names.filter(Boolean).sort((a, b) => b.length - a.length).map(n => n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
  const find = new RegExp(`https?://[^\\s<>"]+${quoted.length ? `|@(?:${quoted.join('|')})(?![\\p{L}\\p{N}])` : ''}`, 'gu')
  let at = 0
  for (const hit of body.matchAll(find)) {
    let text = hit[0]
    const link = !text.startsWith('@')
    // The full stop or bracket after a link isn't part of it
    if (link) {
      text = text.replace(/[.,;:!?'"]+$/, '')
      if (text.endsWith(')') && !text.includes('(')) text = text.slice(0, -1)
    }
    if (hit.index > at) out.push({ kind: 'text', text: body.slice(at, hit.index) })
    out.push({ kind: link ? 'link' : 'mention', text })
    at = hit.index + text.length
  }
  if (at < body.length) out.push({ kind: 'text', text: body.slice(at) })
  return out
}

/** The "@na" being typed just before the cursor, or null */
export function mentionAt(text: string, cursor: number): { from: number; query: string } | null {
  const m = /(^|\s)@([\p{L}\p{N}'’-]*(?: [\p{L}\p{N}'’-]*)?)$/u.exec(text.slice(0, cursor))
  return m ? { from: m.index + m[1].length, query: m[2].toLowerCase() } : null
}

/** The chosen people whose "@Name" is still in the text when it's sent */
export const mentioned = (text: string, chosen: Person[]): string[] =>
  [...new Set(chosen.filter(p => text.includes(`@${p.name}`)).map(p => p.id))]

/** The model's answer as a clean list of ideas: at most five, short, no repeats */
export function ideasFrom(answer: string): string[] {
  const c = answer.replace(/<think>[\s\S]*?<\/think>/g, '')
  const from = c.indexOf('['), to = c.lastIndexOf(']')
  if (from < 0 || to < from) return []
  try {
    const list = JSON.parse(c.slice(from, to + 1)) as unknown
    if (!Array.isArray(list)) return []
    return [...new Set(list.filter((x): x is string => typeof x === 'string').map(x => x.trim().slice(0, 400)).filter(x => x.length > 8))].slice(0, 5)
  } catch { return [] }
}
