/** The community chat's shapes and the small decisions the page makes (instance/migrations/20270221900000_protopia_chat.sql,
 *  20270412900000_protopia_chat_2.sql, 20270416900000_protopia_chat_groups.sql, 20270423900000_protopia_chat_inbox.sql,
 *  20270504900000_protopia_chat_group_kinds.sql, 20270510900000_protopia_chat_files.sql) */

export type Audience = 'community' | 'arriving' | 'here' | 'team' | 'group'
/** Who gets into a group: who someone adds, everyone in the community, also people from outside by a link, or just two people */
export type GroupKind = 'private' | 'open' | 'outside' | 'direct'
export type NotifyLevel = 'all' | 'mentions' | 'off'

export interface Topic {
  id: string; slug: string; name: string; about: string; audience: Audience
  /** The portal may read this topic, for ideas and for what needs someone; the page says so to everyone in it */
  portalReads: boolean
  /** A group: how many people are in it, and whether you look after it */
  people?: number | null; owner?: boolean
  kind?: GroupKind | null
  /** Only who looks after it writes; the rest read */
  leadsWrite?: boolean
  /** A chat between two: the other one's photo */
  face?: { id: string; avatar: string | null } | null
  sort: number; notify: NotifyLevel; seen: number; unread: number; mentions: number
  last: { id: number; name: string; mine: boolean; body: string; at: string } | null
}
/** `filesFull`: for admins, how full the place for photos and voice notes is, in percent, from 80 on. `access` is empty for someone from outside: they only have the groups they were let into. `openGroups`: how many they could join */
export interface ChatHome { me: string; admin: boolean; access: Audience[]; topics: Topic[]; openGroups?: number; blocked?: string[]; filesFull?: number | null }

/** A GIF in a message: where its library keeps it, never a copy */
export interface Gif { url: string; w: number; h: number; alt: string }

/** A photo or a voice note. Its bytes come from /api/chat/file/<message>; `gone`: no longer kept. `wave`: a digit for each bar */
export type ChatFile = { gone?: boolean } & ({ kind: 'photo'; w: number; h: number } | { kind: 'voice'; secs: number; wave: string })

export interface Message {
  id: number; topic: string; author: string; name: string; avatar: string | null
  body: string; at: string; edited: boolean; removed: boolean; ref: string
  reply: { id: number; name: string; body: string; removed: boolean } | null
  mentions: { id: string; name: string }[]
  gif?: Gif | null
  file?: ChatFile | null
  /** By someone you blocked: the database leaves the words out */
  blocked?: boolean
  reactions: { emoji: string; n: number; mine: boolean; names: string[] }[]
  reports: number
  /** Only on reported messages: a group's name, for an admin who isn't in it */
  topicName?: string
  /** Only in the sender's browser, until the server answers */
  state?: 'sending' | 'failed'
}
export interface Person { id: string; name: string; avatar: string | null }
export interface Member extends Person { owner: boolean; outside?: boolean }
export interface OpenGroup { id: string; name: string; about: string; people: number }

export const AUDIENCES: { key: Audience; label: string; line: string }[] = [
  { key: 'community', label: 'Everyone', line: 'Everyone who joined the portal or has a stay' },
  { key: 'arriving', label: 'Coming or here', line: 'People with a confirmed stay, coming or here, and the team' },
  { key: 'here', label: 'On site', line: 'People on site now, and the team' },
  { key: 'team', label: 'Team', line: 'Circle leads, task leads and admins' },
]
/** Not one of the choices for a topic: people start groups themselves */
const GROUP = { key: 'group' as Audience, label: 'Group', line: 'Only the people in the group' }
export const audienceOf = (a: Audience) => (a === 'group' ? GROUP : AUDIENCES.find(x => x.key === a) ?? AUDIENCES[0])
/** Who is in a topic, in a word or two */
export const whoIn = (t: Topic) => (t.kind === 'direct' ? 'Only the two of you' : t.audience === 'group' ? `${t.people ?? 1} ${t.people === 1 ? 'person' : 'people'}` : audienceOf(t.audience).label)
/** May this person write here? The database decides; this only hides the box */
export const mayWrite = (t: Topic) => !t.leadsWrite || !!t.owner
/** The groups someone can start, in the order they're offered */
export const KINDS: { key: Exclude<GroupKind, 'direct'>; label: string; line: string }[] = [
  { key: 'private', label: 'A private group', line: 'Only the people you add' },
  { key: 'open', label: 'An open group', line: 'Everyone in the community can find it and join' },
  { key: 'outside', label: 'A group with people from outside', line: 'Guests, partners, friends. They come in by a link and see only this group' },
]
/** The code in a group's link (/chat/invite/<code>), or null when it can't be one */
export const inviteCode = (x: unknown): string | null => (typeof x === 'string' && /^[0-9a-f]{64}$/.test(x) ? x : null)
/** Your groups, the one written in last first */
export const groupsOf = (all: Topic[]) => all.filter(t => t.audience === 'group').sort((a, b) => (b.last?.id ?? Infinity) - (a.last?.id ?? Infinity) || a.name.localeCompare(b.name))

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

/** Why a message needs someone */
export type Why = 'question' | 'problem' | 'request'
const WHYS: Why[] = ['question', 'problem', 'request']
/** A message the portal marked for the team's inbox (chat_inbox): words from the chat, never a copy */
export interface ChatItem {
  id: number; topic: string; topicName: string; slug: string; why: Why; state: 'open' | 'answered' | 'done'
  author: string; name: string; body: string; at: string
  /** Who answered or handled it; null when the portal saw the answer itself */
  by: string | null
}

/** A message as the portal reads it: `who` is a number, never a name */
export interface ReadRow { id: number; who: number; at: string; answers: number | null; body: string; new: boolean }

/** Wait until a talk has gone quiet, so an answer that comes at once isn't missed; but no longer than two hours */
export function readyToRead(rows: ReadRow[], now: number): boolean {
  const fresh = rows.filter(r => r.new).map(r => Date.parse(r.at))
  return fresh.length > 0 && (now - Math.max(...fresh) >= 20 * 60_000 || now - Math.min(...fresh) >= 2 * 3_600_000)
}

export interface Found { ideas: string[]; important: { id: number; why: Why }[]; answered: number[] }
/** The model's answer, cleaned: at most five ideas, only new messages as important, only open ones as answered. Null when it can't be read */
export function foundIn(answer: string, fresh: number[], open: number[]): Found | null {
  const c = answer.replace(/<think>[\s\S]*?<\/think>/g, '')
  const from = c.indexOf('{'), to = c.lastIndexOf('}')
  if (from < 0 || to < from) return null
  let got: Record<string, unknown>
  try { got = JSON.parse(c.slice(from, to + 1)) } catch { return null }
  const list = (x: unknown) => (Array.isArray(x) ? x : []) as unknown[]
  const ideas = list(got.ideas).filter((x): x is string => typeof x === 'string').map(x => x.trim().slice(0, 400)).filter(x => x.length > 8)
  const important = new Map<number, Why>()
  for (const x of list(got.important) as ({ id?: unknown; why?: unknown } | null)[]) {
    const id = Number(x?.id), why = x?.why as Why
    if (fresh.includes(id) && WHYS.includes(why) && !important.has(id)) important.set(id, why)
  }
  return {
    ideas: [...new Set(ideas)].slice(0, 5),
    important: [...important].map(([id, why]) => ({ id, why })).slice(0, 10),
    answered: [...new Set(list(got.answered).map(Number))].filter(id => open.includes(id)),
  }
}

/** A GIF's picture from a link someone pasted on its own (GIPHY's page or picture, KLIPY's picture), or null */
export function gifLink(text: string): string | null {
  const t = text.trim()
  if (/^https:\/\/(static\d*\.klipy\.com|media\d*\.giphy\.com)\/[^\s"<>]+$/.test(t)) return t
  const page = /^https:\/\/(?:www\.)?giphy\.com\/gifs\/(?:[^/\s?#]*-)?([A-Za-z0-9]{6,})\/?(?:[?#]\S*)?$/.exec(t)
  return page ? `https://media.giphy.com/media/${page[1]}/giphy.gif` : null
}

type File = { url?: unknown; width?: unknown; height?: unknown }
export interface FoundGif { id: string; small: Gif; send: Gif }
/** KLIPY's answer to a search, in its own order (docs.klipy.com/gifs-api). The addresses stay exactly as given */
export function klipyGifs(answer: unknown): { gifs: FoundGif[]; more: boolean } {
  const page = (answer as { data?: { data?: unknown; has_next?: unknown } } | null)?.data
  const rows = Array.isArray(page?.data) ? page.data as { id?: unknown; slug?: unknown; title?: unknown; file?: Record<string, Record<string, File>> }[] : []
  const gifs = rows.flatMap(r => {
    const pick = (...sizes: string[]): Gif | null => {
      for (const s of sizes) for (const kind of ['webp', 'gif']) {
        const f = r.file?.[s]?.[kind]
        if (typeof f?.url === 'string' && Number(f.width) > 0 && Number(f.height) > 0) {
          return { url: f.url, w: Math.round(Number(f.width)), h: Math.round(Number(f.height)), alt: typeof r.title === 'string' ? r.title.slice(0, 200) : '' }
        }
      }
      return null
    }
    const small = pick('sm', 'xs', 'md', 'hd'), send = pick('md', 'sm', 'hd', 'xs')
    return small && send ? [{ id: String(r.slug ?? r.id ?? send.url), small, send }] : []
  })
  return { gifs, more: page?.has_next === true }
}

/** A message in one line, for a quote (private.chat_words says the same) */
export const inShort = (m: Pick<Message, 'body' | 'gif' | 'file'>): string =>
  m.body.slice(0, 160) || (m.gif ? 'GIF' : m.file?.kind === 'photo' ? 'Photo' : m.file?.kind === 'voice' ? 'Voice note' : '')

/** What an admin reads when photos and voice notes fill their place; null while there's room */
export const filesLine = (full: number | null | undefined): { title: string; line: string } | null => (!full ? null
  : full >= 100 ? { title: 'The chat has no room for new photos', line: 'Photos and voice notes are refused, writing goes on. Make more room, or remove some' }
  : { title: `Photos in the chat: ${full}% full`, line: 'Once it’s full, new photos and voice notes are refused' })

/** Who is typing, in words: "Ana is typing", "Ana and Leo are typing", "3 people are typing" */
export function typingWords(names: string[]): string {
  const first = names.map(n => n.split(' ')[0])
  return !first.length ? '' : first.length === 1 ? `${first[0]} is typing` : first.length === 2 ? `${first[0]} and ${first[1]} are typing` : `${first.length} people are typing`
}

/** A private chat with the assistant */
export interface AiChat { id: string; title: string; at: string }
export interface AiMessage { id: number; role: 'user' | 'assistant'; body: string }
