import { cache } from 'react'
import type { User } from '@supabase/supabase-js'
import { createServiceClient } from '@/core/lib/supabase/service'

/**
 * Everyone who can sign in, asked once per request (service role, one call per 1,000 people): the stays and the contacts
 * each read the whole list, one after the other, on every opening of People, Bookings and the Inbox. Server only, after
 * the team check. Throws without a service role (a local checkout).
 */
export const signInList = cache(async (): Promise<User[]> => {
  const service = createServiceClient()
  const users: User[] = []
  for (let page = 1; page <= 20; page++) {
    const { data, error } = await service.auth.admin.listUsers({ page, perPage: 1000 })
    if (error) throw error
    users.push(...data.users)
    if (data.users.length < 1000) break
  }
  return users
})
