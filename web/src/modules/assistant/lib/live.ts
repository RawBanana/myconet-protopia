import type { SupabaseClient } from '@supabase/supabase-js'
import { fmtDate } from '@/core/lib/format'
import { moduleOn } from '@/core/lib/modules'
import { priceLines, type DriverPrice } from '@/modules/shopping/driver.ts'
import { addDays, isoDow, mondayOf, readDuties, readWeek, todayIn } from '@/modules/schedule/store'

const DAYS = 8

/**
 * What the assistant knows about the coming days: the calendar and, where they're on, the published schedule and what the driver charges. Read with the
 * asker's own session, so the database gives only what they may see on those pages themselves.
 */
export async function liveSources(db: SupabaseClient): Promise<string> {
  const zone = process.env.COMMUNITY_TIME_ZONE || 'America/Costa_Rica'
  const today = todayIn(zone), monday = mondayOf(today), last = addDays(today, DAYS - 1)
  const now = new Date().toISOString()
  const schedule = moduleOn('schedule')
  const mondays = [monday, ...(last >= addDays(monday, 7) ? [addDays(monday, 7)] : [])]
  const [events, duties, weeks, driver] = await Promise.all([
    db.from('events').select('title, starts_at, ends_at, all_day, location').or(`ends_at.gte.${now},and(ends_at.is.null,starts_at.gte.${now})`)
      .lt('starts_at', new Date(Date.now() + DAYS * 86_400_000).toISOString()).order('starts_at').limit(150),
    schedule ? readDuties(db).catch(() => []) : [],
    schedule ? Promise.all(mondays.map(m => readWeek(db, m).catch(() => ({ week: null, slots: [] })))) : [],
    moduleOn('shopping') ? db.rpc('driver_prices_list').then(r => (r.data ?? []) as DriverPrice[], () => []) : [],
  ])
  const at = (d: string, all: boolean) => fmtDate(d, 'weekday', { timeZone: zone }) + (all ? '' : ` ${fmtDate(d, 'time', { timeZone: zone })}`)
  const out = [`<source name="Today">\nIt is ${at(new Date().toISOString(), false)} at the community (${today}).\n</source>`]
  const lines = ((events.data ?? []) as { title: string; starts_at: string; ends_at: string | null; all_day: boolean; location: string | null }[])
    .map(e => `- ${at(e.starts_at, e.all_day)}${e.ends_at && !e.all_day ? ` to ${fmtDate(e.ends_at, 'time', { timeZone: zone })}` : ''}: ${e.title}${e.location ? ` (${e.location})` : ''}`)
  if (lines.length) out.push(`<source name="Calendar">\nThe next ${DAYS} days:\n${lines.join('\n')}\n</source>`)

  const duty = new Map(duties.map(d => [d.id, d]))
  const byCell = new Map<string, string[]>()
  for (const w of weeks) {
    if (w.week?.status !== 'published') continue
    for (const s of w.slots) if (s.day >= today && s.day <= last && duty.has(s.duty_id)) {
      const cell = `${s.day}|${s.duty_id}`
      byCell.set(cell, [...(byCell.get(cell) ?? []), s.name])
    }
  }
  const crews = [...byCell].map(([cell, names]) => ({ day: cell.slice(0, 10), d: duty.get(cell.slice(11))!, names }))
    .sort((a, b) => a.day.localeCompare(b.day) || a.d.sort - b.d.sort)
    .map(c => `- ${DAY[isoDow(c.day) - 1]} ${c.day}, ${c.d.name}${c.d.times ? ` (${c.d.times})` : ''}: ${c.names.join(', ')}`)
  if (crews.length) out.push(`<source name="Schedule">\nWho is on what:\n${crews.join('\n')}\n</source>`)
  if (driver.length) out.push(`<source name="Driver prices">\nWhat the driver charges, one line for each price; a trip can have several, so name each one that fits. Where no price is known, say so and that they can ask for it in Shopping, Driver; never estimate, double a single price or make up a deal:\n${priceLines(driver)}\n</source>`)
  return out.join('\n\n')
}
const DAY = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']
