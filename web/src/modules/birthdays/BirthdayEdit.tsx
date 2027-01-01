'use client'
import { useState } from 'react'
import type { SupabaseClient } from '@supabase/supabase-js'
import { Button } from '@/core/components/v4'
import { createClient } from '@/core/lib/supabase/client'
import { useServerState } from '@/core/lib/use-server-state'
import BirthdayInput from './BirthdayInput'
import { birthdayText, readBirthday, type Birthday } from './birthdays'

/** Saves it, or takes it out with an empty text. Answers with what went wrong, or null */
export async function saveBirthday(who: { profileId: string | null; personId: string | null }, text: string, shown?: boolean): Promise<string | null> {
  const { day, month } = readBirthday(text)
  const { error } = await (createClient() as unknown as SupabaseClient).rpc('birthday_set', {
    p_profile: who.profileId, p_person: who.profileId ? null : who.personId, p_month: month || null, p_day: day || null, p_shown: shown ?? null,
  })
  return error ? error.message : null
}

/** One line of a person's Contact card for the team: their birthday, changed where it stands */
export default function BirthdayEdit({ who, birthday }: { who: { profileId: string | null; personId: string | null }; birthday: Birthday | null }) {
  // Shown as saved at once; the save itself has the page read again (LiveRefresh)
  const [now, setNow] = useServerState(birthday ? birthdayText(birthday.day, birthday.month) : '')
  const [draft, setDraft] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  async function save(text: string) {
    setBusy(true); setError('')
    const wrong = await saveBirthday(who, text)
    setBusy(false)
    if (wrong) return setError(wrong)
    setNow(text)
    setDraft(null)
  }
  return (
    <>
      <dt>Birthday</dt>
      <dd>
        {draft === null
          ? <span className="in-line"><button type="button" className={`in-v no-min-height${now ? '' : ' in-v--empty'}`} title="Change: Birthday" onClick={() => setDraft(now)}>{now || 'Add'}</button></span>
          : <span className="bd-edit">
            <BirthdayInput value={draft} onChange={setDraft} label="Birthday" disabled={busy} />
            <Button size="sm" disabled={busy || !draft || draft === now} onClick={() => void save(draft)}>Save</Button>
            {now && <Button size="sm" variant="quiet" disabled={busy} onClick={() => void save('')}>Remove</Button>}
            <Button size="sm" variant="quiet" disabled={busy} onClick={() => { setDraft(null); setError('') }}>Cancel</Button>
          </span>}
        {error && <small className="in-note in-note--bad" role="alert">{error}</small>}
      </dd>
    </>
  )
}
