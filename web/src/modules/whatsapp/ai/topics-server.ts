import type { SupabaseClient } from '@supabase/supabase-js'
import { COMMUNITY_NAME } from '@/core/lib/instance'
import { moduleOn } from '@/core/lib/modules'
import { aiReady, askJson } from '@/modules/brain/ai'
import { listPages } from '@/modules/playbook/store'
import { enqueueWhatsApp } from '../api'
import { aiStoreError, readAiSettings, saveAiSettings } from './store'
import { ANSWER_MAX, groupPrompt, readGroups, readSpoken, spokenPrompt, taught, teachAll, toTopics, unteach, waiting, type OpenQuestion, type Source, type SpokenAnswer, type Topic, type TopicKind, type TopicRow } from './topics'

/**
 * Guests' open questions as topics, read and written with the service client after the route has checked the person is an
 * admin. Table: instance/migrations/20270426900000_protopia_guest_questions.sql.
 */
export const TOPICS_MIGRATION = 'instance/migrations/20270426900000_protopia_guest_questions.sql'
const COLUMNS = 'id, question, area, kind, suggestion, source, reason'
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i
const DAY = 24 * 3600_000

type Err = { code?: string; message: string }
const missing = (e: Err) => ['PGRST205', '42P01', 'PGRST204', '42703', 'PGRST200'].includes(e.code ?? '')
const fail = (e: Err | null) => { if (e) throw new Error(missing(e) ? `This needs a database change that hasn’t been applied yet (${TOPICS_MIGRATION}).` : aiStoreError(e)) }

async function openRows(db: SupabaseClient) {
  const [questions, topics] = await Promise.all([
    db.from('whatsapp_ai_questions').select('id, question, contact_phone, contact_name, topic_id, created_at').eq('status', 'open').order('created_at', { ascending: false }).limit(300),
    db.from('whatsapp_ai_topics').select(COLUMNS).eq('status', 'open').limit(300),
  ])
  fail(questions.error); fail(topics.error)
  return { questions: (questions.data ?? []) as OpenQuestion[], topics: (topics.data ?? []) as TopicRow[] }
}

export interface TopicsPage { topics: Topic[]; /** Not grouped yet */ loose: number; /** Whether the AI can group them and match what's said */ ai: boolean }

export async function readTopics(db: SupabaseClient): Promise<TopicsPage> {
  const { questions, topics } = await openRows(db)
  const phones = [...new Set(questions.flatMap(q => { const d = q.contact_phone.replace(/\D/g, ''); return [d, `+${d}`] }))]
  const { data } = phones.length
    ? await db.from('whatsapp_messages').select('contact_phone').in('contact_phone', phones).in('direction', ['inbound', 'incoming', 'in', 'received']).neq('message_type', 'reaction').gte('created_at', new Date(Date.now() - DAY).toISOString()).limit(1000)
    : { data: [] }
  const recent = new Set(((data ?? []) as { contact_phone: string }[]).map(m => m.contact_phone.replace(/\D/g, '')))
  const open = new Set(topics.map(t => t.id))
  return { topics: toTopics(topics, questions, recent), loose: questions.filter(q => !q.topic_id || !open.has(q.topic_id)).length, ai: aiReady() }
}

/** For Today and Data gaps, read as the person themselves: nobody but an admin gets rows, and a missing table is nothing waiting */
export async function countWaiting(db: SupabaseClient): Promise<{ confirm: number; team: number }> {
  const { data } = await db.from('whatsapp_ai_questions').select('topic_id, topic:whatsapp_ai_topics(kind)').eq('status', 'open').limit(500)
  type Row = { topic_id: string | null; topic: { kind: TopicKind } | { kind: TopicKind }[] | null }
  return waiting(((data ?? []) as Row[]).map(q => ({ topic_id: q.topic_id, kind: (Array.isArray(q.topic) ? q.topic[0] : q.topic)?.kind ?? null })))
}

/** Groups what hasn't been grouped. Only the questions' words go to the AI, never who asked */
export async function groupQuestions(db: SupabaseClient, asker: SupabaseClient): Promise<void> {
  const { questions, topics } = await openRows(db)
  const open = new Set(topics.map(t => t.id))
  const loose = questions.filter(q => !q.topic_id || !open.has(q.topic_id)).slice(0, 40)
  if (!loose.length) return
  const [settings, pages] = await Promise.all([readAiSettings(db), moduleOn('playbook') ? listPages(asker).catch(() => []) : []])
  // Only what visitors may read: an answer goes to guests
  const sources: Source[] = [...settings.facts, ...pages.filter(p => p.audience === 'everyone').map(p => ({ title: `Playbook: ${p.title}`, text: p.body.slice(0, 5000) }))]
  const known = topics.filter(t => t.kind !== 'aside')
  const groups = readGroups(await askJson(groupPrompt(loose, known, sources, COMMUNITY_NAME), 75_000), loose, known, sources)
  for (const g of groups) {
    let id = g.topic
    if (!id) {
      const { data, error } = await db.from('whatsapp_ai_topics').insert({ question: g.question, area: g.area, kind: g.kind, suggestion: g.suggestion, source: g.source, reason: g.reason }).select('id').single()
      fail(error); id = data!.id as string
    }
    // Another tab may have grouped it in the meantime
    const { data, error } = await db.from('whatsapp_ai_questions').update({ topic_id: id }).in('id', g.ids).eq('status', 'open').or(`topic_id.is.null,topic_id.not.in.(${[...open, id].join(',')})`).select('id')
    fail(error)
    if (!g.topic && !data?.length) await db.from('whatsapp_ai_topics').delete().eq('id', id)
  }
}

/** What someone said, matched to the open topics. Nothing is saved: they check it first */
export async function matchSpoken(db: SupabaseClient, text: string): Promise<SpokenAnswer[]> {
  if (!text.trim()) throw new Error('Say or write something first.')
  const topics = (await readTopics(db)).topics.filter(t => t.kind !== 'aside')
  if (!topics.length) return []
  return readSpoken(await askJson(spokenPrompt(text, topics), 45_000), text, topics)
}

/** The open topic behind an id; a question that hasn't been grouped gets one of its own */
async function openTopic(db: SupabaseClient, id: string): Promise<TopicRow> {
  const own = id.startsWith('q:') ? id.slice(2) : null
  if (!UUID.test(own ?? id)) throw new Error('No question.')
  if (!own) {
    const { data, error } = await db.from('whatsapp_ai_topics').select(COLUMNS).eq('id', id).eq('status', 'open').maybeSingle()
    fail(error)
    if (!data) throw new Error('Someone already dealt with this one.')
    return data as TopicRow
  }
  const { data: q, error } = await db.from('whatsapp_ai_questions').select('id, question').eq('id', own).eq('status', 'open').maybeSingle()
  fail(error)
  if (!q) throw new Error('Someone already dealt with this one.')
  return ownTopic(db, q.id as string, q.question as string)
}

async function ownTopic(db: SupabaseClient, questionId: string, question: string): Promise<TopicRow> {
  const made = await db.from('whatsapp_ai_topics').insert({ question }).select(COLUMNS).single()
  fail(made.error)
  const moved = await db.from('whatsapp_ai_questions').update({ topic_id: made.data!.id }).eq('id', questionId)
  fail(moved.error)
  return made.data as TopicRow
}

export interface AnswerInput { id: string; answer: string; /** Who also gets it on WhatsApp; `ref` makes a retry send once */ send?: { phone: string; ref: string }[] }

/**
 * Saves answers: taught to the assistant (one entry per topic, all in one save), and every question of the topic is
 * answered. It goes to a guest only when `send` names them. Returns the saved topics' ids and who didn't get it, with why.
 */
export async function answerTopics(db: SupabaseClient, items: AnswerInput[], by: string): Promise<{ ids: string[]; unsent: { phone: string; why: string }[] }> {
  if (!items.length || items.length > 60) throw new Error('Write the answer first.')
  const texts = items.map(i => i.answer.replace(/[<>]/g, '').trim())
  if (texts.some(t => !t)) throw new Error('Write the answer first.')
  if (texts.some(t => t.length > ANSWER_MAX)) throw new Error(`Keep the answer under ${ANSWER_MAX} characters.`)
  const topics: TopicRow[] = []
  for (const i of items) topics.push(await openTopic(db, i.id))

  const s = await readAiSettings(db)
  const lines = topics.map((t, n) => ({ question: t.question, answer: texts[n] }))
  const saved = await saveAiSettings(db, { ...s, facts: teachAll(s.facts, lines) }, by, `Taught: ${lines.map(l => l.question).join(' · ')}`.slice(0, 300))
  const full = lines.some(l => !taught(saved.facts, l.question, l.answer)) || saved.facts.length < s.facts.length
  if (full) {
    await saveAiSettings(db, s, by, 'Put back: no room for a new answer')
    throw new Error('What the assistant knows is full. Shorten a section under “What it knows”, then try again.')
  }

  const now = new Date().toISOString()
  const unsent: { phone: string; why: string }[] = []
  for (const [n, t] of topics.entries()) {
    const done = { status: 'answered', answer: texts[n], answered_by: by, answered_at: now }
    fail((await db.from('whatsapp_ai_topics').update(done).eq('id', t.id)).error)
    const { data: rows, error } = await db.from('whatsapp_ai_questions').update({ ...done, taught: true }).eq('topic_id', t.id).eq('status', 'open').select('contact_phone')
    fail(error)
    const asked = new Set((rows ?? []).map(r => String(r.contact_phone).replace(/\D/g, '')))
    for (const to of items[n].send ?? []) {
      const phone = String(to.phone).replace(/\D/g, '')
      if (!asked.has(phone) || !UUID.test(to.ref)) continue
      try { await enqueueWhatsApp(db, { kind: 'text', text: texts[n], to: phone }, 'portal', to.ref) }
      catch (e) { unsent.push({ phone, why: e instanceof Error ? e.message : 'Not sent.' }) }
    }
  }
  return { ids: topics.map(t => t.id), unsent }
}

/** Off the list: not needed, or nothing to teach. Returns the topics' ids, for Undo */
export async function dismissTopics(db: SupabaseClient, ids: string[]): Promise<string[]> {
  const out: string[] = []
  for (const id of ids.slice(0, 100)) {
    const t = await openTopic(db, id)
    fail((await db.from('whatsapp_ai_topics').update({ status: 'dismissed' }).eq('id', t.id)).error)
    fail((await db.from('whatsapp_ai_questions').update({ status: 'dismissed' }).eq('topic_id', t.id).eq('status', 'open')).error)
    out.push(t.id)
  }
  return out
}

/** Puts topics back as they were before they were answered or taken off; a taught answer is taken out of the facts again */
export async function undoTopics(db: SupabaseClient, ids: string[], by: string): Promise<void> {
  const list = ids.filter(id => UUID.test(id)).slice(0, 100)
  const { data, error } = await db.from('whatsapp_ai_topics').select('id, question, answer, status').in('id', list).neq('status', 'open')
  fail(error)
  const rows = (data ?? []) as { id: string; question: string; answer: string | null; status: string }[]
  const answers = rows.filter(r => r.status === 'answered' && r.answer)
  if (answers.length) {
    const s = await readAiSettings(db)
    await saveAiSettings(db, { ...s, facts: answers.reduce((f, r) => unteach(f, r.question, r.answer!), s.facts) }, by, `Taken back: ${answers.map(r => r.question).join(' · ')}`.slice(0, 300))
  }
  for (const r of rows) {
    // Only the questions this settled: one answered another way keeps its answer
    let q = db.from('whatsapp_ai_questions').update({ status: 'open', answer: null, taught: false, answered_by: null, answered_at: null }).eq('topic_id', r.id).eq('status', r.status)
    if (r.status === 'answered') q = q.eq('answer', r.answer ?? '')
    fail((await q).error)
    fail((await db.from('whatsapp_ai_topics').update({ status: 'open', answer: null, answered_by: null, answered_at: null }).eq('id', r.id)).error)
  }
}

/** Something set aside that does need an answer */
export async function needsAnswer(db: SupabaseClient, id: string): Promise<void> {
  const t = await openTopic(db, id)
  fail((await db.from('whatsapp_ai_topics').update({ kind: 'team', reason: null }).eq('id', t.id)).error)
}

/** A question that was grouped with the wrong ones gets a place of its own */
export async function splitQuestion(db: SupabaseClient, questionId: string): Promise<void> {
  if (!UUID.test(questionId)) throw new Error('No question.')
  const { data: q, error } = await db.from('whatsapp_ai_questions').select('id, question').eq('id', questionId).eq('status', 'open').maybeSingle()
  fail(error)
  if (!q) throw new Error('Someone already dealt with this one.')
  await ownTopic(db, q.id as string, q.question as string)
}
