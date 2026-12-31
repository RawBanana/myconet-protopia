/**
 * Postiz, the posting tool (docs.postiz.com/public-api): its words and rules, no network. The server side is
 * postiz-server.ts. Only channels in the Postiz group named after the community are ever used, because one Postiz
 * workspace can hold other people's channels too.
 */
export type PostState = 'sending' | 'scheduled' | 'held' | 'published' | 'error' | 'cancelled'
export interface Post {
  id: string
  asset_id: string
  channel_id: string
  channel_name: string
  platform: string
  post_at: string
  state: PostState
  error: string | null
  url: string | null
  checked_at: string
}
export const POST_SELECT = 'id, asset_id, channel_id, channel_name, platform, post_at, state, error, url, checked_at'
export const waits = (p: Pick<Post, 'state'>) => p.state === 'sending' || p.state === 'scheduled' || p.state === 'held'

export interface Channel { id: string; name: string; platform: string; ready: boolean }
export interface Choice { story: boolean; ai: boolean }

/** The platforms a file can go to from here: how long its words may be, whether it takes a picture, a clip or both */
const PLATFORMS: Record<string, { label: string; max: number; takes: 'both' | 'video' }> = {
  'instagram': { label: 'Instagram', max: 2200, takes: 'both' },
  'instagram-standalone': { label: 'Instagram', max: 2200, takes: 'both' },
  'facebook': { label: 'Facebook', max: 5000, takes: 'both' },
  'threads': { label: 'Threads', max: 500, takes: 'both' },
  'linkedin': { label: 'LinkedIn', max: 3000, takes: 'both' },
  'linkedin-page': { label: 'LinkedIn', max: 3000, takes: 'both' },
  'tiktok': { label: 'TikTok', max: 2000, takes: 'both' },
  'youtube': { label: 'YouTube', max: 5000, takes: 'video' },
}
export const platformLabel = (p: string) => PLATFORMS[p]?.label ?? p
/** How long its words may be */
export const longest = (p: string) => PLATFORMS[p]?.max ?? 0
export const hasStory = (p: string) => p.startsWith('instagram')
/** Where Postiz passes on "made with AI" for this kind of file */
export const hasAiLabel = (p: string, video: boolean) => p.startsWith('instagram') || p === 'facebook' || p === 'threads' || (video && (p === 'tiktok' || p === 'youtube'))

interface RawChannel { id?: unknown; name?: unknown; identifier?: unknown; disabled?: unknown; refreshNeeded?: unknown; customer?: { name?: unknown } | null }
/** The community's channels out of Postiz's list; anything without the community's group is left out */
export function channelsOf(raw: unknown, group: string): Channel[] {
  if (!Array.isArray(raw)) return []
  return (raw as RawChannel[]).flatMap(c =>
    typeof c?.id === 'string' && typeof c.identifier === 'string' && c.identifier in PLATFORMS
      && typeof c.customer?.name === 'string' && c.customer.name.trim().toLowerCase() === group.trim().toLowerCase()
      ? [{ id: c.id, name: String(c.name ?? platformLabel(c.identifier)).slice(0, 120), platform: c.identifier, ready: !c.disabled && !c.refreshNeeded }] : [])
}

const TAG = String.raw`#[\p{L}\p{N}_]*\p{L}[\p{L}\p{N}_]*`
const TAG_LINE = new RegExp(String.raw`^\s*${TAG}(?:\s+${TAG})*\s*$`, 'u')
const TAGS_AFTER = new RegExp(String.raw`(?<=[.!?…:)”"])\s+${TAG}(?:\s+${TAG})*\s*$|\s+${TAG}(?:\s+${TAG})+\s*$`, 'u')
const TAG_INSIDE = new RegExp(String.raw`(?<=^|\s)#(?=[\p{L}\p{N}_]*\p{L})`, 'gu')
/** The words as they go to this platform. LinkedIn gets none of the hashtags: rows of them go, one inside a sentence stays as a plain word */
export function wordsFor(platform: string, caption: string | null): string {
  if (!caption || !platform.startsWith('linkedin')) return caption ?? ''
  return caption.split('\n').filter(l => !TAG_LINE.test(l)).map(l => l.replace(TAGS_AFTER, '').replace(TAG_INSIDE, '')).join('\n').replace(/\n{3,}/g, '\n\n').trim()
}

/** Why this file can't go to this channel, in words, or null. `ending` is the file's: jpg, png, mp4… */
export function whyNot(platform: string, a: { ending: string; bytes: number; caption: string | null }, story: boolean): string | null {
  const p = PLATFORMS[platform]
  if (!p) return 'This channel can’t be used from here.'
  const video = a.ending === 'mp4'
  if (!video && !['jpg', 'png', 'webp'].includes(a.ending)) return a.ending === 'mov' ? 'Postiz takes MP4 clips, not MOV.' : 'Only JPG, PNG, WebP and MP4 can be posted.'
  if (p.takes === 'video' && !video) return `${p.label} only takes clips.`
  if (!video && a.bytes > 10 * 1024 * 1024) return 'A picture can be 10 MB at most.'
  if (story && !hasStory(platform)) return 'Only Instagram has stories here.'
  if (!story && wordsFor(platform, a.caption).length > p.max) return `Its words are too long for ${p.label}: ${p.max} characters at most.`
  return null
}

/** What each platform wants to know besides the words and the file */
export function settingsFor(platform: string, name: string, video: boolean, c: Choice): Record<string, unknown> {
  const ai = c.ai && hasAiLabel(platform, video)
  const s: Record<string, unknown> = { __type: platform }
  if (hasStory(platform)) s.post_type = c.story ? 'story' : 'post'
  if (platform === 'youtube') { s.title = name.slice(0, 100); s.type = 'public'; s.selfDeclaredMadeForKids = 'no' }
  if (platform === 'tiktok') {
    // Our own place is what we show: TikTok wants that said (brand_organic_toggle)
    Object.assign(s, { title: name.slice(0, 90), privacy_level: 'PUBLIC_TO_EVERYONE', duet: false, stitch: false, comment: true, autoAddMusic: 'no', brand_content_toggle: false, brand_organic_toggle: true, content_posting_method: 'DIRECT_POST' })
    if (ai) s.video_made_with_ai = true
  } else if (ai) s.made_with_ai = true
  return s
}

export interface Told { state: PostState; post_at?: string; url?: string | null; error?: string | null }
interface RawPost { id?: unknown; state?: unknown; publishDate?: unknown; releaseURL?: unknown; error?: unknown }
/** What Postiz says now about one of our posts. Missing from a complete list: someone took it off there */
export function readPost(list: RawPost[], id: string): Told | null {
  const p = list.find(x => x?.id === id)
  if (!p) return { state: 'cancelled', error: 'Taken off in Postiz.' }
  const at = typeof p.publishDate === 'string' && Number.isFinite(Date.parse(p.publishDate)) ? { post_at: new Date(p.publishDate).toISOString() } : {}
  switch (p.state) {
    case 'QUEUE': return { state: 'scheduled', error: null, ...at }
    case 'DRAFT': return { state: 'held', error: null, ...at }
    case 'PUBLISHED': return { state: 'published', error: null, url: typeof p.releaseURL === 'string' && /^https?:\/\//.test(p.releaseURL) ? p.releaseURL.slice(0, 1000) : null, ...at }
    case 'ERROR': return { state: 'error', error: String(p.error || 'The channel didn’t take it. See Postiz.').slice(0, 500), ...at }
    default: return null
  }
}

/** Worth asking Postiz again: its time has come, or an hour went by. Never more than every two minutes */
export function dueCheck(posts: Post[], now: number): boolean {
  return posts.some(p => waits(p) && now - Date.parse(p.checked_at) > (Date.parse(p.post_at) <= now || p.state === 'sending' ? 2 : 60) * 60_000)
}

/** The next time each file goes out */
export function nextPost(posts: Post[], asset: string): Post | null {
  return posts.filter(p => p.asset_id === asset && waits(p)).sort((a, b) => a.post_at.localeCompare(b.post_at))[0] ?? null
}

/** Sent, but no answer came: nobody knows until they look, so it isn't called failed */
export const UNSURE = 'It may or may not have reached Postiz. Look at the calendar there before you try again.'
