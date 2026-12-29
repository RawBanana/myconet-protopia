'use client'

import { useRef, useState } from 'react'
import type { SupabaseClient } from '@supabase/supabase-js'
import { Button, Icon, PageHeader } from '@/core/components/v4'
import { useEach } from '@/core/lib/use-each'
import { createClient } from '@/core/lib/supabase/client'
import { PeopleTabs } from '@/modules/people/PeopleTabs'
import { PHASES, phaseOf, TYPE_LABEL, typesWords, whenWords, whoWords, type Anchor, type Step } from './lib'
import './guest-steps.css'

const db = () => createClient() as unknown as SupabaseClient
/** Where the portal's own messages and emails are set */
const SET_AT: Record<string, { href: string; label: string }> = {
  community_invite: { href: '/admin/whatsapp', label: 'Its text and switch are in WhatsApp settings' },
  bed_message: { href: '/admin/whatsapp', label: 'Its text and switch are in WhatsApp settings' },
}
const BLANK: Step = { id: '', key: null, title: '', note: null, how: 'person', anchor: 'arrival', days: 1, types: [], owner: null, owner_name: null, message: null, template: null, active: true }

/** The standard checklist: what happens for every guest, when, and who sees to it. Each guest gets their own from it */
export default function StepsPage({ initial, people, admin }: { initial: Step[]; people: { id: string; name: string }[]; admin: boolean }) {
  const [steps, setSteps] = useState(initial)
  const [open, setOpen] = useState('')
  const { run, busy, error } = useEach({ refresh: false })
  const reads = useRef(0)
  const [gone, setGone] = useState<Step | null>(null)

  const call = (key: string, fn: string, args: object) => run(key, async () => {
    const { error: e } = await db().rpc(fn, args)
    if (e) return { error: e }
    // With two saved at once, the reading that started last knows both
    const n = ++reads.current, { data } = await db().rpc('guest_steps_list')
    if (n === reads.current && Array.isArray(data)) setSteps(data as Step[])
    return { error: null }
  })
  const keyOf = (s: Step) => s.id || 'new'
  // Only its own form: another may have been opened while this one saved
  const shut = (key: string) => setOpen(o => (o === key ? '' : o))
  const form = (s: Step) => <StepForm key={s.id} s={s} people={people} admin={admin} busy={busy(keyOf(s))} onSave={async p => { if (await call(keyOf(s), 'guest_step_save', { p })) shut(keyOf(s)) }} onClose={() => setOpen('')}
    onRemove={s.id && s.how !== 'portal' ? async () => { if (await call(s.id, 'guest_step_remove', { p_id: s.id })) { shut(s.id); setGone(s) } } : undefined} />

  return (
    <div className="v4-page gst-page">
      <PageHeader title="Guest checklist" subtitle="What happens for everyone who stays. The portal does the automatic steps. The rest show on someone’s Today when it’s time." actions={<Button icon="plus" size="sm" onClick={() => setOpen('new')}>Add a step</Button>} />
      <PeopleTabs on="checklist" />
      {gone && <p className="gst-undo" role="status">Removed “{gone.title}”. <button type="button" onClick={async () => { if (await call(gone.id, 'guest_step_remove', { p_id: gone.id, p_back: true })) setGone(null) }}>Undo</button>{error(gone.id) && ` ${error(gone.id)}`}</p>}
      {error('new') && <p className="gst-error" role="alert">{error('new')}</p>}
      {open === 'new' && <div className="v4-card gst-new">{form(BLANK)}</div>}
      {PHASES.map(ph => {
        const list = steps.filter(s => phaseOf(s) === ph.key)
        return list.length > 0 && (
          <section key={ph.key} aria-label={ph.label}>
            <h2>{ph.label}</h2>
            <ul className="gst-steps">
              {list.map(s => (
                <li key={s.id} className={s.active ? undefined : 'gst-off'}>
                  <div className="gst-step">
                    <span className="gst-ico"><Icon name={s.how === 'person' ? 'hand' : s.how === 'message' ? 'chat' : 'check'} size={20} /></span>
                    <button type="button" className="gst-main" aria-expanded={open === s.id} onClick={() => setOpen(open === s.id ? '' : s.id)}>
                      <b>{s.title}</b>
                      <small>{[whenWords(s.anchor, s.days), whoWords(s), s.types.length ? typesWords(s.types) : null].filter(Boolean).join(' · ')}</small>
                    </button>
                    <button type="button" role="switch" aria-checked={s.active} aria-label={s.title} className="gst-switch" disabled={busy(s.id) || (s.how === 'message' && !admin)}
                      onClick={() => {
                        const starts = s.how === 'message' && !s.active
                        if (starts && !s.message) { setOpen(s.id); return }
                        if (starts && !window.confirm(`Send this to guests from today? ${whenWords(s.anchor, s.days)}, each gets:\n\n${s.message}`)) return
                        void call(s.id, 'guest_step_save', { p: { id: s.id, active: !s.active } })
                      }}><i /></button>
                  </div>
                  {error(s.id) && <p className="gst-error" role="alert">{error(s.id)}</p>}
                  {open === s.id && (s.how === 'portal' ? <PortalNote s={s} /> : form(s))}
                </li>
              ))}
            </ul>
          </section>
        )
      })}
    </div>
  )
}

function PortalNote({ s }: { s: Step }) {
  const at = s.key ? SET_AT[s.key] : undefined
  return <div className="gst-more"><p>{s.note ? `${s.note} ` : ''}The portal notices when this has happened and ticks it. The switch only hides it from the checklist.</p>{at && <p><a href={at.href}>{at.label}</a></p>}</div>
}

/** One step: what, when, who, for whom, and the text when it's a message */
function StepForm({ s, people, admin, busy, onSave, onClose, onRemove }: { s: Step; people: { id: string; name: string }[]; admin: boolean; busy: boolean; onSave: (p: object) => void; onClose: () => void; onRemove?: () => void }) {
  const [f, setF] = useState({ ...s, note: s.note ?? '', message: s.message ?? '', template: s.template ?? '', n: String(Math.abs(s.days)), way: `${s.days < 0 ? 'before' : 'after'}-${s.anchor}` })
  const set = (x: Partial<typeof f>) => setF(v => ({ ...v, ...x }))
  const locked = f.how === 'message' && !admin
  const submit = (e: React.FormEvent) => {
    e.preventDefault()
    const [way, anchor] = f.way.split('-') as ['before' | 'after', Anchor]
    const base = { title: f.title, note: f.note, anchor, days: (way === 'before' ? -1 : 1) * Number(f.n), types: f.types }
    onSave({ ...(s.id ? { id: s.id } : { how: f.how }), ...base, ...(f.how === 'person' ? { owner: f.owner } : { message: f.message, template: f.template }) })
  }
  return (
    <form className="gst-form" onSubmit={submit}>
      {!s.id && admin && (
        <div className="gst-chips" role="group" aria-label="How it happens">
          <button type="button" aria-pressed={f.how === 'person'} onClick={() => set({ how: 'person' })}>Someone does it</button>
          <button type="button" aria-pressed={f.how === 'message'} onClick={() => set({ how: 'message' })}>Send a WhatsApp message</button>
        </div>
      )}
      <label>What happens<input className="v4-input" required minLength={2} maxLength={120} value={f.title} disabled={locked} onChange={e => set({ title: e.target.value })} /></label>
      <fieldset disabled={locked}>
        <legend>When</legend>
        <input className="v4-input gst-n" type="number" inputMode="numeric" min={0} max={90} required aria-label="Days" value={f.n} onChange={e => set({ n: e.target.value })} />
        <select className="v4-select" aria-label="Before or after" value={f.way} onChange={e => set({ way: e.target.value })}>
          <option value="before-arrival">days before they arrive</option>
          <option value="after-arrival">days after they arrive</option>
          <option value="before-departure">days before they leave</option>
          <option value="after-departure">days after they leave</option>
        </select>
        <small>0 is the day itself.</small>
      </fieldset>
      {f.how === 'person' && (
        <label>Who does it
          <select className="v4-select" value={f.owner ?? ''} onChange={e => set({ owner: e.target.value || null })}>
            <option value="">Whoever welcomes them</option>
            {s.owner && !people.some(p => p.id === s.owner) && <option value={s.owner}>{s.owner_name}</option>}
            {people.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
        </label>
      )}
      <fieldset disabled={locked}>
        <legend>For</legend>
        <div className="gst-chips">
          <button type="button" aria-pressed={f.types.length === 0} onClick={() => set({ types: [] })}>Everyone</button>
          {Object.entries(TYPE_LABEL).map(([k, label]) => <button key={k} type="button" aria-pressed={f.types.includes(k)} onClick={() => set({ types: f.types.includes(k) ? f.types.filter(t => t !== k) : [...f.types, k] })}>{label}</button>)}
        </div>
      </fieldset>
      {f.how === 'message' ? (
        <>
          <label>The message<textarea className="v4-input" rows={8} maxLength={1024} value={f.message} disabled={locked} onChange={e => set({ message: e.target.value })} /><small>{'{name}'} becomes their first name. It goes out at 10:00 on the day.</small></label>
          <label>Approved WhatsApp template<input className="v4-input" pattern="[a-z0-9_]+" value={f.template} disabled={locked} onChange={e => set({ template: e.target.value })} /><small>WhatsApp only lets us write first with a template it approved, with this same text. Without one, only guests who wrote to us that day get it.</small></label>
        </>
      ) : <label>What to remember (optional)<textarea className="v4-input" rows={2} maxLength={600} value={f.note} onChange={e => set({ note: e.target.value })} /></label>}
      <div className="gst-acts">
        <Button size="sm" type="submit" disabled={busy || locked}>{s.id ? 'Save' : f.how === 'message' ? 'Save, switched off' : 'Add'}</Button>
        <Button size="sm" variant="quiet" type="button" onClick={onClose}>Cancel</Button>
        {onRemove && !locked && <Button size="sm" variant="quiet" type="button" icon="trash" disabled={busy} onClick={onRemove}>Remove</Button>}
      </div>
    </form>
  )
}
