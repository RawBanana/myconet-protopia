import type { SupabaseClient } from '@supabase/supabase-js'
import { readBoard, type Board } from './lib'

/** The whole board in one read; null for anyone who isn't on the team, and before its database file is run */
export async function loadLights(db: unknown): Promise<Board | null> {
  const { data, error } = await (db as SupabaseClient).rpc('brain_lights_now')
  return error ? null : readBoard(data)
}
