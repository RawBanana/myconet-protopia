'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import type { SupabaseClient } from '@supabase/supabase-js'
import { ModalShell } from '@/core/components/ModalShell'
import { Button, EmptyState, PageHeader, Result, Tag } from '@/core/components/v4'
import { createClient } from '@/core/lib/supabase/client'
import { fmtDate } from '@/core/lib/format'
import { PART_LABEL, PLACE_LABEL, warnings, type CoreRole, type Gap, type Part, type RolePerson, type RolePlace } from './lib'
import '../year/year.css'
import './core-team.css'

export default function CoreTeam({ roles, gaps, coverOk, lastDay, people, admin }: {
  roles: CoreRole[]; gaps: Gap[]; coverOk: boolean; lastDay: string; people: { id: string; name: string }[]; admin: boolean
}) {
  const [open, setOpen] = useState<CoreRole | 'new' | null>(null)
  return (
    <div className="v4-page">
      <PageHeader
        back={{ href: '/circles', label: 'Circles' }} title="Core team"
        subtitle="Who holds each role, who can stand in, and when nobody here would cover it. Only the team sees this page."
        actions={admin ? <Button icon="plus" onClick={() => setOpen('new')}>Add a role</Button> : undefined}
      />
      {!roles.length && <EmptyState icon="users" title="No roles yet" text={admin ? 'Add the first role, with its lead and a backup.' : 'An admin adds the roles.'} />}
      <div className="crt-cards">
        {roles.map(r => {
          const warn = warnings(r, gaps, lastDay)
          return (
            <section className="v4-card crt-card" key={r.id}>
              <div className="crt-head">
                <h2>{r.name}</h2>
                {admin && <Button variant="quiet" size="sm" aria-label={`Edit ${r.name}`} onClick={() => setOpen(r)}>Edit</Button>}
              </div>
              <div className="yr-tags crt-tags"><Tag icon="pin">{PLACE_LABEL[r.place]}</Tag>{!r.agreed && <Tag>To agree</Tag>}</div>
              {r.what && <p className="crt-what">{r.what}</p>}
              {r.people.length > 0 && (
                <dl className="crt-people">
                  {(['lead', 'backup', 'helps'] as Part[]).filter(part => r.people.some(p => p.part === part)).map(part => (
                    <div key={part}><dt>{PART_LABEL[part]}</dt><dd>{r.people.filter(p => p.part === part).map(p => p.name).join(', ')}</dd></div>
                  ))}
                </dl>
              )}
              {warn.length > 0 && <div className="yr-tags">{warn.map(w => <Result key={w.text} tone={w.tone}>{w.text}</Result>)}</div>}
            </section>
          )
        })}
      </div>
      {roles.length > 0 && <p className="v4-hint crt-foot">{coverOk
        ? <>Cover is checked until {fmtDate(lastDay, 'year')}, from stay dates and time away. If a date is wrong, correct the person’s stay.</>
        : 'Cover couldn’t be checked just now. Reload to try again.'}</p>}
      {open && <RoleModal role={open === 'new' ? null : open} people={people} onClose={() => setOpen(null)} />}
    </div>
  )
}

function RoleModal({ role, people, onClose }: { role: CoreRole | null; people: { id: string; name: string }[]; onClose: () => void }) {
  const router = useRouter()
  const [name, setName] = useState(role?.name ?? '')
  const [what, setWhat] = useState(role?.what ?? '')
  const [place, setPlace] = useState<RolePlace>(role?.place ?? 'either')
  const [wanted, setWanted] = useState(role?.backups_wanted ?? 1)
  const [agreed, setAgreed] = useState(role?.agreed ?? false)
  const [on, setOn] = useState<RolePerson[]>(role?.people ?? [])
  const [busy, setBusy] = useState(false)
  const [sure, setSure] = useState(false)
  const [error, setError] = useState('')
  const change = (n: number, p: Partial<RolePerson>) => setOn(list => list.map((x, i) => (i === n ? { ...x, ...p } : x)))

  async function run(fn: string, args: object) {
    setBusy(true); setError('')
    const { error: e } = await (createClient() as unknown as SupabaseClient).rpc(fn, args)
    if (e) { setError(e.message); setBusy(false); return }
    router.refresh(); onClose()
  }
  function save() {
    const kept = on.filter(p => p.profile_id || p.name.trim())
    if (!name.trim()) return setError('Give the role a name.')
    if (kept.filter(p => p.part === 'lead').length > 1) return setError('A role has one lead. Make the others backups.')
    const ids = kept.map(p => p.profile_id).filter(Boolean)
    if (new Set(ids).size !== ids.length) return setError('Someone is on this role twice.')
    void run('core_role_save', {
      p_id: role?.id ?? null, p_name: name, p_what: what, p_place: place, p_backups_wanted: wanted, p_agreed: agreed,
      p_people: kept.map(p => ({ profile_id: p.profile_id, name: p.profile_id ? null : p.name.trim(), part: p.part })),
    })
  }

  return (
    <ModalShell title={role ? role.name : 'Add a role'} onClose={onClose} maxWidth={560}>
      <div className="yr-form">
        <label className="yr-wide">Role<input className="v4-input" maxLength={80} value={name} autoFocus={!role} onChange={e => setName(e.target.value)} /></label>
        <label className="yr-wide">What it looks after<textarea className="v4-input" rows={2} maxLength={600} value={what} onChange={e => setWhat(e.target.value)} /></label>
        <label>Where
          <select className="v4-input" value={place} onChange={e => setPlace(e.target.value as RolePlace)}>
            {(Object.keys(PLACE_LABEL) as RolePlace[]).map(p => <option key={p} value={p}>{PLACE_LABEL[p]}</option>)}
          </select>
        </label>
        <label>Backups wanted
          <select className="v4-input" value={wanted} onChange={e => setWanted(Number(e.target.value))}>{[0, 1, 2, 3, 4, 5].map(n => <option key={n}>{n}</option>)}</select>
        </label>
        <div className="yr-wide crt-edit">
          <b>People</b>
          {on.map((p, n) => (
            <div className="crt-line" key={n}>
              <select className="v4-input" aria-label="Part" value={p.part} onChange={e => change(n, { part: e.target.value as Part })}>
                {(Object.keys(PART_LABEL) as Part[]).map(x => <option key={x} value={x}>{PART_LABEL[x]}</option>)}
              </select>
              <select className="v4-input" aria-label="Person" value={p.profile_id ?? ''} onChange={e => change(n, { profile_id: e.target.value || null, name: '' })}>
                <option value="">No account (type a name)</option>
                {people.map(x => <option key={x.id} value={x.id}>{x.name}</option>)}
              </select>
              {!p.profile_id && <input className="v4-input" aria-label="Name" placeholder="Name" maxLength={80} value={p.name} onChange={e => change(n, { name: e.target.value })} />}
              <button type="button" className="yr-link" onClick={() => setOn(list => list.filter((_, i) => i !== n))}>Remove</button>
            </div>
          ))}
          <Button variant="secondary" size="sm" icon="plus" onClick={() => setOn(list => [...list, { profile_id: null, name: '', part: list.some(p => p.part === 'lead') ? 'backup' : 'lead' }])}>Add a person</Button>
        </div>
        <label className="yr-check yr-wide"><input type="checkbox" checked={agreed} onChange={e => setAgreed(e.target.checked)} /> The core team agreed on this</label>
        {error && <p className="yr-error yr-wide" role="alert">{error}</p>}
        <div className="yr-wide yr-actions">
          <Button disabled={busy} onClick={save}>{busy ? 'Saving…' : 'Save'}</Button>
          {role && (sure
            ? <Button variant="danger" disabled={busy} onClick={() => void run('core_role_delete', { p_id: role.id })}>Delete for good</Button>
            : <Button variant="quiet" disabled={busy} onClick={() => setSure(true)}>Delete</Button>)}
        </div>
      </div>
    </ModalShell>
  )
}
