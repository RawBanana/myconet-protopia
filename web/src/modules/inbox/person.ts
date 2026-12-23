/**
 * Who someone in Admin › Inbox is, from their stay, as plain functions so they can be tested (person.test.ts). A person
 * can have several stays; the inbox shows the one that matters now: here now, then the next one coming, then the
 * newest. Roux (21 Dec 2026): "before they click on it, as much useful information as they can get ... volunteer versus
 * nomad ... which cabin I'm in, very abbreviated".
 */
import { stageLabel } from '../m20-stays/lib/stages.ts'

export interface StayFacts {
  stage: string
  check_in: string | null
  check_out: string | null
  created_at: string
  guest_type?: string | null
  place_short?: string | null
}

const GONE = ['left', 'not_coming']

/** The stay that matters today (YYYY-MM-DD): here now, else the next arrival, else the newest still alive, else the newest */
export function pickStay<T extends StayFacts>(stays: T[], today: string): T | null {
  if (!stays.length) return null
  const here = stays.find(s => s.stage === 'on_site' || (!GONE.includes(s.stage) && s.check_in && s.check_out && s.check_in <= today && s.check_out > today))
  if (here) return here
  const coming = stays.filter(s => !GONE.includes(s.stage) && s.check_in && s.check_in > today).sort((a, b) => a.check_in!.localeCompare(b.check_in!))
  if (coming.length) return coming[0]
  const byNew = [...stays].sort((a, b) => b.created_at.localeCompare(a.created_at))
  return byNew.find(s => !GONE.includes(s.stage)) ?? byNew[0]
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
/** "2027-01-12" → "12 Jan" */
export const shortDay = (d: string) => `${Number(d.slice(8, 10))} ${MONTHS[Number(d.slice(5, 7)) - 1]}`

/** Where they are, in a few words: "Here until 12 Jan", "Arrives 5 Jan", "Left 3 Dec", or the stage */
export function stayStatus(s: StayFacts, today: string): string {
  if (s.stage === 'not_coming') return 'Not coming'
  const inside = s.check_in && s.check_out && s.check_in <= today && s.check_out > today
  if (s.stage === 'on_site' || (inside && !REQUEST_STAGES.includes(s.stage))) return s.check_out ? `Here until ${shortDay(s.check_out)}` : 'Here now'
  if (s.stage === 'left' || (s.check_out && s.check_out <= today && !REQUEST_STAGES.includes(s.stage))) return s.check_out ? `Left ${shortDay(s.check_out)}` : 'Left'
  if (REQUEST_STAGES.includes(s.stage)) return `${stageLabel(s.stage)}${s.check_in ? ` · ${shortDay(s.check_in)}${s.check_out ? `–${shortDay(s.check_out)}` : ''}` : ''}`
  if (s.check_in && s.check_in > today) return `Arrives ${shortDay(s.check_in)}`
  return stageLabel(s.stage)
}

/** Still a request, not a booking: the stage says more than the dates */
export const REQUEST_STAGES = ['new', 'talking', 'call_booked', 'waiting_list']

/** One short line for the conversation list: "Volunteer · GH1 · Here until 12 Jan" */
export function personLine(s: StayFacts | null, today: string): string {
  if (!s) return ''
  return [s.guest_type, s.place_short, stayStatus(s, today)].filter(Boolean).join(' · ')
}

/** Today in the community's time zone, as YYYY-MM-DD */
export function todayIn(timeZone: string | undefined, now = new Date()): string {
  try { return new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(now) } catch { return now.toISOString().slice(0, 10) }
}

/** "Glass house 1" → "GH1", "Private room 3" → "PR3", "Female dorm bed 2" → "FDB2", "Bamboo house" → "BH" */
export function shortPlace(name: string | null | undefined): string | null {
  if (!name?.trim()) return null
  const words = name.trim().split(/\s+/)
  const num = /^\d+$/.test(words[words.length - 1]) ? words.pop()! : ''
  const letters = words.map(w => w[0]?.toUpperCase() ?? '').join('').slice(0, 4)
  return `${letters}${num}` || null
}


