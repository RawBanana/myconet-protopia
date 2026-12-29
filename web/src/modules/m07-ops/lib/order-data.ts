import type { SupabaseClient } from '@supabase/supabase-js'
import type { Db } from '@/core/types/database'
import type { BoardOrder, PlaceKind, Where } from './order'

/** What the board sorts by; null without migration 20270419900000 or for a visitor, and then the board stands as it did */
export async function loadBoardOrder(supabase: Db): Promise<BoardOrder | null> {
  // Not in the generated types yet
  const { data, error } = await (supabase as unknown as SupabaseClient).rpc('board_order')
  return error || !data ? null : (data as BoardOrder)
}

export interface Placing { kind: PlaceKind; id: string; place: Where | 'own' | null; step?: string | null; reason?: string; agreed?: boolean }
/** Says where something goes, or lifts what was said (place null). The error to show, or null when it's saved */
export async function savePlace(supabase: Db, p: Placing): Promise<string | null> {
  const { error } = await (supabase as unknown as SupabaseClient).rpc('board_place', {
    p_kind: p.kind, p_ref: p.id, p_place: p.place, p_step: p.step ?? null, p_reason: p.reason ?? null, p_agreed: p.agreed ?? false,
  })
  return error?.message ?? null
}
