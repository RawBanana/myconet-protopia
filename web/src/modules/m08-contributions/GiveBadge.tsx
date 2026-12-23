'use client'
import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { ModalShell } from '@/core/components/ModalShell'
import { Button } from '@/core/components/v4'
import { ComboBox } from '@/core/components/v4/ComboBox'
import { LAND_LABEL } from '@/core/components/v4/circle-land'
import { createClient } from '@/core/lib/supabase/client'
import { BadgeArt } from './BadgeArt'
import { BADGE_COLORS, BADGE_GLYPHS } from './badge-art'
import { badgesDb, type Badge, type GivenAward } from './badges'
import type { Person } from './AchievementsClient'

/** Saves, closes when it worked and says why when it didn't */
function useSave(onClose: () => void) {
  const router = useRouter()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  async function save(what: () => PromiseLike<{ error: { message: string; code?: string } | null }>, taken?: string) {
    setBusy(true); setError('')
    const { error: e } = await what()
    setBusy(false)
    if (e) { setError(e.code === '23505' && taken ? taken : e.message); return }
    router.refresh(); onClose()
  }
  return { busy, error, save }
}
const db = () => badgesDb(createClient())

/** Admins give a badge; the person sees it in their bell and decides whether to share it */
export function GiveBadge({ badges, people, onClose }: { badges: Badge[]; people: Person[]; onClose: () => void }) {
  const { busy, error, save } = useSave(onClose)
  const [who, setWho] = useState('')
  const [key, setKey] = useState(badges[0]?.key ?? '')
  const yearly = (k: string) => k.endsWith('_of_the_year')
  const [edition, setEdition] = useState(yearly(badges[0]?.key ?? '') ? String(new Date().getFullYear()) : '')
  const [reason, setReason] = useState('')

  function pick(k: string) {
    setKey(k)
    setEdition(yearly(k) ? String(new Date().getFullYear()) : '')
  }
  return (
    <ModalShell title="Give a badge" onClose={onClose}>
      <div className="bdg-form">
        <div className="v4-field"><span>Who gets it</span>
          <ComboBox label="Who gets it" searchLabel="Search people" value={who} onChange={setWho}
            options={people.map(p => ({ value: p.id, label: p.name, hint: `@${p.username}` }))}
            renderValue={o => o?.label ?? 'Pick a person'} />
        </div>
        <div className="v4-field"><span>Which badge</span>
          <div className="bdg-pick" role="radiogroup" aria-label="Which badge">
            {badges.map(b => (
              <button key={b.key} type="button" role="radio" aria-checked={key === b.key} className={key === b.key ? 'on' : ''} onClick={() => pick(b.key)}>
                <BadgeArt glyph={b.glyph} color={b.color} size={56} />{b.title}
              </button>
            ))}
          </div>
        </div>
        <label className="v4-field"><span>Year or season<small>Optional</small></span>
          <input className="v4-input" value={edition} maxLength={20} onChange={e => setEdition(e.target.value)} placeholder="2026" /></label>
        <label className="v4-field"><span>What it’s for<small>Optional</small></span>
          <textarea className="v4-input" rows={2} value={reason} maxLength={200} onChange={e => setReason(e.target.value)} placeholder="The mud walls of the new hut" />
          <small className="v4-hint">They read this, and choose whether their public page shows it.</small></label>
        {error && <p className="bdg-error" role="alert">{error}</p>}
        <Button disabled={busy || !who || !key} onClick={() => save(() => db().rpc('give_badge', { p_user: who, p_badge: key, p_edition: edition, p_reason: reason }), 'They already have this badge.')}>
          {busy ? 'One moment…' : 'Give badge'}
        </Button>
      </div>
    </ModalShell>
  )
}

export function TakeBack({ award, name, onClose }: { award: GivenAward; name: string; onClose: () => void }) {
  const { busy, error, save } = useSave(onClose)
  return (
    <ModalShell title={`Take back ${name}?`} onClose={onClose} maxWidth={420}>
      <div className="bdg-form">
        <p>{award.who} won’t have this badge any more{award.shared_at ? ', and the page they shared closes' : ''}.</p>
        {error && <p className="bdg-error" role="alert">{error}</p>}
        <div className="bdg-acts">
          <Button variant="danger" disabled={busy} onClick={() => save(() => db().rpc('take_back_badge', { p_id: award.id }))}>Take back</Button>
          <Button variant="secondary" onClick={onClose}>Cancel</Button>
        </div>
      </div>
    </ModalShell>
  )
}

const keyFrom = (title: string) => title.toLowerCase().normalize('NFD').replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 60)

/** Admins add a badge or change one. People who have it see the change too */
export function EditBadge({ badge, onClose }: { badge: Badge | null; onClose: () => void }) {
  const { busy, error, save } = useSave(onClose)
  const [title, setTitle] = useState(badge?.title ?? '')
  const [description, setDescription] = useState(badge?.description ?? '')
  const [hint, setHint] = useState(badge?.hint ?? '')
  const [glyph, setGlyph] = useState(badge?.glyph ?? 'ring')
  const [color, setColor] = useState(badge?.color ?? BADGE_COLORS[3].value)
  const [active, setActive] = useState(badge?.active ?? true)
  const row = { title: title.trim(), description: description.trim(), hint: hint.trim(), glyph, color, active }
  const ready = keyFrom(title).length >= 2 && row.description.length >= 2

  return (
    <ModalShell title={badge ? 'Edit badge' : 'Add badge'} onClose={onClose}>
      <div className="bdg-form">
        <div className="bdg-preview"><BadgeArt glyph={glyph} color={color} size={112} /></div>
        <label className="v4-field"><span>Name</span><input className="v4-input" value={title} maxLength={40} onChange={e => setTitle(e.target.value)} placeholder="Kitchen hero" /></label>
        <label className="v4-field"><span>What it says about them</span>
          <textarea className="v4-input" rows={2} value={description} maxLength={200} onChange={e => setDescription(e.target.value)} placeholder="Cooked for the whole house, again and again." />
          <small className="v4-hint">Shown on their public page if they share it.</small></label>
        <label className="v4-field"><span>How to get it</span><input className="v4-input" value={hint} maxLength={200} onChange={e => setHint(e.target.value)} placeholder="The kitchen team gives it." /></label>
        <div className="v4-field"><span>Drawing</span>
          <div className="bdg-glyphs" role="radiogroup" aria-label="Drawing">
            {BADGE_GLYPHS.map(g => (
              <button key={g} type="button" role="radio" aria-checked={glyph === g} aria-label={LAND_LABEL[g]} title={LAND_LABEL[g]} className={glyph === g ? 'on' : ''} onClick={() => setGlyph(g)}>
                <BadgeArt glyph={g} color={color} size={44} />
              </button>
            ))}
          </div>
        </div>
        <div className="v4-field"><span>Colour</span>
          <div className="bdg-colors" role="radiogroup" aria-label="Colour">
            {BADGE_COLORS.map(c => <button key={c.value} type="button" role="radio" aria-checked={color === c.value} aria-label={c.name} title={c.name} className={color === c.value ? 'on' : ''} style={{ background: c.value }} onClick={() => setColor(c.value)} />)}
          </div>
        </div>
        {badge && <label className="bdg-check"><input type="checkbox" checked={active} onChange={e => setActive(e.target.checked)} /><span>The team still gives this badge</span></label>}
        {error && <p className="bdg-error" role="alert">{error}</p>}
        <Button disabled={busy || !ready} onClick={() => save(() => badge
          ? db().from('badges').update(row).eq('key', badge.key)
          : db().from('badges').insert({ ...row, key: keyFrom(title) }), 'There’s already a badge with this name.')}>{busy ? 'One moment…' : 'Save'}</Button>
      </div>
    </ModalShell>
  )
}
