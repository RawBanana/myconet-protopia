'use client'
import { useEffect, useState } from 'react'
import { createClient } from '@/core/lib/supabase/client'
import BirthdayInput from './BirthdayInput'
import { saveBirthday } from './BirthdayEdit'
import { birthdayText, loadBirthday } from './birthdays'

/** Your own birthday in Edit profile. Only you and the team see it, until you tick that everyone may. Saved as you choose */
export default function OwnBirthday() {
  const [me, setMe] = useState<string | null>(null)
  const [text, setText] = useState('')
  const [shown, setShown] = useState(false)
  // A removed birthday empties both lists
  const [round, setRound] = useState(0)
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState<{ text: string; bad: boolean } | null>(null)
  useEffect(() => {
    let live = true
    void (async () => {
      const supabase = createClient()
      const { data: { user } } = await supabase.auth.getUser()
      if (!user) return
      const b = await loadBirthday(supabase, { profile: user.id })
      if (!live) return
      if (b) { setText(birthdayText(b.day, b.month)); setShown(b.shown) }
      setMe(user.id)
    })()
    return () => { live = false }
  }, [])
  async function save(next: string, show: boolean) {
    setBusy(true); setNote(null)
    const wrong = await saveBirthday({ profileId: me, personId: null }, next, show)
    setBusy(false)
    setNote(wrong ? { text: 'Couldn’t save your birthday', bad: true } : { text: 'Saved', bad: false })
    return !wrong
  }
  if (!me) return null
  return (
    <div className="bd-own">
      <b>Birthday</b>
      <span className="bd-edit">
        <BirthdayInput key={round} value={text} label="Birthday" disabled={busy} onChange={v => { if (v) { setText(v); void save(v, shown) } }} />
        {text && <button type="button" disabled={busy} onClick={() => void save('', false).then(ok => { if (ok) { setText(''); setShown(false); setRound(n => n + 1) } })}>Remove</button>}
      </span>
      {text && <label><input type="checkbox" checked={shown} disabled={busy} onChange={e => { const v = e.target.checked; setShown(v); void save(text, v).then(ok => { if (!ok) setShown(!v) }) }} />Show it to everyone at Protopia when it’s coming up</label>}
      <small role={note?.bad ? 'alert' : 'status'}>{note?.text ?? (shown ? 'No year, so nobody sees your age' : 'Only you and the team see it. No year, so nobody sees your age')}</small>
    </div>
  )
}
