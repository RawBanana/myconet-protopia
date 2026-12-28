'use client'

import { useState, type ReactNode } from 'react'
import { useRouter } from 'next/navigation'
import type { SupabaseClient } from '@supabase/supabase-js'
import { createClient } from '@/core/lib/supabase/client'
import { Button } from '@/core/components/v4'
import { CATEGORIES, COST_EVERY, LOGIN_WITH, MFA, MFA_KIND, STATUS, type Account, type Person } from './accounts'

type Values = Record<string, string>
const FIELDS = ['name', 'category', 'used_for', 'login_url', 'login_name', 'login_with', 'owner_id', 'owner_name', 'backup_id', 'backup_name', 'mfa', 'mfa_kind', 'mfa_id', 'mfa_name',
  'recovery_id', 'recovery_name', 'vault_url', 'password_at', 'cost', 'currency', 'cost_every', 'renews_on', 'note', 'status'] as const
const START: Values = { category: 'listing', login_with: 'unknown', mfa: 'unknown', currency: 'USD', cost_every: 'unknown', status: 'active' }

/** Adds or changes an account. Only what changed is sent; the database refuses anything that looks like a password */
export default function AccountForm({ account, people, onDone, onCancel }: { account: Account | null; people: Person[]; onDone: () => void; onCancel: () => void }) {
  const router = useRouter()
  const [first] = useState<Values>(() => Object.fromEntries(FIELDS.map(f => [f, String((account as unknown as Record<string, unknown>)?.[f] ?? (account ? '' : START[f] ?? ''))])))
  const [v, setV] = useState(first)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const set = (x: Values) => setV(o => ({ ...o, ...x }))

  async function save(e: React.FormEvent) {
    e.preventDefault()
    setBusy(true); setError('')
    const changed = Object.fromEntries(FIELDS.filter(f => !account || v[f] !== first[f]).map(f => [f, v[f]]))
    const { error: err } = await (createClient() as unknown as SupabaseClient).rpc('account_save', { b: { ...changed, ...(account ? { id: account.id, updated_at: account.updated_at } : {}) } })
    setBusy(false)
    if (err) { setError(err.code === 'P0001' || err.code === '42501' ? err.message : 'Something in there isn’t right. Check it and try again.'); return }
    router.refresh()
    onDone()
  }

  const text = (f: string, label: string, more: { hint?: string; type?: string; max?: number; placeholder?: string } = {}) => (
    <label className="v4-field"><span>{label}{more.hint && <small>{more.hint}</small>}</span>
      <input className="v4-input" type={more.type ?? 'text'} inputMode={more.type === 'number' ? 'decimal' : undefined} step={more.type === 'number' ? '0.01' : undefined} min={more.type === 'number' ? 0 : undefined}
        maxLength={more.max} placeholder={more.placeholder} autoComplete="off" value={v[f]} onChange={e => set({ [f]: e.target.value })} /></label>
  )
  const choice = (f: string, label: string, options: Record<string, string>, empty?: string) => (
    <label className="v4-field"><span>{label}</span>
      <select className="v4-input" value={v[f]} onChange={e => set({ [f]: e.target.value })}>
        {empty && <option value="">{empty}</option>}
        {Object.entries(options).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
      </select></label>
  )
  const person = (f: string, label: string, hint?: string) => <PersonField key={f} label={label} hint={hint} id={v[`${f}_id`]} name={v[`${f}_name`]} people={people} onChange={(id, name) => set({ [`${f}_id`]: id, [`${f}_name`]: name })} />
  const two = (...x: ReactNode[]) => <div className="acc-two">{x.map((c, i) => <div key={i}>{c}</div>)}</div>

  return (
    <form onSubmit={save} className="v4-form v4-modal acc-form">
      {two(text('name', 'Name', { max: 80, placeholder: 'The site or service' }), choice('category', 'Kind', Object.fromEntries(CATEGORIES.map(c => [c.key, c.label]))))}
      {text('used_for', 'What it’s for', { max: 300 })}
      {text('login_url', 'Sign-in page', { type: 'url', max: 500, placeholder: 'https://' })}
      {two(text('login_name', 'Login', { hint: 'the email or username', max: 200 }), choice('login_with', 'Way in', LOGIN_WITH))}
      {text('vault_url', 'Its entry in the password manager', { hint: 'the link, never the password', type: 'url', max: 500, placeholder: 'https://' })}
      {!v.vault_url && text('password_at', 'Where the password is until then', { hint: 'a place, never the password', max: 200 })}
      {two(person('owner', 'Whose it is'), person('backup', 'Who else gets in'))}
      {two(choice('mfa', 'Second step when signing in', MFA), v.mfa === 'on' && choice('mfa_kind', 'Which kind', MFA_KIND, 'Not known yet'))}
      {v.mfa === 'on' && two(person('mfa', 'Who has the second step'), person('recovery', 'Who has the recovery codes'))}
      {two(choice('cost_every', 'What it costs', COST_EVERY), !['free', 'unknown'].includes(v.cost_every) && text('cost', 'How much', { type: 'number' }))}
      {!['free', 'unknown'].includes(v.cost_every) && two(choice('currency', 'Currency', { USD: 'US dollars', CRC: 'Colones', EUR: 'Euros' }), text('renews_on', 'Renews on', { type: 'date' }))}
      <label className="v4-field"><span>For the next person<small>what to look after, what goes wrong, who to ask</small></span>
        <textarea className="v4-input" rows={5} maxLength={4000} value={v.note} onChange={e => set({ note: e.target.value })} /></label>
      {choice('status', 'Status', STATUS)}
      {error && <p className="v4-error-box" role="alert">{error}</p>}
      <div className="v4-modal__foot"><Button variant="quiet" onClick={onCancel}>Cancel</Button><Button type="submit" disabled={busy || !v.name.trim()}>{busy ? 'Saving…' : 'Save'}</Button></div>
    </form>
  )
}

/** Someone from the portal, or a name typed in for anyone else */
function PersonField({ label, hint, id, name, people, onChange }: { label: string; hint?: string; id: string; name: string; people: Person[]; onChange: (id: string, name: string) => void }) {
  const [other, setOther] = useState(!!name)
  return (
    <div className="v4-field acc-person">
      <span>{label}{hint && <small>{hint}</small>}</span>
      <select className="v4-input" aria-label={label} value={other ? 'other' : id} onChange={e => { const x = e.target.value; setOther(x === 'other'); onChange(x === 'other' ? '' : x, '') }}>
        <option value="">Not known yet</option>
        {people.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
        <option value="other">Someone else…</option>
      </select>
      {other && <input className="v4-input" aria-label={`${label}: name`} placeholder="Their name" maxLength={80} value={name} onChange={e => onChange('', e.target.value)} />}
    </div>
  )
}
