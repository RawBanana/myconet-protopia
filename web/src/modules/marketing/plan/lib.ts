/**
 * The posting plan (/marketing/plan; Roux, 1 Jan 2027): which post goes out when, in step with the calendar, the year and
 * the order of events. Pure functions: days are "YYYY-MM-DD" and hours "HH:MM" on the community's own clock.
 * Tables: marketing_slots, marketing_plan (instance/migrations/20270519900000). What nobody chose yet is worked out here
 * each time the page opens, so it follows the program by itself.
 */
import { endingOf, type Asset, type Folder } from '../assets.ts'
import { whyNot, wordsFor, type Post } from '../postiz.ts'

export type SlotId = 'auto' | 'film' | 'people'
export type TopicKind = 'event' | 'session' | 'year' | 'step' | 'own'
export interface Slot { id: SlotId; sort: number; name: string; at: string; platforms: string[]; maker_id: string | null; is_on: boolean }
export interface PlanRow {
  id: string; day: string; slot: SlotId; at: string | null; platforms: string[] | null
  topic_kind: TopicKind | null; topic_id: string | null; topic: string | null; topic_mark: string | null
  asset_id: string | null; note: string | null; people_ok: boolean; state: 'open' | 'yes' | 'skipped'; yes_at: string | null
}
export const SLOT_COLUMNS = 'id, sort, name, at, platforms, maker_id, is_on'
export const PLAN_COLUMNS = 'id, day, slot, at, platforms, topic_kind, topic_id, topic, topic_mark, asset_id, note, people_ok, state, yes_at'
export const PLATFORM_NAMES: Record<string, string> = { instagram: 'Instagram', facebook: 'Facebook', tiktok: 'TikTok', youtube: 'YouTube', linkedin: 'LinkedIn', threads: 'Threads' }
/** Postiz has two kinds of Instagram and LinkedIn; here each is one place */
export const placeOf = (platform: string) => platform.split('-')[0]

// ── What is going on ─────────────────────────────────────────────────────────

/** An event of the calendar anyone may see, on the community's clock */
export interface PlanEvent { id: string; title: string; day: string; at: string | null; to: string | null }
export interface PlanSession { id: string; name: string; kind: string; days: number[]; starts_at: string; ends_at: string | null; starts_on: string | null; ends_on: string | null; every_weeks: number; calendar_names: string[] }
/** A program of our own with its dates, or one that has the whole place */
export interface PlanYear { id: string; title: string; status: string; starts_on: string; ends_on: string; ours: boolean; whole: boolean }
export interface PlanStep { id: string; title: string; state: string; post_reason: string | null }
export interface Program { events: PlanEvent[]; sessions: PlanSession[]; years: PlanYear[]; steps: PlanStep[]
  /** Days a calendar event keeps for itself ("No other guests on these days"): the first, and the first one free again */
  shut?: { from: string; to: string }[]
  /** Who isn't on the team can't read the year: a program missing from it says nothing then */
  noYears?: boolean }

export interface Topic {
  kind: TopicKind; id: string; title: string
  /** Its days and times now: kept with what was planned, to see when they change */
  mark: string
  /** Why this, on this day */
  why: Why
  /** The hour it can be filmed or seen */
  from?: string
}
export type Why = { k: 'starts'; n: number } | { k: 'on' } | { k: 'today' } | { k: 'soon'; n: number } | { k: 'weekly' } | { k: 'step'; now: boolean } | { k: 'chosen' }

const DAY = 86_400_000
const ms = (d: string) => Date.parse(`${d}T00:00:00Z`)
export const plus = (d: string, n: number) => new Date(ms(d) + n * DAY).toISOString().slice(0, 10)
export const between = (a: string, b: string) => Math.round((ms(b) - ms(a)) / DAY)
/** 1 Monday … 7 Sunday */
export const weekday = (d: string) => ((new Date(ms(d)).getUTCDay() + 6) % 7) + 1
export const mondayOf = (d: string) => plus(d, 1 - weekday(d))
export const weekOf = (monday: string) => Array.from({ length: 7 }, (_, i) => plus(monday, i))
export const hm = (t: string) => t.slice(0, 5)

const plain = (s: string) => s.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim()

export const markOf = {
  event: (e: PlanEvent) => `${e.day}|${e.at ?? ''}|${e.to ?? ''}`,
  session: (s: PlanSession) => `${[...s.days].sort((a, b) => a - b).join(',')}|${hm(s.starts_at)}|${s.ends_at ? hm(s.ends_at) : ''}`,
  year: (y: PlanYear) => `${y.starts_on}|${y.ends_on}`,
}

/** The whole place is someone else's that day: nobody is asked to come by */
export const closed = (p: Program, day: string) => p.years.some(y => y.whole && y.starts_on <= day && y.ends_on >= day) || !!p.shut?.some(s => s.from <= day && s.to > day)
/** Ours to sit in, not to tell everyone about */
const INSIDE = /\bmeetings?\b|\bsync\b|circle leads?\b/i
/** A session of two weeks or more can't be told apart from here, so it is never promised for a day */
const runs = (s: PlanSession, day: string) => s.every_weeks === 1 && s.days.includes(weekday(day)) && (!s.starts_on || s.starts_on <= day) && (!s.ends_on || s.ends_on >= day)

/** Our own programs the day is part of or looks forward to, and the events that aren't every week's: shown over each day */
export function dayProgram(p: Program, day: string): { id: string; title: string; at: string | null; kind: 'event' | 'year' }[] {
  const years = p.years.filter(y => y.starts_on === day || y.ends_on === day || (y.whole && y.starts_on <= day && y.ends_on >= day))
  // A program is often on the calendar too
  const named = new Set(years.map(y => plain(y.title)))
  return [
    ...years.map(y => ({ id: y.id, title: y.title, at: null, kind: 'year' as const })),
    ...special(p).filter(e => e.day === day && !named.has(plain(e.title))).map(e => ({ id: e.id, title: e.title, at: e.at, kind: 'event' as const })),
  ]
}

/** What's on the calendar and isn't part of every week: not one of the standing sessions, and not there on three days or more */
export function special(p: Program): PlanEvent[] {
  const known = new Set(p.sessions.flatMap(s => [s.name, ...s.calendar_names]).map(plain))
  const days = new Map<string, Set<string>>()
  for (const e of p.events) days.set(plain(e.title), (days.get(plain(e.title)) ?? new Set()).add(e.day))
  return p.events.filter(e => !known.has(plain(e.title)) && days.get(plain(e.title))!.size < 3)
}

// ── What could be posted ─────────────────────────────────────────────────────

/** Days before a program starts that are worth a post of their own */
const MILESTONES = [30, 21, 14, 7, 3, 1, 0]

/** Everything that day could be about, the most pressing first */
export function topics(p: Program, day: string): (Topic & { score: number; reason?: string })[] {
  const out: (Topic & { score: number; reason?: string })[] = []
  const shut = closed(p, day)
  // Someone else's retreat is often on the calendar too, and stays unnamed there as well
  const theirs = new Set(p.years.filter(y => !y.ours).map(y => plain(y.title)))
  for (const y of p.years) {
    if (!y.ours) continue
    const n = between(day, y.starts_on)
    if (n >= 0 && n <= 60) out.push({ kind: 'year', id: y.id, title: y.title, mark: markOf.year(y), why: { k: 'starts', n }, score: MILESTONES.includes(n) ? 90 : 42 + Math.round((60 - n) / 4) })
    else if (n < 0 && y.ends_on >= day) out.push({ kind: 'year', id: y.id, title: y.title, mark: markOf.year(y), why: { k: 'on' }, score: 45 })
  }
  if (!shut) {
    for (const e of special(p)) {
      const n = between(day, e.day)
      if (n < 0 || n > 3 || INSIDE.test(e.title) || theirs.has(plain(e.title)) || closed(p, e.day)) continue
      out.push({ kind: 'event', id: e.id, title: e.title, mark: markOf.event(e), why: n ? { k: 'soon', n } : { k: 'today' }, score: [70, 78, 80, 60][n], ...(n === 0 && e.at ? { from: e.at } : {}) })
    }
    for (const s of p.sessions) if (s.kind !== 'food' && !INSIDE.test(s.name) && runs(s, day)) {
      // What happens once or twice a week says more about a day than what is there every day
      out.push({ kind: 'session', id: s.id, title: s.name, mark: markOf.session(s), why: { k: 'weekly' }, score: 36 - s.days.length * 2, from: hm(s.starts_at) })
    }
  }
  for (const s of p.steps) if (s.post_reason && (s.state === 'now' || s.state === 'next' || s.state === 'running')) {
    out.push({ kind: 'step', id: s.id, title: s.post_reason, reason: s.post_reason, mark: '', why: { k: 'step', now: s.state !== 'next' }, score: s.state === 'next' ? 28 : 40 })
  }
  return out.sort((a, b) => b.score - a.score || a.title.localeCompare(b.title))
}

/** Small words say nothing about what a file shows */
const words = (s: string) => plain(s).split(' ').filter(w => w.length > 3 && !['with', 'from', 'week', 'this', 'that', 'protopia', 'session', 'hour', 'open', 'workshop'].includes(w))
/** "building" and "build" are the same thing; "work" and "workshop" aren't */
const same = (a: string, b: string) => a === b || (Math.min(a.length, b.length) >= 5 && a.slice(0, 5) === b.slice(0, 5))

/** How well a file fits what the post is about: 0 not at all */
export function fit(a: Asset, t: { title: string; reason?: string }, folders: Folder[]): number {
  if (t.reason) return a.reason?.toLowerCase() === t.reason.toLowerCase() ? 1 : 0
  const f = folders.find(x => x.id === a.folder_id), up = f?.parent_id ? folders.find(x => x.id === f.parent_id) : null
  const near = words(`${a.name} ${f?.name ?? ''} ${up?.name ?? ''}`), far = words(a.caption ?? '')
  // "Co-work" and "Town hall" are often written as one word in a file's name
  const one = plain(t.title).split(' ').length === 2 ? plain(t.title).replace(' ', '') : ''
  const mine = [...new Set([...words(t.title), ...(one.length > 5 ? [one] : [])])]
  const joined = plain(a.name).replace(/ /g, '')
  return mine.reduce((n, w) => n + (near.some(x => same(x, w)) || (w.length > 5 && joined.includes(w)) ? 2 : far.some(x => same(x, w)) ? 1 : 0), 0)
}

export const canPost = (a: Asset) => ['jpg', 'png', 'webp', 'mp4'].includes(endingOf(a.path)) && (!a.uses.length || a.uses.includes('post') || a.uses.includes('reel'))

/** Results per reason against all posts, as points: posts people act on come sooner. Nothing under three posts */
export function learned(results: Result[]): Map<string, number> {
  const counted = results.filter(r => r.reason)
  const all = mean(counted), out = new Map<string, number>()
  if (!all) return out
  for (const reason of new Set(counted.map(r => r.reason!.toLowerCase()))) {
    const mine = counted.filter(r => r.reason!.toLowerCase() === reason)
    if (mine.length >= 3) out.set(reason, Math.max(-12, Math.min(12, Math.round((mean(mine) / all - 1) * 12))))
  }
  return out
}
/** Someone who wrote or booked counts for more than someone who looked */
const worth = (r: Pick<Result, 'opened' | 'visits' | 'contacts'>) => r.opened + r.contacts * 10
const mean = (rs: Result[]) => (rs.length ? rs.reduce((n, r) => n + worth(r), 0) / rs.length : 0)

export interface Item {
  day: string; slot: Slot; at: string; platforms: string[]
  row: PlanRow | null
  topic: Topic | null
  asset: Asset | null
  /** Nobody chose this: it's worked out from the program, and changes with it */
  suggested: boolean
  posts: Post[]
  /** What it is about was moved, called off or is over since it was planned */
  changed: 'moved' | 'gone' | null
}

export interface Ctx { slots: Slot[]; rows: PlanRow[]; assets: Asset[]; folders: Folder[]; posts: (Post & { plan_id: string | null })[]; program: Program; results: Result[] }

/** What a planned post is about, as it is now, and whether that changed */
function topicOf(r: PlanRow, p: Program): { topic: Topic | null; changed: Item['changed'] } {
  if (!r.topic) return { topic: null, changed: null }
  const topic: Topic = { kind: r.topic_kind ?? 'own', id: r.topic_id ?? '', title: r.topic, mark: r.topic_mark ?? '', why: { k: 'chosen' } }
  if (!r.topic_id || r.topic_kind === 'own' || r.topic_kind === 'step' || !r.topic_kind) return { topic, changed: null }
  const now = r.topic_kind === 'event' ? p.events.find(e => e.id === r.topic_id) : r.topic_kind === 'session' ? p.sessions.find(s => s.id === r.topic_id) : p.years.find(y => y.id === r.topic_id)
  if (!now) return { topic, changed: r.topic_kind === 'year' && p.noYears ? null : 'gone' }
  const mark = r.topic_kind === 'event' ? markOf.event(now as PlanEvent) : r.topic_kind === 'session' ? markOf.session(now as PlanSession) : markOf.year(now as PlanYear)
  const from = r.topic_kind === 'event' ? (now as PlanEvent).at ?? undefined : r.topic_kind === 'session' ? hm((now as PlanSession).starts_at) : undefined
  // A session planned for a day it no longer runs on is as gone as one that was removed
  const over = r.topic_kind === 'session' && (now as PlanSession).ends_on !== null && (now as PlanSession).ends_on! < r.day
  return { topic: { ...topic, ...(from ? { from } : {}) }, changed: over ? 'gone' : r.topic_mark && r.topic_mark !== mark ? 'moved' : null }
}

/**
 * The plan for these days: what was chosen, and a suggestion for the rest. The post from our assets gets what is most
 * pressing that day and a file that fits; the two made by people get something that happens that day to film or tell about.
 * Nothing comes back within a week, and no file twice.
 */
export function plan(days: string[], c: Ctx): Item[] {
  const slots = c.slots.filter(s => s.is_on).sort((a, b) => a.sort - b.sort)
  // What goes out around these days counts too, so the next week doesn't repeat this one
  const told: { day: string; key: string; made: boolean }[] = [], used = new Map<string, string>()
  const key = (t: Pick<Topic, 'kind' | 'id' | 'title'>) => `${t.kind}:${t.id || plain(t.title)}`
  for (const r of c.rows) if (r.state !== 'skipped') {
    if (r.topic) told.push({ day: r.day, made: r.slot !== 'auto', key: key({ kind: r.topic_kind ?? 'own', id: r.topic_id ?? '', title: r.topic }) })
    if (r.asset_id) used.set(r.asset_id, r.day)
  }
  for (const p of c.posts) if (p.state !== 'cancelled' && p.state !== 'error') used.set(p.asset_id, p.post_at.slice(0, 10))
  const likes = learned(c.results)
  // A poster about something and a film of it happening go together, so each kind only looks at its own
  const near = (k: string, day: string, made: boolean) => Math.min(99, ...told.filter(t => t.key === k && t.made === made).map(t => Math.abs(between(t.day, day))))

  const out: Item[] = []
  for (const day of days) for (const slot of slots) {
    const row = c.rows.find(r => r.day === day && r.slot === slot.id) ?? null
    const base = { day, slot, row, at: hm(row?.at ?? slot.at), platforms: row?.platforms ?? slot.platforms, posts: row ? c.posts.filter(p => p.plan_id === row.id && p.state !== 'cancelled') : [] }
    const asset = row?.asset_id ? c.assets.find(a => a.id === row.asset_id) ?? null : null
    if (row && (row.topic || asset || row.state === 'skipped')) {
      out.push({ ...base, ...topicOf(row, c.program), asset, suggested: false })
      continue
    }
    const all = topics(c.program, day).map(t => ({ t, score: t.score - again(near(key(t), day, slot.id !== 'auto')) }))
    let topic: Topic | null = null, file: Asset | null = null
    if (slot.id === 'auto') {
      let best = -Infinity
      for (const { t, score } of all) {
        const found = bestFile(t, c, used, day, likes, base.platforms)
        // Something to show now beats something better without a picture, unless that is really pressing
        const s = score + (found ? 25 + (likes.get(found.reason?.toLowerCase() ?? '') ?? 0) : 0)
        if (s > best) { best = s; topic = t; file = found }
      }
    } else {
      // Something that has happened by the time it goes out, with an hour to make it ready; a program that hasn't started can't be filmed
      const seen = all.filter(({ t }) => t.from && !QUIET.test(t.title) && t.from <= minus(base.at, 60)).sort((a, b) => b.score - a.score || a.t.title.localeCompare(b.t.title))
      topic = seen[0]?.t ?? null
    }
    if (topic) told.push({ day, key: key(topic), made: slot.id !== 'auto' })
    if (file) used.set((file as Asset).id, day)
    out.push({ ...base, topic, asset: file, suggested: true, changed: null })
  }
  return out
}
/** The same again counts against it: that day most, then the days around it, then the week */
const again = (days: number) => days === 0 ? 200 : days <= 2 ? 100 : days <= 6 ? 30 : 0
/** Nobody films people sitting in silence */
const QUIET = /silen|meditat/i
const minus = (at: string, min: number) => { const t = Math.max(0, +at.slice(0, 2) * 60 + +at.slice(3, 5) - min); return `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}` }

function bestFile(t: Topic & { reason?: string }, c: Ctx, used: Map<string, string>, day: string, likes: Map<string, number>, platforms: string[]): Asset | null {
  let best: Asset | null = null, top = 0
  for (const a of c.assets) {
    if (!canPost(a) || a.status === 'posted' || used.has(a.id) || !platforms.some(p => takes(p, a) === null)) continue
    const f = fit(a, t, c.folders)
    if (!f) continue
    // Approved before drafts, with words before without, then what people act on, then the newest
    const score = f * 100 + (a.status === 'approved' ? 60 : 0) + (a.caption ? 30 : 0) + (likes.get(a.reason?.toLowerCase() ?? '') ?? 0) + Date.parse(a.created_at) / 1e13
    if (score > top) { top = score; best = a }
  }
  return best
}

/** Why a file can't go to one of the places, or null */
export const takes = (place: string, a: Pick<Asset, 'path' | 'bytes' | 'caption'>) => whyNot(place, { ending: endingOf(a.path), bytes: a.bytes, caption: a.caption }, false)
/** The places this post really goes to: a picture can't go to YouTube */
export const goesTo = (i: Pick<Item, 'platforms' | 'asset'>) => i.asset ? i.platforms.filter(p => takes(p, i.asset!) === null) : i.platforms

// ── Where each one stands ────────────────────────────────────────────────────

export type Stand = 'posted' | 'problem' | 'scheduled' | 'changed' | 'yes' | 'ask' | 'people' | 'words' | 'file' | 'skipped' | 'missed'
export const STAND: Record<Stand, { label: string; tone: 'neutral' | 'good' | 'attention' | 'bad' }> = {
  posted: { label: 'Posted', tone: 'neutral' }, problem: { label: 'Didn’t go', tone: 'bad' }, scheduled: { label: 'Scheduled', tone: 'good' },
  changed: { label: 'The plan changed', tone: 'bad' }, yes: { label: 'Approved', tone: 'good' }, ask: { label: 'Needs a yes', tone: 'attention' },
  people: { label: 'Ask who’s in it', tone: 'attention' }, words: { label: 'Needs words', tone: 'attention' }, file: { label: 'Still to make', tone: 'neutral' },
  skipped: { label: 'No post', tone: 'neutral' }, missed: { label: 'Didn’t go out', tone: 'neutral' },
}

/** `now`: the community's day and hour, "2027-01-04T08:00" */
export function stand(i: Item, now: string): Stand {
  if (i.posts.some(p => p.state === 'error')) return 'problem'
  if (i.posts.length && i.posts.every(p => p.state === 'published')) return 'posted'
  if (i.posts.length) return i.changed ? 'changed' : 'scheduled'
  if (i.row?.state === 'skipped') return 'skipped'
  if (`${i.day}T${i.at}` < now) return 'missed'
  if (i.changed && i.row) return 'changed'
  if (!i.asset) return 'file'
  if (!goesTo(i).length) return 'file'
  if (!i.asset.caption?.trim()) return 'words'
  if (i.slot.id !== 'auto' && !i.row?.people_ok) return 'people'
  return i.row?.state === 'yes' ? 'yes' : 'ask'
}
/** Ready: nobody has to do anything any more */
export const isReady = (s: Stand) => s === 'posted' || s === 'scheduled' || s === 'yes'

/** What the yes is about: the post exactly as it is on the page */
export const yesTo = (i: Item) => ({
  day: i.day, slot: i.slot.id, asset_id: i.asset!.id, caption: i.asset!.caption ?? '',
  ...(i.suggested && i.topic ? topicFields(i.topic) : {}),
})
export const topicFields = (t: Topic) => ({ topic_kind: t.kind, topic_id: t.id, topic: t.title.slice(0, 120), topic_mark: t.mark })

/** The step of the order of events a post helps, if any: by what it is about, or by its file's reason */
export function helps(i: Item, steps: PlanStep[]): PlanStep | null {
  const live = steps.filter(s => s.post_reason && ['now', 'next', 'running'].includes(s.state))
  return live.find(s => i.topic?.kind === 'step' && i.topic.id === s.id) ?? live.find(s => i.asset?.reason?.toLowerCase() === s.post_reason!.toLowerCase()) ?? null
}

// ── What came of it ──────────────────────────────────────────────────────────

export interface Result {
  id: string; asset_id: string; name: string; reason: string | null; slot: SlotId | null; topic: string | null
  platform: string; post_at: string; url: string | null; opened: number; visits: number; contacts: number
}
/** One line per reason or kind of post, the ones people act on first */
export function sums(results: Result[], by: 'reason' | 'slot'): { key: string; posts: number; opened: number; contacts: number }[] {
  const m = new Map<string, Result[]>()
  for (const r of results) { const k = r[by]; if (k) m.set(k, [...(m.get(k) ?? []), r]) }
  return [...m].map(([k, rs]) => ({ key: k, posts: rs.length, opened: rs.reduce((n, r) => n + r.opened, 0), contacts: rs.reduce((n, r) => n + r.contacts, 0), each: mean(rs) }))
    .sort((a, b) => b.each - a.each).map(({ key, posts, opened, contacts }) => ({ key, posts, opened, contacts }))
}
export { wordsFor }
