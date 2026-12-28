/**
 * The daily rhythm of a week: what happens at the same time on most days (breakfast, meditation, co-work). The week and
 * the phone's agenda say it once, so the days have room for what is special (Roux, 28 Dec 2026). Pure, no dates: the
 * caller gives each event its day (1 Monday … 7 Sunday) and its times.
 */
export interface Dated<E> { event: E; day: number; title: string; at: string; to: string | null }
export interface Daily<E> { title: string; at: string; to: string | null; days: number[]; events: E[] }

/** On this many days of the week, something is part of the rhythm; on fewer it stays on its days */
export const MOST_DAYS = 4

export function rhythm<E>(items: Dated<E>[], most = MOST_DAYS): { daily: Daily<E>[]; rest: E[] } {
  const groups = new Map<string, Dated<E>[]>()
  for (const i of items) {
    // The time counts too: a breakfast that is at another hour one day is worth seeing on that day
    const key = `${i.title.trim().toLowerCase()}|${i.at}|${i.to ?? ''}`
    groups.set(key, [...(groups.get(key) ?? []), i])
  }
  const daily: Daily<E>[] = [], rest: E[] = []
  for (const g of groups.values()) {
    const days = [...new Set(g.map(i => i.day))].sort((a, b) => a - b)
    if (days.length >= most) daily.push({ title: g[0].title, at: g[0].at, to: g[0].to, days, events: [...g].sort((a, b) => a.day - b.day).map(i => i.event) })
    else rest.push(...g.map(i => i.event))
  }
  return { daily: daily.sort((a, b) => a.at.localeCompare(b.at) || a.title.localeCompare(b.title)), rest }
}
