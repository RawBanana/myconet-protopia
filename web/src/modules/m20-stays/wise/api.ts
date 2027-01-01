/**
 * Reading the Wise account (server only). Every call here is a GET: nothing in the portal can send or move money.
 * WISE_API_TOKEN: a personal API key of the account (a secret of the hosting). Without it nothing here runs.
 */
import { readActivities, readStatement, type WiseFact } from './parse'

const BASE = 'https://api.wise.com/2026Q4'
export const wiseToken = () => process.env.WISE_API_TOKEN?.trim() || null
/** Only this profile of the account, when a key can read several (a person's own and their companies') */
const only = () => Number(process.env.WISE_PROFILE_ID) || null

export class WiseError extends Error { constructor(public status: number, what: string) { super(what) } }

async function get(path: string, token: string): Promise<unknown> {
  const res = await fetch(`${process.env.WISE_API_BASE || BASE}${path}`, { headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' }, cache: 'no-store', signal: AbortSignal.timeout(15_000) })
  if (res.ok) return res.json()
  throw new WiseError(res.status, res.status === 401 ? 'Wise doesn’t accept the key. Make a new one.' : res.status === 403 ? 'Wise doesn’t let this key read that.' : res.status === 429 ? 'Wise asked to wait. It is tried again within the hour.' : `Wise answered ${res.status}.`)
}

/** The profiles this portal reads: the one that was named, else the companies', never a person's own by itself */
export async function profiles(token: string): Promise<number[]> {
  const one = only()
  if (one) return [one]
  const rows = await get('/profiles', token)
  const all = (Array.isArray(rows) ? rows : []) as { id?: number; type?: string }[]
  return all.filter(p => p.type?.toUpperCase() === 'BUSINESS' && Number.isSafeInteger(p.id)).map(p => p.id!)
}

/** What came in since then. By statement where Wise allows it (with the payer's message), else by the activity list */
export async function readSince(token: string, ids: number[], since: Date): Promise<{ facts: WiseFact[]; way: 'statement' | 'activity' }> {
  const facts: WiseFact[] = [], from = since.toISOString(), to = new Date().toISOString()
  let way: 'statement' | 'activity' = 'statement'
  for (const id of ids) {
    try {
      const rows = await get(`/profiles/${id}/balances?types=STANDARD`, token) as { id: number; currency: string }[]
      for (const b of Array.isArray(rows) ? rows : []) {
        facts.push(...readStatement(await get(`/profiles/${id}/balance-statements/${b.id}/statement.json?${new URLSearchParams({ currency: b.currency, intervalStart: from, intervalEnd: to, type: 'COMPACT' })}`, token)))
      }
    } catch (e) {
      if (!(e instanceof WiseError) || e.status !== 403) throw e
      way = 'activity'
      let cursor: string | null = null
      for (let page = 0; page < 3; page++) {
        const a: { cursor?: string | null } = await get(`/profiles/${id}/activities?${new URLSearchParams({ since: from, until: to, status: 'COMPLETED', size: '100', ...(cursor ? { nextCursor: cursor } : {}) })}`, token) as { cursor?: string | null }
        facts.push(...readActivities(a))
        cursor = a.cursor ?? null
        if (!cursor) break
      }
    }
  }
  return { facts, way }
}
