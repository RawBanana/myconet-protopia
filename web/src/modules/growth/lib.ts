/**
 * Growth (instance/migrations/20270509900000_protopia_growth.sql): people in and out, where new people came from, and the
 * tracked links. Everything arrives as sums without names; here is what the page works out from them. No network.
 */
export interface Week { week: string; came: number; went: number; here: number }
export interface Arrival { week: string; ahead: number | null }
export interface LeadRow { week: string; origin: string; way: string; code: string; n: number; asked: number; booked: number; came: number }
export interface HitRow { week: string; kind: HitKind; code: string; source: string; n: number }
export type HitKind = 'open' | 'visit' | 'book' | 'whatsapp' | 'email' | 'form'
export interface Link {
  code: string; name: string; target: string; source: string; medium: string; campaign: string | null; is_off: boolean; created_at: string
  post_at: string | null; post_state: string | null; channel_name: string | null
}
export interface Growth {
  today: string; here: number; since: string | null; weeks: Week[]; arrivals: Arrival[]; nights: number | null
  leads: LeadRow[]; links: Link[]; hits: HitRow[]; counted_since: string | null
}

const DAY = 86_400_000
const at = (d: string) => Date.parse(`${d}T00:00:00Z`)
export const addDays = (d: string, n: number) => new Date(at(d) + n * DAY).toISOString().slice(0, 10)
/** The Monday of a day's week, as the database counts weeks */
export const mondayOf = (d: string) => addDays(d, -((new Date(at(d)).getUTCDay() + 6) % 7))

/** The database's answer, or null when it isn't one */
export function readGrowth(raw: unknown): Growth | null {
  const g = raw as Growth | null
  return g && typeof g === 'object' && Array.isArray(g.weeks) && Array.isArray(g.leads) && Array.isArray(g.links) && Array.isArray(g.hits) && Array.isArray(g.arrivals)
    // A stay typed in by the team ('hand') says who wrote it down, not how the guest found us
    ? { ...g, nights: g.nights == null ? null : Number(g.nights), leads: g.leads.map(l => l.origin === 'hand' ? { ...l, origin: 'unknown' } : l) } : null
}

// ── Projection ───────────────────────────────────────────────────────────────

export const MIN_WEEKS = 4
export const MIN_ARRIVALS = 5
export const SAMPLE_WEEKS = 8
export interface Projection {
  /** Week by week from this one: how many would be here on Sunday night */
  weeks: { week: string; here: number }[]
  /** What it is based on */
  basis: { weeks: number; arrivals: number; unknown: number; perWeek: number; nights: number }
}

/**
 * What is booked, plus those who usually still book. For each week ahead: how many a week, over the last eight full weeks, had
 * booked at a shorter notice than that week is away now. Each of them stays as long as the middle guest of the last half
 * year. An arrival put in the portal after they came says nothing about notice, so it counts as unknown.
 * Null with the reason when there is too little to go on: no guess is shown instead.
 */
export function project(g: Pick<Growth, 'today' | 'since' | 'weeks' | 'arrivals' | 'nights'>): { ok: Projection } | { why: 'weeks' | 'arrivals' } {
  const now = mondayOf(g.today)
  const first = g.since ? (mondayOf(g.since) === g.since ? g.since : addDays(mondayOf(g.since), 7)) : now
  const from = [addDays(now, -7 * SAMPLE_WEEKS), first].sort()[1]
  const weeks = Math.max(0, Math.round((at(now) - at(from)) / (7 * DAY)))
  if (weeks < MIN_WEEKS) return { why: 'weeks' }
  const sample = g.arrivals.filter(a => a.week >= from && a.week < now)
  const known = sample.filter((a): a is { week: string; ahead: number } => a.ahead !== null && a.ahead >= 0)
  if (known.length < MIN_ARRIVALS || !g.nights) return { why: 'arrivals' }
  const stays = Math.max(1, Math.round(g.nights / 7))
  const left = (at(now) + 7 * DAY - at(g.today)) / DAY / 7
  const ahead = g.weeks.filter(w => w.week >= now)
  const extra = ahead.map((w, k) => {
    const notice = k === 0 ? 0 : (at(w.week) + 3 * DAY - at(g.today)) / DAY
    return (known.filter(a => a.ahead <= notice).length / weeks) * (k === 0 ? left : 1)
  })
  return { ok: {
    weeks: ahead.map((w, k) => ({ week: w.week, here: Math.round(w.here + extra.slice(Math.max(0, k - stays + 1), k + 1).reduce((s, x) => s + x, 0)) })),
    basis: { weeks, arrivals: known.length, unknown: sample.length - known.length, perWeek: Math.round((known.length / weeks) * 10) / 10, nights: Math.round(g.nights) },
  } }
}

// ── Sums ─────────────────────────────────────────────────────────────────────

export const PERIODS = [4, 12, 26] as const
export type Period = (typeof PERIODS)[number]
/** The first Monday of the last n weeks, this week included */
export const startOf = (today: string, weeks: number) => addDays(mondayOf(today), -7 * (weeks - 1))

export interface Sum { n: number; asked: number; booked: number; came: number }
const add = (s: Sum, r: Sum): Sum => ({ n: s.n + r.n, asked: s.asked + r.asked, booked: s.booked + r.booked, came: s.came + r.came })
const NONE: Sum = { n: 0, asked: 0, booked: 0, came: 0 }
export const sumOf = (rows: LeadRow[]): Sum => rows.reduce<Sum>(add, NONE)

/** New contacts by one of their columns, the most first; not known always last */
export function groupLeads(rows: LeadRow[], by: 'origin' | 'way'): (Sum & { key: string })[] {
  const m = new Map<string, Sum>()
  for (const r of rows) m.set(r[by], add(m.get(r[by]) ?? NONE, r))
  return [...m].map(([key, s]) => ({ key, ...s })).sort((a, b) => Number(a.key === 'unknown') - Number(b.key === 'unknown') || b.n - a.n || a.key.localeCompare(b.key))
}

export const hits = (rows: HitRow[], kind: HitKind, from: string, code?: string) =>
  rows.reduce((s, h) => (h.kind === kind && h.week >= from && (code === undefined || h.code === code) ? s + h.n : s), 0)

export interface LinkRow extends Link, Sum { opened: number; visits: number }
/** The links with what came of each, the ones that brought most first */
export function linkRows(g: Growth, from: string): LinkRow[] {
  // A post that never went out leaves its link behind; it shows only if someone used it all the same
  const kept = g.links.filter(l => !(l.post_state === 'error' || l.post_state === 'cancelled') || g.hits.some(h => h.code === l.code) || g.leads.some(r => r.code === l.code))
  return kept.map(l => ({
    ...l, ...sumOf(g.leads.filter(r => r.code === l.code && r.week >= from)), opened: hits(g.hits, 'open', from, l.code), visits: hits(g.hits, 'visit', from, l.code),
  })).sort((a, b) => b.booked - a.booked || b.n - a.n || b.opened - a.opened || b.visits - a.visits || b.created_at.localeCompare(a.created_at))
}

/** New contacts per week, with the empty weeks in between */
export function leadsPerWeek(g: Growth, weeks: number): { week: string; n: number }[] {
  const from = startOf(g.today, weeks)
  return Array.from({ length: weeks }, (_, i) => { const week = addDays(from, 7 * i); return { week, n: sumOf(g.leads.filter(r => r.week === week)).n } })
}

// ── Words ────────────────────────────────────────────────────────────────────

/** Where a link is put, as its utm_source, with its usual medium */
export const CHANNELS: { source: string; label: string; medium: string }[] = [
  { source: 'instagram', label: 'Instagram', medium: 'social' }, { source: 'facebook', label: 'Facebook', medium: 'social' }, { source: 'tiktok', label: 'TikTok', medium: 'social' },
  { source: 'youtube', label: 'YouTube', medium: 'social' }, { source: 'linkedin', label: 'LinkedIn', medium: 'social' }, { source: 'threads', label: 'Threads', medium: 'social' },
  { source: 'whatsapp', label: 'WhatsApp', medium: 'message' }, { source: 'telegram', label: 'Telegram', medium: 'message' }, { source: 'newsletter', label: 'The newsletter', medium: 'email' },
  { source: 'poster', label: 'A poster or flyer', medium: 'print' }, { source: 'partner', label: 'A partner', medium: 'referral' },
]
const ORIGINS: Record<string, string> = {
  unknown: 'Not known', member: 'A friend or member', website: 'The website', google: 'Google', camping: 'A camping website', badge: 'A shared badge', 'website-form': 'The old website form',
  workaway: 'Workaway', worldpackers: 'Worldpackers', other: 'Something else they wrote', mastodon: 'Mastodon',
}
export const originLabel = (o: string): string => ORIGINS[o] ?? CHANNELS.find(c => c.source === o)?.label ?? o.charAt(0).toUpperCase() + o.slice(1)
export const WAYS: Record<string, string> = {
  whatsapp: 'WhatsApp', email: 'Email', website: 'A form on the website', newsletter: 'The newsletter box', instagram: 'Instagram', booking: 'A stay request', interest: 'A sign-up', portal: 'An account', hand: 'Added by the team',
}

// ── Links ────────────────────────────────────────────────────────────────────

export const CODE = /^[a-z0-9]{6}$/
export interface Tags { code: string; target: string; source: string; medium: string; campaign: string | null }
/** The full address with its tags. On WhatsApp the code goes in the message, because nothing else gets through */
export function taggedUrl(l: Tags): string {
  const url = new URL(l.target)
  if (/^(wa\.me|api\.whatsapp\.com)$/.test(url.hostname)) {
    url.searchParams.set('text', `${url.searchParams.get('text')?.trim() || 'Hi!'} (via ${l.code})`)
    return url.toString().replace(/\+/g, '%20')
  }
  url.searchParams.set('utm_source', l.source)
  url.searchParams.set('utm_medium', l.medium)
  if (l.campaign) url.searchParams.set('utm_campaign', l.campaign)
  url.searchParams.set('utm_content', l.code)
  return url.toString()
}
export const shortUrl = (app: string, code: string) => `${app.replace(/\/$/, '')}/go/${code}`

/** Programs that open links to draw a preview or to index them: they get the page, but nobody came */
export const isRobot = (agent: string | null) => !agent || /bot\b|bot\/|crawl|spider|slurp|preview|facebookexternalhit|facebookcatalog|meta-external|whatsapp\/|embedly|curl|wget|python|okhttp|go-http|node-fetch|axios|headless|lighthouse|monitor/i.test(agent)

// ── A link in a post's words ─────────────────────────────────────────────────

/** Where a link in the words can be pressed. On Instagram and TikTok it can't, so there the words stay as they are */
const PRESSABLE = /^(facebook|linkedin|threads|youtube)/
const known = (hosts: string[]) => new RegExp(String.raw`(?:https?:\/\/)?(?:www\.)?(?:${hosts.map(h => h.replace(/\./g, '\\.')).join('|')})(?![\w.-]*@)(?:\/[^\s)\]»”"]*)?(?<![.,!?:;])`, 'i')
/** Our own page the words point to, as a full address; null when they point nowhere */
export function pageIn(words: string, hosts: string[]): string | null {
  const m = hosts.length ? words.match(known(hosts)) : null
  if (!m || (m.index && /[\w@.-]/.test(words[m.index - 1]))) return null
  return /^https?:/i.test(m[0]) ? m[0].replace(/^http:/i, 'https:') : `https://${m[0]}`
}
/** The words with the post's own link: in place of the page they name, or under them. Unchanged when it can't be pressed there or wouldn't fit */
export function withLink(platform: string, words: string, link: string, hosts: string[], max: number): string {
  if (!PRESSABLE.test(platform)) return words
  const out = pageIn(words, hosts) ? words.replace(known(hosts), link) : words ? `${words}\n\n${link}` : link
  return out.length <= max ? out : words
}
export const canPress = (platform: string) => PRESSABLE.test(platform)

/** At most so many in a minute, on this server: someone sending thousands keeps the database out of it. Knows nothing about who */
export function perMinute(most: number) {
  let minute = 0, n = 0
  return (now = Date.now()) => { const m = Math.floor(now / 60_000); if (m !== minute) { minute = m; n = 0 } return ++n <= most }
}
