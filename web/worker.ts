/**
 * The Worker's entry when the community has timed jobs (scripts/instance.mjs points wrangler's "main" here only then;
 * otherwise it stays .open-next/worker.js). Pages and API routes are OpenNext's handler, unchanged; this adds
 * `scheduled`, which Cloudflare's Cron Trigger calls (https://opennext.js.org/cloudflare/howtos/custom-worker).
 *
 * Cron Triggers run on UTC, so the trigger fires every hour ("triggers.crons": "0 * * * *") and each job runs at its
 * hour in the community's time zone (COMMUNITY_TIME_ZONE), summer time included.
 *   - Stays' daily jobs: at "stays.dailyHour" (STAYS_DAILY_HOUR), POST /api/stays/daily with the STAYS_DAILY_SECRET
 *     key, through the Worker's own binding (WORKER_SELF_REFERENCE), as a request from outside would. The route is
 *     safe to call again, so a failed call is tried twice more, a few minutes apart. Each run is logged (console, seen
 *     in `wrangler tail` and the Worker's logs) and Cloudflare lists it under the Worker's cron events.
 *   - Calendar invites: every hour, POST /api/calendar/invites/run with the same key.
 *   - Wise: every hour, POST /api/money/wise/run with the same key. Reads what came in, should a notice have been missed.
 *   - The chat: every hour, POST /api/chat/read with the same key. The portal reads the topics it may read.
 */
// eslint-disable-next-line @typescript-eslint/ban-ts-comment
// @ts-ignore `.open-next/worker.js` is generated at build time
import { default as handler } from './.open-next/worker.js'

// OpenNext's Durable Object classes, should a cache ever use them (the generated worker exports them)
// eslint-disable-next-line @typescript-eslint/ban-ts-comment
// @ts-ignore `.open-next/worker.js` is generated at build time
export { DOQueueHandler, DOShardedTagCache, BucketCachePurge } from './.open-next/worker.js'

type Env = {
  COMMUNITY_TIME_ZONE?: string
  NEXT_PUBLIC_APP_URL?: string
  STAYS_DAILY_HOUR?: string
  STAYS_DAILY_SECRET?: string
  WORKER_SELF_REFERENCE?: { fetch: (req: Request) => Promise<Response> }
}
type Ctx = { waitUntil: (p: Promise<unknown>) => void }

/** The hour (0–23) it is now in the community's time zone */
function localHour(timeZone: string, at: Date): number {
  return Number(new Intl.DateTimeFormat('en-GB', { timeZone, hour: '2-digit', hourCycle: 'h23' }).format(at))
}

/** Every hour: calendar invites (arrivals, departures and changes from linked calendars; the route answers "off" until an
 *  admin turns invites on), and what's new in the chat. A failed hour is caught up by the next one, so it isn't tried again */
async function hourly(env: Env, what: string, path: string): Promise<void> {
  const url = `${(env.NEXT_PUBLIC_APP_URL ?? '').replace(/\/$/, '')}${path}`
  if (!env.STAYS_DAILY_SECRET || !/^https?:\/\//.test(url)) return
  const req = new Request(url, { method: 'POST', headers: { 'x-stays-key': env.STAYS_DAILY_SECRET, 'user-agent': 'myconet-cron' } })
  const res = env.WORKER_SELF_REFERENCE ? await env.WORKER_SELF_REFERENCE.fetch(req) : await fetch(req)
  const body = (await res.text()).slice(0, 500)
  if (res.status === 404) return // that part of the portal is off
  if (!res.ok) throw new Error(`${what} failed: ${res.status} ${body}`)
  console.log(`[cron] ${what}: ${body}`)
}

const wait = (ms: number) => new Promise(r => setTimeout(r, ms))

async function staysDaily(env: Env): Promise<void> {
  const url = `${(env.NEXT_PUBLIC_APP_URL ?? '').replace(/\/$/, '')}/api/stays/daily`
  if (!env.STAYS_DAILY_SECRET || !/^https?:\/\//.test(url)) {
    console.error('[cron] stays daily: not run, STAYS_DAILY_SECRET or the app URL is missing')
    return
  }
  const tries = [0, 2 * 60e3, 5 * 60e3]
  let last = ''
  for (const [i, delay] of tries.entries()) {
    if (delay) await wait(delay)
    try {
      const req = new Request(url, { method: 'POST', headers: { 'x-stays-key': env.STAYS_DAILY_SECRET, 'user-agent': 'myconet-cron' } })
      const res = env.WORKER_SELF_REFERENCE ? await env.WORKER_SELF_REFERENCE.fetch(req) : await fetch(req)
      const body = (await res.text()).slice(0, 1500)
      if (res.ok) { console.log(`[cron] stays daily: ${res.status} ${body}`); return }
      last = `${res.status} ${body}`
      if (res.status < 500) break // refused (wrong key, Stays off): trying again won't help
    } catch (e) {
      last = e instanceof Error ? e.message : String(e)
    }
    console.warn(`[cron] stays daily: try ${i + 1} failed: ${last}`)
  }
  // Thrown, so the cron event shows the failure
  throw new Error(`stays daily failed: ${last}`)
}

const worker = {
  fetch: handler.fetch,

  async scheduled(controller: { scheduledTime: number; cron: string }, env: Env, ctx: Ctx) {
    const at = new Date(controller.scheduledTime)
    const hour = localHour(env.COMMUNITY_TIME_ZONE || 'UTC', at)
    const jobs: Promise<void>[] = [hourly(env, 'calendar invites', '/api/calendar/invites/run'), hourly(env, 'chat', '/api/chat/read'), hourly(env, 'wise', '/api/money/wise/run')]
    if (env.STAYS_DAILY_HOUR !== undefined && env.STAYS_DAILY_HOUR !== '' && Number(env.STAYS_DAILY_HOUR) === hour) jobs.push(staysDaily(env))
    // Each job runs to its end whatever happens to the other; a failure still shows on the cron event
    const all = Promise.allSettled(jobs).then(done => {
      const failed = done.find(d => d.status === 'rejected')
      if (failed) throw failed.reason
    })
    ctx.waitUntil(all)
    await all
  },
}

export default worker
