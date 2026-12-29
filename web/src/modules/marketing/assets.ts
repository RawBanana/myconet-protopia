/**
 * Marketing assets (tables `marketing_folders`, `marketing_assets`, private bucket `marketing`; instance migration
 * 20270415900000): the words and rules both the page and the public address use.
 */
export type AssetStatus = 'draft' | 'approved' | 'posted'
export interface Folder { id: string; name: string; parent_id: string | null; created_by: string | null }
export interface Asset {
  id: string
  folder_id: string
  name: string
  path: string
  small_path: string | null
  bytes: number
  width: number | null
  height: number | null
  caption: string | null
  status: AssetStatus
  posted_where: string | null
  posted_on: string | null
  public_link: boolean
  /** Why we have it, in our own words */
  reason: string | null
  uses: string[]
  created_by: string | null
  created_at: string
  by: { first_name: string | null; last_name: string | null; username: string | null } | null
}
export const FOLDER_SELECT = 'id, name, parent_id, created_by'
export const ASSET_SELECT = 'id, folder_id, name, path, small_path, bytes, width, height, caption, status, posted_where, posted_on, public_link, reason, uses, created_by, created_at, by:user_profiles(first_name, last_name, username)'

export const STATUS_WORDS: Record<AssetStatus, { label: string; tone: 'neutral' | 'good' | 'attention' }> = {
  draft: { label: 'Draft', tone: 'attention' },
  approved: { label: 'Approved', tone: 'good' },
  posted: { label: 'Posted', tone: 'neutral' },
}

/** How a file can be used, as the database lists them */
export const USES: Record<string, string> = { post: 'Post', story: 'Story', poll: 'Poll', question: 'Question', reel: 'Reel', print: 'Print', website: 'Website' }
/** Offered while people type a reason; any other word is fine too */
const REASONS = ['Launch', 'Invite people', 'Show the place', 'Tell about an event', 'Ask people', 'Our look']
/** The reasons in use, and the ones we offer, each once */
export function reasons(assets: Pick<Asset, 'reason'>[], offered = false): string[] {
  const seen = new Map<string, string>()
  for (const r of [...assets.map(a => a.reason), ...(offered ? REASONS : [])]) if (r && !seen.has(r.toLowerCase())) seen.set(r.toLowerCase(), r)
  return [...seen.values()].sort((a, b) => a.localeCompare(b, 'en'))
}

/** Admins and circle leads, as the database says (private.marketing_team) */
export const isMarketingTeam = (role: string) => role === 'admin' || role === 'circle_lead'

/** What may be added: the ending it is kept under, by the kind the browser reports */
const ENDING: Record<string, string> = {
  'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif', 'image/svg+xml': 'svg',
  'application/pdf': 'pdf', 'video/mp4': 'mp4', 'video/quicktime': 'mov',
}
export const MIME: Record<string, string> = Object.fromEntries(Object.entries(ENDING).map(([m, e]) => [e, m]))
export const endingOf = (path: string) => path.slice(path.lastIndexOf('.') + 1).toLowerCase()
export const endingFor = (type: string): string | null => ENDING[type] ?? null
export const kindOf = (path: string): 'picture' | 'video' | 'pdf' => {
  const e = endingOf(path)
  return e === 'pdf' ? 'pdf' : e === 'mp4' || e === 'mov' ? 'video' : 'picture'
}
export const MAX_BYTES = 25 * 1024 * 1024
/** All files together (private.marketing_has_room says the same) */
export const ALL_BYTES = 400 * 1024 * 1024

export const sizeWords = (bytes: number) => bytes >= 1048576 ? `${(bytes / 1048576).toFixed(bytes < 10485760 ? 1 : 0)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`

/** A file's name as a title: "1-gold-seed.png" → "1 gold seed" */
export function titleFrom(file: string): string {
  const t = file.replace(/\.[a-z0-9]{2,5}$/i, '').replace(/[-_]+/g, ' ').replace(/\s+/g, ' ').trim()
  return (t || 'Untitled').slice(0, 120)
}

/** "6-build-it" before "10-pineapple" */
export const byName = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name, 'en', { numeric: true, sensitivity: 'base' })

/** A folder and the folders inside it */
export const within = (folders: Folder[], id: string) => new Set([id, ...folders.filter(f => f.parent_id === id).map(f => f.id)])

/** Every word typed has to be in its name, its words, its reason and uses, where it was posted or its folders' names */
export function finds(a: Asset, folders: Folder[], typed: string): boolean {
  const f = folders.find(x => x.id === a.folder_id), up = f?.parent_id ? folders.find(x => x.id === f.parent_id) : null
  const all = [a.name, a.caption, a.posted_where, a.reason, ...a.uses.map(u => USES[u]), f?.name, up?.name, STATUS_WORDS[a.status].label].filter(Boolean).join(' ').toLowerCase()
  return typed.toLowerCase().split(/\s+/).filter(Boolean).every(w => all.includes(w))
}

/** Where anyone may open the file, once it is approved and its public link is on */
export const publicPath = (a: Pick<Asset, 'id' | 'path'>) => `/api/marketing/${a.id}.${endingOf(a.path)}`

/** The id in a public address, when the address is one of ours */
export function idFromPublic(file: string): string | null {
  return /^([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\.[a-z0-9]{3,4}$/.exec(file)?.[1] ?? null
}
