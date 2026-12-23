'use client'

import { useEffect, useState } from 'react'
import { createClient } from '@/core/lib/supabase/client'
import { ModalShell } from '@/core/components/ModalShell'
import { useCircles } from '@/core/components/CirclesProvider'
import type { CircleSlug } from '@/core/lib/circles'
import type { BookingCategory, BookingItem } from './types'
import { CATEGORY_META } from './lib/inventory'
import { isAdmin } from '@/core/lib/roles'
import { STAY_RULES, toStayPrices, type StayPrices } from './lib/pricing'
import { Button, Chip, ChipRow } from '@/core/components/v4'

export interface ItemPayload {
  name: string
  description: string | null
  category: BookingCategory
  tags: string[]
  circle: CircleSlug | null
  location: string | null
  capacity: number | null
  requires_approval: boolean
  /** What a stay costs (accommodation); null clears it */
  stay_prices: StayPrices | null
  /** Only sent by an admin: the database refuses it from anyone else */
  admins_approve?: boolean
}

const normalizeTag = (t: string) => t.trim().toLowerCase().replace(/^#/, '').replace(/\s+/g, ' ').slice(0, 30)

export function ItemFormModal({
  existing, defaultCategory, categories, role, leadCircles, knownTags, onClose, onSave,
}: {
  existing: BookingItem | null
  defaultCategory: BookingCategory
  /** Categories this page offers (accommodation, or tools + spaces). */
  categories: BookingCategory[]
  role: string
  leadCircles: string[]
  /** Tags already used in the inventory, offered as suggestions. */
  knownTags: string[]
  onClose: () => void
  /** The photo: a new file, 'remove', or null to keep it as it is (v4.76.0) */
  onSave: (payload: ItemPayload, photo?: File | 'remove' | null) => Promise<string | null>
}) {
  const circles = useCircles()
  const [name, setName] = useState(existing?.name ?? '')
  const [category, setCategory] = useState<BookingCategory>(existing?.category ?? defaultCategory)
  const [tags, setTags] = useState<string[]>(existing?.tags ?? [])
  const [tagInput, setTagInput] = useState('')
  const [description, setDescription] = useState(existing?.description ?? '')
  const [location, setLocation] = useState(existing?.location ?? '')
  // Prices as typed: one person, then two sharing (accommodation only)
  const p0 = existing?.stay_prices
  const priceText = (n: number | undefined) => (n === undefined ? '' : String(n))
  const [price, setPrice] = useState({
    night: priceText(p0?.night), week: priceText(p0?.week), month: priceText(p0?.month),
    night2: priceText(p0?.two?.night), week2: priceText(p0?.two?.week), month2: priceText(p0?.two?.month),
  })
  const [capacity, setCapacity] = useState(existing?.capacity ? String(existing.capacity) : '')
  const [circle, setCircle] = useState<CircleSlug | ''>((existing?.circle as CircleSlug) ?? '')
  const [requiresApproval, setRequiresApproval] = useState(existing?.requires_approval ?? category === 'accommodation')
  const [adminsApprove, setAdminsApprove] = useState(existing?.admins_approve ?? false)
  const admin = isAdmin(role)
  // A lead can't change "needs approval" on an item only admins approve
  const approvalLocked = !admin && !!existing?.admins_approve
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [photo, setPhoto] = useState<File | 'remove' | null>(null)
  const [preview, setPreview] = useState<string | null>(existing?.photo_url ?? null)
  // The bed's code said to guests (D1-1 = Dorm 1, bed 1; Roux, 21 Dec 2026). Read and saved on its own, so this form keeps
  // working where 20270210900000_protopia_beds.sql isn't applied (the column is missing: no field)
  const [code, setCode] = useState<string | null>(null)
  const [codeWas, setCodeWas] = useState('')
  useEffect(() => {
    if (!existing || existing.category !== 'accommodation') return
    void createClient().from('booking_items').select('code').eq('id', existing.id).maybeSingle()
      .then(({ data, error }) => { if (!error) { const c = (data as { code?: string | null } | null)?.code ?? ''; setCode(c); setCodeWas(c) } })
  }, [existing])

  // Circle leads can only place items in circles they lead (or no circle)
  const circleAllowed = (c: CircleSlug) => role === 'admin' || leadCircles.includes(c) || existing?.circle === c
  const suggestions = [...new Set([...CATEGORY_META[category].suggestedTags, ...knownTags])].filter(t => !tags.includes(t)).slice(0, 10)

  function addTag(raw: string) {
    const parts = raw.split(',').map(normalizeTag).filter(Boolean)
    if (parts.length) setTags(list => [...new Set([...list, ...parts])].slice(0, 12))
    setTagInput('')
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setError(null)
    if (!name.trim()) return setError('Give the item a name.')
    const cap = capacity.trim() ? Number(capacity) : null
    if (cap !== null && (!Number.isInteger(cap) || cap < 1)) return setError('Capacity should be a whole number of people.')
    let stayPrices: StayPrices | null = null
    if (category === 'accommodation') {
      const bad = Object.values(price).some(v => v.trim() && !(Number(v) >= 0))
      if (bad) return setError('Prices should be numbers, like 70 or 1700.')
      const n = (v: string) => (v.trim() ? Number(v) : undefined)
      stayPrices = toStayPrices({ night: n(price.night), week: n(price.week), month: n(price.month), two: { night: n(price.night2), week: n(price.week2), month: n(price.month2) }, each: p0?.each })
    }
    const newCode = (code ?? '').trim().toUpperCase()
    if (code !== null && newCode && !/^[A-Z][A-Z0-9]{0,5}(-[0-9]{1,3})?$/.test(newCode)) return setError('A code is a few capital letters or digits, then a dash and the bed number: D1-3, R4, GH1.')
    const allTags = tagInput.trim() ? [...new Set([...tags, ...tagInput.split(',').map(normalizeTag).filter(Boolean)])] : tags
    setSaving(true)
    // The code first: saving the rest closes the form
    if (existing && code !== null && newCode !== codeWas) {
      const { error: codeErr } = await createClient().from('booking_items').update({ code: newCode || null }).eq('id', existing.id)
      if (codeErr) { setSaving(false); return setError(codeErr.code === '23505' ? `Another place already has the code ${newCode}.` : `The code didn’t save: ${codeErr.message}`) }
      setCodeWas(newCode)
    }
    const err = await onSave({
      name: name.trim(),
      description: description.trim() || null,
      category,
      tags: allTags,
      circle: circle || null,
      location: location.trim() || null,
      capacity: cap,
      requires_approval: requiresApproval,
      stay_prices: stayPrices,
      ...(admin ? { admins_approve: requiresApproval && adminsApprove } : {}),
    }, photo)
    setSaving(false)
    if (err) setError(err)
  }

  // The v4 look: same fields, rules and saves, the shared building blocks
  return (
    <ModalShell title={existing ? 'Edit item' : 'Add to the inventory'} onClose={onClose} maxWidth={560}>
      <form onSubmit={submit} className="v4-form v4-modal">
        <label className="v4-field">
          <span>Name</span>
          <input className="v4-input" value={name} onChange={e => setName(e.target.value)} placeholder="Guest cabin, chainsaw, common kitchen…" autoFocus />
        </label>

        <div className="v4-field">
          <span>Category</span>
          <ChipRow>{categories.map(c => <Chip key={c} on={category === c} onClick={() => setCategory(c)}>{CATEGORY_META[c].label}</Chip>)}</ChipRow>
          <small className="v4-hint">{CATEGORY_META[category].unit === 'night' ? 'Booked by the night (check-in and check-out dates).' : 'Booked by the hour (start and end time).'}</small>
        </div>

        <div className="v4-field">
          <label htmlFor="it-tags">Tags</label>
          {tags.length > 0 && (
            <div className="v4-tags">
              {tags.map(t => (
                <button key={t} type="button" className="v4-tag v4-tag--on" onClick={() => setTags(list => list.filter(x => x !== t))} title="Remove tag">{t} ×</button>
              ))}
            </div>
          )}
          <input
            id="it-tags" className="v4-input" value={tagInput} onChange={e => setTagInput(e.target.value)}
            onKeyDown={e => { if (e.key === 'Enter' || e.key === ',') { e.preventDefault(); addTag(tagInput) } }}
            onBlur={() => tagInput.trim() && addTag(tagInput)}
            placeholder="Type a tag and press Enter"
          />
          {suggestions.length > 0 && (
            <div className="v4-tags">
              {suggestions.map(t => <button key={t} type="button" className="v4-tag v4-tag--out" onClick={() => addTag(t)}>+ {t}</button>)}
            </div>
          )}
        </div>

        {/* Photos go in the branding bucket, which admins upload to */}
        {role === 'admin' && (
          <div className="v4-field">
            <span>Photo <small>without one, it shows the photo of the place it’s in</small></span>
            <div className="v4-placephoto">
              {preview ? <img src={preview} alt="" /> : <span className="v4-placephoto__none">No photo yet</span>}
              <span className="v4-placephoto__btns">
                <label className="v4-btn v4-btn--secondary v4-btn--sm">
                  <span>{preview ? 'Replace photo' : 'Add a photo'}</span>
                  <input type="file" accept="image/png,image/jpeg,image/webp" hidden onChange={e => {
                    const f = e.target.files?.[0]
                    if (f) { setPhoto(f); setPreview(URL.createObjectURL(f)) }
                    e.target.value = ''
                  }} />
                </label>
                {preview && <Button size="sm" variant="quiet" onClick={() => { setPhoto(existing?.photo_url ? 'remove' : null); setPreview(null) }}>Remove</Button>}
              </span>
            </div>
          </div>
        )}

        <label className="v4-field">
          <span>Description</span>
          <textarea className="v4-input" value={description} onChange={e => setDescription(e.target.value)} rows={3} placeholder="What it is, how to use it, where the key is…" />
        </label>

        <div className="v4-form__row">
          <label className="v4-field">
            <span>Location</span>
            <input className="v4-input" value={location} onChange={e => setLocation(e.target.value)} placeholder="Tool shed, north field…" />
          </label>
          {code !== null && (
            <label className="v4-field">
              <span>Code <small>what guests are told: D1-1 is Dorm 1, bed 1</small></span>
              <input className="v4-input" value={code} onChange={e => setCode(e.target.value.toUpperCase())} placeholder="D1-1" maxLength={10} />
            </label>
          )}
          <label className="v4-field">
            <span>Capacity <small>people, optional</small></span>
            <input className="v4-input" value={capacity} onChange={e => setCapacity(e.target.value)} inputMode="numeric" placeholder="4" />
          </label>
        </div>

        <div className="v4-field">
          <span>Circle <small>who looks after it</small></span>
          <div className="v4-chiprow">
            <button type="button" className={`v4-chip${circle === '' ? ' v4-chip--on' : ''}`} aria-pressed={circle === ''} onClick={() => setCircle('')}>None</button>
            {circles.slugs.map(p => {
              const ok = circleAllowed(p)
              return (
                <button key={p} type="button" disabled={!ok} aria-pressed={circle === p} onClick={() => setCircle(p)}
                  title={ok ? undefined : 'You can only add items to circles you lead.'}
                  className={`v4-chip${circle === p ? ' v4-chip--on' : ''}`}>
                  <span className="v4-dot" style={{ background: circles.meta(p).color, width: 8, height: 8 }} />{circles.meta(p).label}
                </button>
              )
            })}
          </div>
          {role === 'circle_lead' && <small className="v4-hint">You can add items to circles you lead. Items with no circle can be managed by any circle lead.</small>}
        </div>

        {category === 'accommodation' && (
          <div className="v4-field">
            <span>Prices <small>in {STAY_RULES.currency}{STAY_RULES.vatPercent ? `, before ${STAY_RULES.vatPercent}% tax` : ''}; leave empty what you don’t offer</small></span>
            {([['One person', ''], ['Two people sharing', '2']] as const).map(([who, k]) => (
              <div key={who} className="v4-form__row" style={{ gridTemplateColumns: 'repeat(3, minmax(0, 1fr))' }}>
                {(['night', 'week', 'month'] as const).map(unit => {
                  const key = `${unit}${k}` as keyof typeof price
                  return (
                    <label key={key} className="v4-field">
                      <small className="v4-hint">{who}, a {unit}</small>
                      <input className="v4-input" inputMode="decimal" value={price[key]} onChange={e => setPrice(p => ({ ...p, [key]: e.target.value }))} />
                    </label>
                  )
                })}
              </div>
            ))}
          </div>
        )}

        <label className="v4-check">
          <input type="checkbox" checked={requiresApproval} disabled={approvalLocked} onChange={e => setRequiresApproval(e.target.checked)} />
          <span><b>Bookings need approval.</b> {approvalLocked ? 'Requests wait for an admin. Only an admin can change this.' : 'Requests wait for an admin or circle lead. Otherwise bookings confirm instantly.'}</span>
        </label>
        {admin && requiresApproval && (
          <label className="v4-check">
            <input type="checkbox" checked={adminsApprove} onChange={e => setAdminsApprove(e.target.checked)} />
            <span><b>Only admins approve.</b> Circle leads can still edit the item, but not approve or decline its requests.</span>
          </label>
        )}

        {error && <p className="v4-error-box">{error}</p>}

        <div className="v4-modal__foot">
          <Button variant="secondary" onClick={onClose}>Cancel</Button>
          <Button type="submit" disabled={saving}>{saving ? 'Saving…' : existing ? 'Save' : 'Add item'}</Button>
        </div>
      </form>
    </ModalShell>
  )
}
