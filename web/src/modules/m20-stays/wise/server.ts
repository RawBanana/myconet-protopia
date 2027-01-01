/**
 * Payments from Wise on the server: keep what we hear, find whose it is, mark a clear one as paid, tell the people who are told today.
 * The database does the counting (instance/migrations/20270526900000_protopia_wise.sql); the decision is match.ts. Every function takes
 * the service client, so each caller checks who is asking first. Nothing here sends money.
 */
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Db } from '@/core/types/database'
import { showInMembers } from '../lib/account'
import { appUrl, sendStayMessage } from '../lib/mail'
import { toGuest, toTeam } from '../lib/messages'
import { findRef } from '../lib/names.ts'
import { tellBooker } from '../lib/notify'
import { logStay } from '../lib/server'
import { money, partyName } from '../lib/show'
import type { StayPersonRow, StayRow } from '../lib/types'
import { profiles, readSince, WiseError, wiseToken } from './api'
import { clear, type How, type MatchStay } from './match'
import { senderWords, type WiseFact } from './parse'

/** A row of stay_incoming_payments */
interface Row {
  id: string; received_at: string | null; created_at: string; amount: number | null; currency: string | null; sender: string | null; reference: string | null; subject: string | null
  seen: Record<string, string>; how: How | 'hand' | null; stay_id: string | null; matched_by: string | null; set_aside_at: string | null; returned_at: string | null; by_hand: boolean
  before: { counted?: boolean; did?: string } | null
}
interface Settled { did: 'made' | 'claimed' | 'tied' | 'nothing'; payment: string; stage: StayRow['stage']; was: StayRow['stage'] }
interface Data { stays: MatchStay[]; not_guests: string[] }
export type Took = 'matched' | 'waiting' | 'returned' | 'ignored'

const DAY = 86_400_000
/** Older money was handled before: a person decides */
const OLD = 10 * DAY

async function call<T>(service: Db, fn: string, args: Record<string, unknown> = {}): Promise<T> {
  const { data, error } = await (service as unknown as SupabaseClient).rpc(fn, args)
  if (error) throw Object.assign(new Error(error.message), { code: error.code })
  return data as T
}
export const matchData = (service: Db) => call<Data>(service, 'wise_match_data')
export async function refPrefix(service: Db): Promise<string> {
  return (await service.from('stay_settings').select('ref_prefix').maybeSingle()).data?.ref_prefix ?? 'STAY'
}

/** Keeps one word from Wise and, when it is clear whose it is, puts it on their stay */
export async function take(service: Db, f: WiseFact, prefix: string): Promise<Took> {
  const row = await keep(service, f)
  return row ? decide(service, row, prefix, f.returned) : 'ignored'
}

export async function keep(service: Db, f: WiseFact): Promise<Row | null> {
  const row = await call<Row | null>(service, 'wise_keep', { p: { source: f.source, id: f.id, at: f.at, amount: f.amount, currency: f.currency, sender: f.sender, sender_words: senderWords(f.sender), reference: f.reference, subject: f.subject ?? null, returned: !!f.returned, only_fill: !!f.onlyFill } })
  return row?.id ? row : null
}

export async function decide(service: Db, row: Row, prefix: string, returned = false, known?: Data): Promise<Took> {
  if (returned) {
    if (!row.returned_at) await call(service, 'wise_undo', { p_id: row.id, p_by: null, p_returned: true })
    return 'returned'
  }
  if (row.returned_at || row.set_aside_at) return 'waiting'
  // The email's own word isn't enough to count money: Wise has to have said it
  const proven = Object.keys(row.seen ?? {}).some(k => k !== 'email')
  const came = { amount: row.amount === null ? null : Number(row.amount), currency: row.currency, sender: row.sender, reference: findRef(prefix, row.reference) ? row.reference : findRef(prefix, row.subject) ?? row.reference, at: row.received_at }
  const old = Date.now() - Date.parse(row.received_at ?? row.created_at) > OLD
  let waiting = !row.stay_id
  if (row.stay_id) {
    const open = proven && !row.before?.counted && row.before?.did !== 'tied' && !!row.before?.did
    const code = row.matched_by || row.how === 'code' ? null : findRef(prefix, came.reference)
    if (!open && !code) return 'matched'
    const data = known ?? await matchData(service), mine = data.stays.find(s => s.id === row.stay_id), named = code ? data.stays.find(s => s.ref === code) : null
    // Matched by name, and now the message says another booking: that one is right
    if (named && mine && named.id !== mine.id) { await call(service, 'wise_undo', { p_id: row.id, p_by: null }); waiting = true; known = undefined }
    else if (open && !old && clear(data.stays, came, prefix)?.stay.id === row.stay_id) { await settle(service, row, row.stay_id, row.how ?? 'name', true); return 'matched' }
    else return 'matched'
  }
  if (!waiting || row.by_hand || old) return 'waiting'
  const data = known ?? await matchData(service), hit = clear(data.stays, came, prefix)
  if (hit) { await settle(service, row, hit.stay.id, hit.how, proven); return 'matched' }
  const words = senderWords(row.sender)
  if (words && data.not_guests.includes(words)) await call(service, 'wise_aside', { p_id: row.id, p_by: null })
  return 'waiting'
}

/** Puts it on the stay. Counting a first payment does what an admin's Checked does: the guest gets "You're coming!" */
export async function settle(service: Db, row: Pick<Row, 'id' | 'amount' | 'currency' | 'sender'>, stayId: string, how: How | 'hand', check: boolean, by: string | null = null, counts: number | null = null, remember = false): Promise<Settled> {
  const s = await call<Settled>(service, 'wise_settle', { p_id: row.id, p_stay: stayId, p_how: how, p_check: check, p_by: by, p_counts: counts, p_remember: remember })
  if (s.did === 'nothing') return s
  const sum = money(row.amount === null ? null : Number(row.amount), row.currency ?? 'USD')
  await logStay(service, stayId, 'wise', { by, body: `${sum}${row.sender ? ` from ${row.sender}` : ''}${s.did === 'tied' ? ': the payment that was written down already' : by ? ' (matched by hand)' : how === 'code' ? ' (by its booking code)' : how === 'sender' ? ' (by who sent it)' : ' (by name and amount)'}`, data: { wise: row.id, payment: s.payment } })
  if (s.did === 'tied') return s
  if (check && ['deposit_paid', 'fully_paid', 'arriving', 'on_site'].includes(s.stage)) await showInMembers(service, stayId)
  const [{ data: stay }, { data: people }] = await Promise.all([service.from('stays').select('*').eq('id', stayId).maybeSingle(), service.from('stay_people').select('*').eq('stay_id', stayId).order('sort_order')])
  if (!stay) return s
  if (check && s.was === 'confirmed' && ['deposit_paid', 'fully_paid'].includes(s.stage)) await tellBooker(service, stayId, link => toGuest.coming(stay as StayRow, link))
  // The person who matched it by hand knows
  if (!by && how !== 'hand') await sendStayMessage(service, stayId, 'team', toTeam.wiseReceived(partyName((people ?? []) as StayPersonRow[]), sum, stay.ref, `${appUrl()}/admin/stays/${stayId}`, how, check), 'team')
  return s
}

// ── The account ──────────────────────────────────────────────────────────────
interface Reading { profiles: number[]; ok_at: string | null }
const reading = (service: Db) => (service as unknown as SupabaseClient).from('wise_reading')

/** Whose account it is, so that nobody else's Wise can tell us about money. Empty: not connected */
export async function ourProfiles(service: Db): Promise<number[]> {
  if (Number(process.env.WISE_PROFILE_ID)) return [Number(process.env.WISE_PROFILE_ID)]
  const token = wiseToken()
  if (!token) return []
  const { data } = await reading(service).select('profiles').maybeSingle()
  const had = ((data as Reading | null)?.profiles ?? []).map(Number)
  if (had.length) return had
  const ids = await profiles(token)
  await reading(service).update({ profiles: ids }).eq('id', true)
  return ids
}
export const heard = (service: Db) => reading(service).update({ heard_at: new Date().toISOString() }).eq('id', true)
export const wiseOn = () => !!(wiseToken() || Number(process.env.WISE_PROFILE_ID))

const PER_RUN = 12

/**
 * Reads what came in since the last time (the first time: three days), and looks again at what still waits: a stay may have been said yes to
 * since. Safe to run at any time. A few new ones a run, since a Worker may make only so many calls
 */
export async function look(service: Db): Promise<{ found: number; matched: number; problem: string | null }> {
  const token = wiseToken(), now = new Date(), out = { found: 0, matched: 0, problem: null as string | null }
  const prefix = await refPrefix(service)
  const { data: rows } = await (service as unknown as SupabaseClient).from('stay_incoming_payments').select('*').gt('created_at', new Date(now.getTime() - 45 * DAY).toISOString()).limit(1000)
  const have = (rows ?? []) as Row[], fresh = new Map<string, Row>()
  if (token) {
    try {
      const { data } = await reading(service).select('profiles, ok_at').maybeSingle(), last = (data as Reading | null)?.ok_at
      const since = new Date(Math.max(last ? Date.parse(last) - 2 * DAY : now.getTime() - 3 * DAY, now.getTime() - 30 * DAY))
      const ids = await profiles(token)
      if (!ids.length) throw new WiseError(0, 'This key belongs to a person, not to a company. Say which account with WISE_PROFILE_ID.')
      const { facts, way } = await readSince(token, ids, since)
      // Only what says something new
      const news = facts.filter(f => { const r = have.find(x => x.seen?.[f.source] === f.id); return !r || (!r.sender && f.sender) || (!r.reference && f.reference) }).sort((a, b) => (a.at ?? '').localeCompare(b.at ?? ''))
      for (const f of news.slice(0, PER_RUN)) { const r = await keep(service, f); if (r) { fresh.set(r.id, r); out.found++ } }
      await reading(service).update({ profiles: ids, way, tried_at: now.toISOString(), problem: null, ...(news.length <= PER_RUN ? { ok_at: now.toISOString() } : {}) }).eq('id', true)
    } catch (e) {
      console.error('wise read', e)
      out.problem = e instanceof WiseError ? e.message : 'Wise can’t be reached right now. It is tried again within the hour.'
      await reading(service).update({ tried_at: now.toISOString(), problem: out.problem }).eq('id', true)
    }
  }
  const todo = [...fresh.values(), ...have.filter(r => !fresh.has(r.id) && !r.stay_id && !r.set_aside_at && !r.returned_at && !r.by_hand)].slice(0, 60)
  let data = todo.length ? await matchData(service) : undefined
  for (const r of todo) {
    const had = r.stay_id
    try {
      if (await decide(service, r, prefix, false, data) === 'matched' && !had) { out.matched++; data = await matchData(service) }
    } catch (e) { console.error('wise decide', r.id, e) }
  }
  return out
}
