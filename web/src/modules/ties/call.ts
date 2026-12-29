'use client'

import type { SupabaseClient } from '@supabase/supabase-js'
import { createClient } from '@/core/lib/supabase/client'
import { useEach } from '@/core/lib/use-each'

/** Calls one database function for one row, then shows the page as it is now. `busy(key)` until the new page is there */
export function useTieCall() {
  const { run, busy, error } = useEach()
  const call = (key: string, fn: string, args: object) => run(key, () => (createClient() as unknown as SupabaseClient).rpc(fn, args))
  return { call, busy, error }
}
