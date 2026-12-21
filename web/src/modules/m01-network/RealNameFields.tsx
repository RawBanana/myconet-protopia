'use client'
import { useEffect, useState } from 'react'
import { Input } from '@/core/components/ui/input'
import type { SupabaseClient } from '@supabase/supabase-js'
import { createClient } from '@/core/lib/supabase/client'
import { Field } from './ProfileFormParts'

// profile_real_names is an instance table (20270210900800), not in the generated types
const untyped = () => createClient() as unknown as SupabaseClient

// The real name behind a nickname (public.profile_real_names): only you and the team see it. Saved when a field loses
// focus, apart from the profile's own Save, since it lives in its own table.
export function RealNameFields() {
  const [me, setMe] = useState<string | null>(null)
  const [first, setFirst] = useState('')
  const [last, setLast] = useState('')
  const [note, setNote] = useState<string | null>(null)

  useEffect(() => {
    const supabase = untyped()
    let live = true
    ;(async () => {
      const { data: { user } } = await supabase.auth.getUser()
      if (!user || !live) return
      setMe(user.id)
      const { data } = await supabase.from('profile_real_names').select('first_name, last_name').eq('profile_id', user.id).maybeSingle()
      if (!live || !data) return
      setFirst(data.first_name ?? '')
      setLast(data.last_name ?? '')
    })()
    return () => { live = false }
  }, [])

  async function save() {
    if (!me) return
    const f = first.trim().slice(0, 80)
    const l = last.trim().slice(0, 80)
    const supabase = untyped()
    const { error } = f || l
      ? await supabase.from('profile_real_names').upsert({ profile_id: me, first_name: f || null, last_name: l || null, updated_at: new Date().toISOString() })
      : await supabase.from('profile_real_names').delete().eq('profile_id', me)
    setNote(error ? 'Couldn’t save your real name' : 'Saved')
  }

  if (!me) return null
  return (
    <div className="grid sm:grid-cols-2 gap-4">
      <Field label="Real first name" hint={note ?? 'If it differs from the name people see. Only you and the team see it'}>
        <Input value={first} onChange={e => { setFirst(e.target.value); setNote(null) }} onBlur={save} placeholder="e.g. Jeremy" />
      </Field>
      <Field label="Real last name">
        <Input value={last} onChange={e => { setLast(e.target.value); setNote(null) }} onBlur={save} placeholder="e.g. Akers" />
      </Field>
    </div>
  )
}
