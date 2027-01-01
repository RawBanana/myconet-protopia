import type { SupabaseClient } from '@supabase/supabase-js'
import { createClient } from '@/core/lib/supabase/server'
import { createServiceClient } from '@/core/lib/supabase/service'
import { COMMUNITY_NAME } from '@/core/lib/instance'
import { GROWTH } from '@/modules/growth/config'
import { pageIn, shortUrl, withLink } from '@/modules/growth/lib'
import { linkForPost } from '@/modules/growth/server'
import { endingOf, isMarketingTeam, type Asset } from './assets'
import { fromWall } from '@/modules/m14-events/lib/calendar'
import { goesTo, placeOf, plan, PLATFORM_NAMES, type PlanRow } from './plan/lib'
import { loadPlan } from './plan/server'
import { channelsOf, longest, platformLabel, readPost, settingsFor, UNSURE, whyNot, wordsFor, type Channel, type Choice } from './postiz'

/** The key is the server secret POSTIZ_API_KEY (Postiz › Settings). Without it nothing about posting shows */
export const postizOn = () => !!process.env.POSTIZ_API_KEY
const BASE = () => process.env.POSTIZ_API_URL || 'https://api.postiz.com/public/v1'

/** In words for people */
export class Said extends Error {}

async function ask(path: string, init: RequestInit = {}, wait = 20_000): Promise<unknown> {
  const res = await fetch(BASE() + path, { ...init, cache: 'no-store', signal: AbortSignal.timeout(wait), headers: { Authorization: process.env.POSTIZ_API_KEY!, ...(init.body ? { 'Content-Type': 'application/json' } : {}) } })
  if (!res.ok) {
    console.error('postiz', init.method ?? 'GET', path.split('?')[0], res.status, (await res.text().catch(() => '')).slice(0, 300))
    throw new Said(res.status === 401 ? 'Postiz doesn’t accept the portal’s key any more.' : res.status === 429 ? 'Postiz has had enough for this hour. Try again later.' : `Postiz said no (${res.status}).`)
  }
  return res.json()
}

/** Who asks: 'team' may schedule, 'in' may see. The database's own rule for the community decides the rest */
export async function whoAsks(): Promise<{ id: string; team: boolean } | null> {
  const db = await createClient()
  const { data: { user } } = await db.auth.getUser()
  if (!user) return null
  const [{ data: me }, { data: accepted }] = await Promise.all([db.from('user_profiles').select('role').eq('id', user.id).maybeSingle(), db.rpc('can_add_finds')])
  return accepted === true ? { id: user.id, team: isMarketingTeam(me?.role ?? '') } : null
}

export async function channels(): Promise<Channel[]> {
  return channelsOf(await ask('/integrations'), COMMUNITY_NAME)
}

export async function schedule(by: string, assetId: string, channelId: string, at: Date, choice: Choice, planId?: string) {
  if (!(at.getTime() > Date.now() + 4 * 60_000)) throw new Said('Choose a time at least five minutes from now.')
  if (at.getTime() > Date.now() + 366 * 86_400_000) throw new Said('That is more than a year away.')
  const db = createServiceClient()
  const [{ data }, list] = await Promise.all([db.from('marketing_assets').select('id, name, path, bytes, caption, status, reason').eq('id', assetId).maybeSingle(), channels()])
  const a = data as Pick<Asset, 'id' | 'name' | 'path' | 'bytes' | 'caption' | 'status' | 'reason'> | null
  if (!a) throw new Said('That file is gone.')
  if (a.status === 'draft') throw new Said('Someone on the team approves it first.')
  const channel = list.find(c => c.id === channelId)
  if (!channel) throw new Said('That channel isn’t one of ours in Postiz.')
  if (!channel.ready) throw new Said(`${channel.name} has to be connected again in Postiz first.`)
  const ending = endingOf(a.path), video = ending === 'mp4'
  const no = whyNot(channel.platform, { ending, bytes: a.bytes, caption: a.caption }, choice.story)
  if (no) throw new Said(no)

  // Written down first, so a second tap finds it; the database checks once more that it is approved
  const { data: row, error } = await db.from('marketing_posts').insert({ asset_id: a.id, channel_id: channel.id, channel_name: channel.name, platform: channel.platform, post_at: at.toISOString(), created_by: by, ...(planId && ({ plan_id: planId } as object)) }).select('id').single()
  if (error) throw new Said(error.code === '23505' ? 'It’s already in the schedule for that channel and time.' : error.code === 'P0001' ? error.message : 'It couldn’t be written down. Try again.')
  let sent = false
  try {
    const { data: signed } = await db.storage.from('marketing').createSignedUrl(a.path, 900)
    if (!signed) throw new Said('The file couldn’t be read. Try again.')
    const file = await ask('/upload-from-url', { method: 'POST', body: JSON.stringify({ url: signed.signedUrl }) }, 60_000) as { id?: string; path?: string }
    if (!file?.id || !file.path) throw new Said('Postiz didn’t take the file.')
    // What was approved is what goes out: read again, because the file took a moment
    const { data: now } = await db.from('marketing_assets').select('caption, status').eq('id', a.id).maybeSingle()
    if (!now || now.status === 'draft' || now.caption !== a.caption) throw new Said('Someone changed it just now. Look at it again.')
    // Every post gets a link of its own, so what comes of it can be counted. Without one it still goes out
    const said = choice.story ? '' : wordsFor(channel.platform, a.caption), hosts = GROWTH?.hosts ?? []
    const link = GROWTH ? await linkForPost({ post_id: row.id, name: a.name, target: pageIn(a.caption ?? '', hosts) ?? GROWTH.site, source: channel.platform.split('-')[0], campaign: a.reason }, by) : null
    const words = link && !choice.story ? withLink(channel.platform, said, shortUrl(process.env.NEXT_PUBLIC_APP_URL || '', link.code), hosts, longest(channel.platform)) : said
    sent = true
    const made = await ask('/posts', { method: 'POST', body: JSON.stringify({
      type: 'schedule', date: at.toISOString(), shortLink: false, tags: [],
      posts: [{ integration: { id: channel.id }, value: [{ content: words, image: [{ id: file.id, path: file.path }] }], settings: settingsFor(channel.platform, a.name, video, choice) }],
    }) }, 40_000).catch((e: unknown) => { if (e instanceof Said) sent = false; throw e }) as { postId?: string }[]
    const postId = Array.isArray(made) ? made[0]?.postId : undefined
    if (!postId) throw new Error('no post id')
    const { error: kept } = await db.from('marketing_posts').update({ postiz_id: postId, state: 'scheduled', checked_at: new Date().toISOString() }).eq('id', row.id)
    if (kept) throw new Error(kept.message)
  } catch (e) {
    // Once it was on its way and no answer came, it may be there: never tried again by itself
    const why = sent ? UNSURE : e instanceof Said ? e.message : 'Postiz didn’t answer. Try again.'
    if (!(e instanceof Said)) console.error('postiz schedule', e instanceof Error ? e.message : e)
    await db.from('marketing_posts').update({ state: 'error', error: why }).eq('id', row.id)
    throw new Said(why)
  }
}

/**
 * A post of the plan an admin said yes to, into the schedule of each of its places. What it is about is read once more: when
 * that moved or is off, nobody said yes to that. A place that has it already is left alone, so a second try only adds what is missing
 */
export async function schedulePlanned(by: string, id: string) {
  const db = createServiceClient()
  const { data: found } = await (db as unknown as SupabaseClient).from('marketing_plan').select('*').eq('id', id).maybeSingle()
  const row = found as PlanRow | null
  if (!row || row.state !== 'yes' || !row.asset_id) throw new Said('An admin says yes to it first.')
  const ctx = await loadPlan(db, row.day, row.day, true)
  const item = ctx && plan([row.day], ctx).find(i => i.row?.id === id)
  if (!item?.asset) throw new Said('It isn’t in the plan any more.')
  if (item.changed) throw new Said(`“${item.topic?.title}” changed since it was planned. Look at it again.`)
  const at = fromWall(`${item.day}T${item.at}`), list = await channels()
  const has = new Set(item.posts.filter(p => p.state !== 'error' || p.error === UNSURE).map(p => p.channel_id))
  const wrong: string[] = []
  let went = item.posts.length > 0 ? has.size : 0
  for (const place of goesTo(item)) {
    const channel = list.find(c => placeOf(c.platform) === place)
    if (!channel) { wrong.push(`${PLATFORM_NAMES[place]} isn’t connected yet.`); continue }
    if (has.has(channel.id)) continue
    try { await schedule(by, item.asset.id, channel.id, at, { story: false, ai: false }, id); went++ } catch (e) {
      if (!(e instanceof Said)) throw e
      wrong.push(`${PLATFORM_NAMES[place]}: ${e.message}`)
    }
  }
  // One place not connected doesn't hold up the others
  if (!went || wrong.some(w => w.includes(': '))) throw new Said(wrong.join(' ') || 'None of its places takes this file.')
}

export async function cancel(id: string) {
  const db = createServiceClient()
  const { data: p } = await db.from('marketing_posts').select('id, postiz_id, state, post_at').eq('id', id).maybeSingle()
  if (!p?.postiz_id || (p.state !== 'scheduled' && p.state !== 'held')) throw new Said('It isn’t in the schedule any more.')
  await check()
  const { data: now } = await db.from('marketing_posts').select('state, post_at').eq('id', id).maybeSingle()
  if (now?.state === 'cancelled') return
  if (!now || (now.state === 'scheduled' && Date.parse(now.post_at) < Date.now() + 60_000) || (now.state !== 'scheduled' && now.state !== 'held')) throw new Said('It’s already going out or gone out. Take it down on the channel itself.')
  await ask(`/posts/${encodeURIComponent(p.postiz_id)}`, { method: 'DELETE' })
  await db.from('marketing_posts').update({ state: 'cancelled', error: null, checked_at: new Date().toISOString() }).eq('id', id)
}

/** Asks Postiz what became of everything that waits, and writes it down: moved, posted (where and when), refused, taken off */
export async function check() {
  const db = createServiceClient()
  const { data } = await db.from('marketing_posts').select('id, asset_id, postiz_id, channel_name, platform, post_at, state, created_at').in('state', ['sending', 'scheduled', 'held']).limit(500)
  const now = new Date(), stamp = now.toISOString()
  const lost = (data ?? []).filter(p => p.state === 'sending' && now.getTime() - Date.parse(p.created_at) > 5 * 60_000)
  if (lost.length) await db.from('marketing_posts').update({ state: 'error', error: UNSURE, checked_at: stamp }).in('id', lost.map(p => p.id)).eq('state', 'sending')
  const open = (data ?? []).filter(p => p.postiz_id && p.state !== 'sending')
  if (!open.length) return
  // Wide, because someone may have moved it in Postiz's own calendar
  const times = open.map(p => Date.parse(p.post_at)), month = 31 * 86_400_000
  const q = new URLSearchParams({ startDate: new Date(Math.min(...times, now.getTime()) - 3 * month).toISOString(), endDate: new Date(Math.max(...times, now.getTime()) + 13 * month).toISOString() })
  const list = (await ask(`/posts?${q}`) as { posts?: unknown })?.posts
  if (!Array.isArray(list)) throw new Said('Postiz answered something else than a list.')
  for (const p of open) {
    const told = readPost(list, p.postiz_id!)
    const { data: done } = await db.from('marketing_posts').update({ ...(told ?? {}), checked_at: stamp }).eq('id', p.id).eq('state', p.state).select('id')
    if (told?.state !== 'published' || !done?.length) continue
    const { data: a } = await db.from('marketing_assets').select('posted_where, posted_on').eq('id', p.asset_id).maybeSingle()
    const where = `${platformLabel(p.platform)} (${p.channel_name})`
    const day = new Intl.DateTimeFormat('en-CA', { timeZone: process.env.COMMUNITY_TIME_ZONE || 'UTC', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(told.post_at ?? p.post_at))
    const all = a?.posted_where?.includes(where) ? a.posted_where : [a?.posted_where, where].filter(Boolean).join(', ')
    await db.from('marketing_assets').update({ status: 'posted', posted_where: all.slice(0, 300), posted_on: a?.posted_on ?? day }).eq('id', p.asset_id)
  }
}
