import type { SupabaseClient } from '@supabase/supabase-js'
import type { PathStep } from '@/modules/brain/lib'
import { goesTo, helps, isReady, plan, plus, stand, type Stand } from './lib'
import { loadPlan, onOurClock } from './server'

export interface OrderPost { key: string; day: string; at: string; slot: string; title: string | null; places: string[]; step: string | null; stand: Stand }

/** The posting plan in the order of events: what goes out next, which step it helps, and how much of the next seven days is ready */
export async function orderPosts(db: SupabaseClient, order: Promise<{ steps: PathStep[] }>): Promise<{ list: OrderPost[]; ready: number; of: number } | null> {
  const now = onOurClock(Date.now()), today = now.slice(0, 10)
  const ctx = await loadPlan(db, today, plus(today, 6), true, order).catch(() => null)
  if (!ctx) return null
  const all = plan(Array.from({ length: 7 }, (_, i) => plus(today, i)), ctx).map(i => ({ i, s: stand(i, now) })).filter(({ s }) => s !== 'skipped' && s !== 'missed')
  return {
    ready: all.filter(({ s }) => isReady(s)).length, of: all.length,
    list: all.filter(({ s }) => s !== 'posted').slice(0, 6).map(({ i, s }) => ({
      key: `${i.day}/${i.slot.id}`, day: i.day, at: i.at, slot: i.slot.name, title: i.topic?.title ?? i.asset?.name ?? null, places: goesTo(i), step: helps(i, ctx.program.steps)?.title ?? null, stand: s,
    })),
  }
}
