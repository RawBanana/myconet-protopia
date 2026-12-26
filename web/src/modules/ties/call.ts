'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import type { SupabaseClient } from '@supabase/supabase-js'
import { createClient } from '@/core/lib/supabase/client'

/** Calls one database function, then shows the page as it is now. `busy` until the new page is there */
export function useTieCall() {
  const router = useRouter()
  const [sending, setSending] = useState(false)
  const [pending, start] = useTransition()
  const [error, setError] = useState('')
  async function call(fn: string, args: object): Promise<boolean> {
    setSending(true); setError('')
    const { error: e } = await (createClient() as unknown as SupabaseClient).rpc(fn, args)
    setSending(false)
    if (e) { setError(e.message); return false }
    start(() => router.refresh())
    return true
  }
  return { call, busy: sending || pending, error }
}
