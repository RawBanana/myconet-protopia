'use client'
import { useEffect } from 'react'
import { createClient } from '@/core/lib/supabase/client'
import { currentLang, tr } from '@/core/i18n/current'
import { isLang, LANG_COOKIE, LANGUAGES, type Lang } from '@/core/i18n/languages'
import './language-picker.css'

const remember = (lang: Lang) => { document.cookie = `${LANG_COOKIE}=${lang}; path=/; max-age=31536000; samesite=lax` }
const chosen = () => new RegExp(`(?:^|; )${LANG_COOKIE}=`).test(document.cookie)

/** Choose the portal's language: kept in this browser at once, and with the account for the next phone or computer */
export default function LanguagePicker({ signedIn = false }: { signedIn?: boolean }) {
  const lang = currentLang()
  const choose = async (next: Lang) => {
    remember(next)
    if (signedIn) {
      // Not waited for long: the page changes language even when saving it to the account is slow
      await Promise.race([createClient().auth.updateUser({ data: { lang: next } }).catch(() => null), new Promise(r => setTimeout(r, 2500))])
    }
    window.location.reload()
  }
  return (
    <label className="langp" title="Language">
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <circle cx="12" cy="12" r="9" /><path d="M3 12h18M12 3c2.6 2.5 3.9 5.5 3.9 9s-1.3 6.5-3.9 9c-2.6-2.5-3.9-5.5-3.9-9S9.4 5.5 12 3z" />
      </svg>
      <span className="langp-code" translate="no" aria-hidden="true">{lang.toUpperCase()}</span>
      <select aria-label="Language" value={lang} onChange={e => { if (isLang(e.target.value)) void choose(e.target.value) }} suppressHydrationWarning>
        {LANGUAGES.map(l => <option key={l.code} value={l.code} translate="no" lang={l.code}>{l.name}</option>)}
      </select>
    </label>
  )
}

/** On a phone or computer where nobody has chosen yet, the account's language; and the browser's own questions translated */
export function LanguageSetup({ saved }: { saved: string | null }) {
  useEffect(() => {
    if (isLang(saved) && !chosen()) {
      remember(saved)
      if (saved !== currentLang() && chosen()) window.location.reload()
    }
  }, [saved])
  useEffect(() => {
    if (currentLang() === 'en') return
    const { confirm, alert, prompt } = window
    window.confirm = m => confirm.call(window, m === undefined ? m : tr(String(m)))
    window.alert = m => alert.call(window, m === undefined ? m : tr(String(m)))
    window.prompt = (m, d) => prompt.call(window, m === undefined ? m : tr(String(m)), d)
    return () => { Object.assign(window, { confirm, alert, prompt }) }
  }, [])
  return null
}
