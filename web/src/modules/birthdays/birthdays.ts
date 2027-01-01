import type { SupabaseClient } from '@supabase/supabase-js'

/**
 * Birthdays (Roux, 1 Jan 2027): a day and a month, never a year, so nobody's age shows anywhere. The database decides who
 * sees what (instance/migrations/20270521900000_protopia_birthdays.sql): the team everyone's, other people only those of
 * someone who chose to show it, and nobody their own in the list of what's coming.
 */
export interface Birthday { month: number; day: number; shown: boolean }
/** In the next 7 days, for someone who is here. `id` is their page under /people; `here` false: they leave before it */
export interface Upcoming { id: string; name: string; day: string; until: string | null; here: boolean; shown: boolean }

export const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
/** 29 February is a birthday too */
export const daysIn = (month: number) => (month === 2 ? 29 : [4, 6, 9, 11].includes(month) ? 30 : 31)

/** "12 March", the way the database reads an answer (private.gap_read_birthday); empty until both are chosen */
export const birthdayText = (day: number, month: number) => (day && month ? `${Math.min(day, daysIn(month))} ${MONTHS[month - 1]}` : '')
export function readBirthday(text: string): { day: number; month: number } {
  const m = /^(\d{1,2}) ([A-Z][a-z]+)$/.exec(text.trim())
  const month = m ? MONTHS.indexOf(m[2]) + 1 : 0
  return month && Number(m![1]) >= 1 && Number(m![1]) <= daysIn(month) ? { day: Number(m![1]), month } : { day: 0, month: 0 }
}

/** Never throws: empty before the migration */
export async function loadUpcoming(db: unknown): Promise<Upcoming[]> {
  const { data } = await (db as SupabaseClient).rpc('birthdays_soon')
  return Array.isArray(data) ? (data as Upcoming[]) : []
}
export async function loadBirthday(db: unknown, who: { profile?: string | null; person?: string | null }): Promise<Birthday | null> {
  const { data } = await (db as SupabaseClient).rpc('birthday_get', { p_profile: who.profile ?? null, p_person: who.profile ? null : who.person ?? null })
  return (data as Birthday | null) ?? null
}

/** "Birthday today", "Birthday tomorrow", "Birthday in 3 days" */
export function birthdayWhen(day: string, today: string): string {
  const days = Math.round((Date.parse(day) - Date.parse(today)) / 864e5)
  return days <= 0 ? 'Birthday today' : days === 1 ? 'Birthday tomorrow' : `Birthday in ${days} days`
}
