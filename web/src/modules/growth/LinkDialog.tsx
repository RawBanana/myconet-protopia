'use client'

import { useState } from 'react'
import type { SupabaseClient } from '@supabase/supabase-js'
import { ModalShell } from '@/core/components/ModalShell'
import { Button } from '@/core/components/v4'
import { createClient } from '@/core/lib/supabase/client'
import { GROWTH } from './config'
import { CHANNELS, originLabel, shortUrl, taggedUrl, type Link } from './lib'

const db = () => createClient() as unknown as SupabaseClient
const OTHER = 'other'
const full = (t: string) => { const u = t.trim(); return /^https?:\/\//i.test(u) ? u.replace(/^http:/i, 'https:') : `https://${u}` }
const good = (t: string) => { try { return new URL(full(t)).hostname.includes('.') } catch { return false } }

export function CopyLine({ label, text, hint }: { label: string; text: string; hint?: string }) {
  const [done, setDone] = useState<'' | 'yes' | 'no'>('')
  return (
    <div className="grw-copy">
      <label className="v4-field"><span>{label}</span><input className="v4-input" readOnly value={text} onFocus={e => e.currentTarget.select()} translate="no" /></label>
      <Button size="sm" variant="secondary" onClick={() => void navigator.clipboard.writeText(text).then(() => setDone('yes'), () => setDone('no'))}>{done === 'yes' ? 'Copied' : 'Copy'}</Button>
      {(hint || done === 'no') && <small>{done === 'no' ? 'Copying didn’t work here. Select it and copy it yourself.' : hint}</small>}
    </div>
  )
}

/** Makes a tracked link, or shows one that exists: `onClose(true)` when something changed */
export default function LinkDialog({ link, campaigns, app, onClose }: { link: Link | null; campaigns: string[]; app: string; onClose: (changed: boolean) => void }) {
  const pages = GROWTH?.pages ?? []
  const [made, setMade] = useState<Link | null>(link)
  const [v, setV] = useState({ name: link?.name ?? '', page: pages[0]?.url ?? OTHER, target: '', source: 'instagram', campaign: link?.campaign ?? '' })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const changed = !!made && made !== link
  const target = v.page === OTHER ? v.target : v.page

  async function act(run: () => PromiseLike<{ data?: unknown; error: { message: string } | null }>, then: (data: unknown) => void) {
    setBusy(true); setError('')
    const { data, error: e } = await run()
    setBusy(false)
    if (e) setError(e.message); else then(data)
  }
  const make = (e: React.FormEvent) => {
    e.preventDefault()
    if (!good(target)) { setError('That address doesn’t look right.'); return }
    void act(() => db().rpc('growth_link_add', { p: { name: v.name, target: full(target), source: v.source, medium: CHANNELS.find(c => c.source === v.source)?.medium, campaign: v.campaign } }), d => setMade(d as Link))
  }
  const change = (p: Record<string, unknown>) => void act(() => db().rpc('growth_link_change', { p_code: made!.code, p }), () => onClose(true))

  const campaign = (
    <label className="v4-field"><span>Campaign <small>optional</small></span>
      <input className="v4-input" list="grw-campaigns" maxLength={60} value={v.campaign} onChange={e => setV({ ...v, campaign: e.target.value })} placeholder="Incubator launch" />
      <datalist id="grw-campaigns">{campaigns.map(c => <option key={c} value={c} />)}</datalist></label>
  )
  if (made) {
    return (
      <ModalShell title={made.name} onClose={() => onClose(changed)} maxWidth={560}>
        <div className="v4-form v4-modal">
          <p className="grw-to">{originLabel(made.source)} <span aria-hidden="true">→</span> <a href={made.target} target="_blank" rel="noopener noreferrer" translate="no">{made.target.replace(/^https:\/\//, '')}</a></p>
          <CopyLine label="Short link, for posts, bios and posters" text={shortUrl(app, made.code)} hint="Counts every time it is opened." />
          <CopyLine label="Full link, with its UTM tags" text={taggedUrl(made)} hint="For places that don’t take short links. It counts once someone is on our website." />
          {link && <>
            <label className="v4-field"><span>Name</span><input className="v4-input" maxLength={120} value={v.name} onChange={e => setV({ ...v, name: e.target.value })} /></label>
            {campaign}
          </>}
          {error && <p className="v4-error-box" role="alert">{error}</p>}
          <div className="v4-modal__foot">
            {link && <Button variant="quiet" className="v4-modal__left" disabled={busy} onClick={() => change({ is_off: !link.is_off })}>{link.is_off ? 'Put back in the list' : 'Take off the list'}</Button>}
            {link ? <Button disabled={busy || !v.name.trim()} onClick={() => change({ name: v.name, campaign: v.campaign })}>{busy ? 'Saving…' : 'Save'}</Button> : <Button onClick={() => onClose(true)}>Done</Button>}
          </div>
          {link && <p className="grw-hint">Off the list, it still opens its page and keeps counting.</p>}
        </div>
      </ModalShell>
    )
  }
  return (
    <ModalShell title="New link" onClose={() => onClose(false)} maxWidth={560}>
      <form className="v4-form v4-modal" onSubmit={make}>
        <label className="v4-field"><span>What it’s for</span><input className="v4-input" autoFocus required maxLength={120} value={v.name} onChange={e => setV({ ...v, name: e.target.value })} placeholder="Instagram bio" /></label>
        <label className="v4-field"><span>Where it’s put</span>
          <select className="v4-input" value={v.source} onChange={e => setV({ ...v, source: e.target.value })}>{CHANNELS.map(c => <option key={c.source} value={c.source}>{c.label}</option>)}</select></label>
        <label className="v4-field"><span>Where it goes</span>
          <select className="v4-input" value={v.page} onChange={e => setV({ ...v, page: e.target.value })}>{pages.map(p => <option key={p.url} value={p.url}>{p.name}</option>)}<option value={OTHER}>Another page…</option></select></label>
        {v.page === OTHER && <label className="v4-field"><span>Its address</span><input className="v4-input" required inputMode="url" maxLength={1000} value={v.target} onChange={e => setV({ ...v, target: e.target.value })} placeholder="https://…" /></label>}
        {campaign}
        {error && <p className="v4-error-box" role="alert">{error}</p>}
        <div className="v4-modal__foot"><Button type="submit" disabled={busy || !v.name.trim()}>{busy ? 'Making it…' : 'Make the link'}</Button></div>
      </form>
    </ModalShell>
  )
}
