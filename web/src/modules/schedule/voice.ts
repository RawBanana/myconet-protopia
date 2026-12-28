/**
 * Spoken feedback on the board ("Mira can't clean on Tuesday, she's cooking", "Lena and I are on an excursion
 * Thursday", "Lena only does 5 hours"): the AI reads it against this week's board and proposes small changes to
 * the board as it is. Nothing is saved here: the team sees the changes and applies them with the usual actions.
 */
import type { Duty, Here, Slot } from './store'

export type VoiceChange =
  | { kind: 'cell'; day: string; duty_id: string; names: string[]; why: string }
  | { kind: 'away'; name: string; starts_on: string; ends_on: string; why: string }
  | { kind: 'hours'; profile_id: string; name: string; hours: number; why: string }

export interface VoiceInput {
  text: string
  days: string[]
  duties: Pick<Duty, 'id' | 'name' | 'section' | 'days' | 'active'>[]
  slots: Pick<Slot, 'day' | 'duty_id' | 'name'>[]
  here: Pick<Here, 'day' | 'profile_id' | 'name'>[]
  people: { profile_id: string; name: string; hours: number }[]
  today: string
}

const DAY = /^\d{4}-\d{2}-\d{2}$/
const isoDow = (day: string) => { const d = new Date(`${day}T12:00:00Z`).getUTCDay(); return d === 0 ? 7 : d }
const WEEKDAY = ['', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']

export function voicePrompt(v: VoiceInput): string {
  const duties = v.duties.filter(d => d.active)
  const board = v.days.map(day => {
    const cells = duties.filter(d => d.days.includes(isoDow(day))).map(d => {
      const names = v.slots.filter(s => s.day === day && s.duty_id === d.id).map(s => s.name)
      return `  ${d.name} [${d.id}]: ${names.length ? names.join(', ') : '(empty)'}`
    })
    const here = [...new Set(v.here.filter(h => h.day === day).map(h => h.name))]
    return `${WEEKDAY[isoDow(day)]} ${day} (here: ${here.join(', ') || 'nobody'})\n${cells.join('\n')}`
  }).join('\n')
  const people = v.people.map(p => `  ${p.name} [${p.profile_id}]: ${Number(p.hours)} h a week`).join('\n')
  return `You help the team of a residential community adjust its weekly kitchen schedule (the board) from spoken feedback.
Today is ${v.today}. Change the board as it is, as little as needed; never plan it again from scratch.
House rules: nobody cooks and cleans on the same day, nobody has two meals in a day, nobody does the same duty two days running.
When someone is taken off a cell, put someone who is here that day and free under these rules in their place, or leave the seat out.
Someone off site (an excursion, a trip, sick, gone) for some days is "away": that takes them off every duty on those days by itself.

The board this week:
${board}

People on the rota and their hours a week:
${people || '  (none listed)'}

Feedback (spoken, so names may be misheard: match them to the names above):
"""${v.text.slice(0, 4000)}"""

Answer with JSON only, no other text:
{"summary": "one short sentence", "changes": [
  {"kind": "cell", "day": "YYYY-MM-DD", "duty_id": "<id from the board>", "names": ["everyone in that cell after the change"], "why": "short"},
  {"kind": "away", "name": "<name>", "starts_on": "YYYY-MM-DD", "ends_on": "YYYY-MM-DD", "why": "short"},
  {"kind": "hours", "profile_id": "<id from the list>", "hours": 5, "why": "short"}
]}
Leave changes empty if the feedback asks for nothing on the board.`
}

/** The AI's answer, kept only where it names real days, duties and people */
export function parseVoice(raw: string, v: VoiceInput): { summary: string; changes: VoiceChange[] } | null {
  const start = raw.indexOf('{'), end = raw.lastIndexOf('}')
  if (start < 0 || end <= start) return null
  let data: { summary?: unknown; changes?: unknown }
  try { data = JSON.parse(raw.slice(start, end + 1)) } catch { return null }
  const duties = new Map(v.duties.map(d => [d.id, d]))
  const people = new Map(v.people.map(p => [p.profile_id, p]))
  const names = new Map([...v.here.map(h => h.name), ...v.people.map(p => p.name)].map(n => [n.toLowerCase(), n]))
  const inWeek = (d: unknown): d is string => typeof d === 'string' && DAY.test(d)
  const why = (c: Record<string, unknown>) => String(c.why ?? '').slice(0, 200)
  const changes: VoiceChange[] = []
  for (const c of Array.isArray(data.changes) ? data.changes as Record<string, unknown>[] : []) {
    if (!c || typeof c !== 'object') continue
    if (c.kind === 'cell' && inWeek(c.day) && v.days.includes(c.day) && typeof c.duty_id === 'string' && duties.has(c.duty_id) && Array.isArray(c.names)) {
      const list = [...new Set(c.names.map(n => names.get(String(n).trim().toLowerCase())).filter((n): n is string => !!n))]
      if (list.length !== c.names.length) continue // a name nobody here has: the team does it by hand
      changes.push({ kind: 'cell', day: c.day, duty_id: c.duty_id, names: list, why: why(c) })
    } else if (c.kind === 'away' && inWeek(c.starts_on) && typeof c.name === 'string' && names.has(c.name.trim().toLowerCase())) {
      const ends = inWeek(c.ends_on) && c.ends_on >= c.starts_on ? c.ends_on : c.starts_on
      if (ends < v.today) continue
      changes.push({ kind: 'away', name: names.get(c.name.trim().toLowerCase())!, starts_on: c.starts_on, ends_on: ends, why: why(c) })
    } else if (c.kind === 'hours' && typeof c.profile_id === 'string' && people.has(c.profile_id)) {
      const h = Number(c.hours)
      if (!Number.isFinite(h) || h < 0 || h > 60) continue
      changes.push({ kind: 'hours', profile_id: c.profile_id, name: people.get(c.profile_id)!.name, hours: Math.round(h * 2) / 2, why: why(c) })
    }
  }
  return { summary: String(data.summary ?? '').slice(0, 300), changes: changes.slice(0, 30) }
}

export async function readVoice(v: VoiceInput, timeoutMs = 25000): Promise<{ summary: string; changes: VoiceChange[] }> {
  const apiKey = process.env.MINIMAX_API_KEY
  if (!apiKey) throw new Error('The assistant isn’t set up here (no AI key).')
  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), timeoutMs)
  try {
    const res = await fetch('https://api.minimax.io/v1/chat/completions', {
      method: 'POST', signal: ctrl.signal,
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
      body: JSON.stringify({ model: 'MiniMax-M3.1-Flash', reasoning_effort: 'low', max_completion_tokens: 4000, messages: [{ role: 'user', content: voicePrompt(v) }] }),
    })
    if (!res.ok) throw new Error(`The assistant didn’t answer (${res.status}). Try again or change the cells by hand.`)
    const data = await res.json().catch(() => ({})) as { choices?: { message?: { content?: string } }[] }
    const out = parseVoice(data.choices?.[0]?.message?.content ?? '', v)
    if (!out) throw new Error('The assistant’s answer was unreadable. Try saying it again.')
    return out
  } catch (e) {
    if ((e as Error).name === 'AbortError') throw new Error('The assistant took too long. Try again.')
    throw e
  } finally { clearTimeout(timer) }
}
