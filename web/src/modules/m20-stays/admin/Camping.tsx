'use client'

/**
 * Admin › Bookings › Manage places › Camping (Roux, 22 Dec 2026). The campsites are ordinary places to stay (Rooms lists
 * them too); here they are run as one campground: how many spots of each size, how many people at most, the notice, one
 * price a person, the words guests read, what to look at before the first camper, and the switch that shows camping in
 * the booking form. The database holds the rules (camping_save, camping_open, camping_limit): no opening without a price.
 */
import { useRouter } from 'next/navigation'
import { useState } from 'react'
import { Button, StatusPill } from '@/core/components/v4'
import { createClient } from '@/core/lib/supabase/client'
import { STAY_RULES, type StayPrices } from '@/modules/m15-bookings/lib/pricing'
import { plural } from '@/core/lib/format'
import '../camping.css'

export interface CampingState {
  is_open: boolean; small: number; medium: number; large: number; max_people: number; notice_days: number
  rain_ok: boolean; rain_note: string | null
  path_ok: boolean; path_note: string | null
  words: Record<Size, string>
  prices: StayPrices | null
  /** Spots with a stay from today on */
  booked: number
}

const SIZES = [['small', 'Small', 2], ['medium', 'Medium', 4], ['large', 'Large', 10]] as const
export type Size = typeof SIZES[number][0]
const UNITS = ['night', 'week', 'month'] as const
type Unit = typeof UNITS[number]
const text = (n: number | undefined) => (n === undefined ? '' : String(n))

export function Camping({ state, admin }: { state: CampingState; admin: boolean }) {
  const router = useRouter()
  const numbers = { small: String(state.small), medium: String(state.medium), large: String(state.large), max_people: String(state.max_people), notice_days: String(state.notice_days) }
  const [n, setN] = useState(numbers)
  const [one, setOne] = useState<Record<Unit, string>>({ night: text(state.prices?.night), week: text(state.prices?.week), month: text(state.prices?.month) })
  const [words, setWords] = useState(state.words)
  const [checks, setChecks] = useState({ rain_ok: state.rain_ok, rain_note: state.rain_note ?? '', path_ok: state.path_ok, path_note: state.path_note ?? '' })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [saved, setSaved] = useState(false)

  const dirty = (Object.keys(numbers) as (keyof typeof numbers)[]).some(k => n[k] !== numbers[k]) || SIZES.some(([k]) => words[k] !== state.words[k])
    || UNITS.some(u => one[u] !== text(state.prices?.[u]))
    || checks.rain_ok !== state.rain_ok || checks.path_ok !== state.path_ok
    || checks.rain_note !== (state.rain_note ?? '') || checks.path_note !== (state.path_note ?? '')
  // What the database will ask for, said before someone taps Open
  const missing = !state.prices?.night
  const toCheck = [!state.rain_ok && 'the ground in heavy rain', !state.path_ok && 'the path'].filter(Boolean) as string[]

  async function save() {
    if (Object.values(n).some(v => !/^\d{1,3}$/.test(v.trim()))) return setError('Spots, people and days should be whole numbers.')
    if (UNITS.some(u => one[u].trim() && !(Number(one[u]) >= 0))) return setError('Prices should be numbers, like 30 or 720.')
    const priced = UNITS.filter(u => one[u].trim())
    const prices = priced.length ? Object.fromEntries(priced.map(u => [u, Number(one[u])])) : null
    setBusy(true); setError(''); setSaved(false)
    const { error: e } = await createClient().rpc('camping_save', {
      p: { ...Object.fromEntries(Object.entries(n).map(([k, v]) => [k, Number(v)])), prices, words, ...checks },
    })
    setBusy(false)
    if (e) return setError(e.message)
    setSaved(true); router.refresh()
  }

  async function open(on: boolean) {
    setBusy(true); setError('')
    const { error: e } = await createClient().rpc('camping_open', { p_open: on })
    setBusy(false)
    if (e) return setError(e.message)
    router.refresh()
  }

  const check = (k: 'rain' | 'path', title: string, hint: string) => (
    <div className="cmp-check">
      <label className="v4-check">
        <input type="checkbox" checked={checks[`${k}_ok`]} disabled={!admin} onChange={e => setChecks(c => ({ ...c, [`${k}_ok`]: e.target.checked }))} />
        <span><b>{title}</b> {hint}</span>
      </label>
      <input className="v4-input" value={checks[`${k}_note`]} disabled={!admin} maxLength={500} aria-label={`${title} What you found`}
        placeholder="What you found (optional)" onChange={e => setChecks(c => ({ ...c, [`${k}_note`]: e.target.value }))} />
    </div>
  )

  const number = (k: keyof typeof numbers, label: string) => (
    <label key={k} className="v4-field">
      <small className="v4-hint">{label}</small>
      <input className="v4-input" inputMode="numeric" value={n[k]} disabled={!admin} onChange={e => setN(x => ({ ...x, [k]: e.target.value }))} />
    </label>
  )

  return (
    <>
      <section className="v4-card cmp-status">
        <div className="cmp-status__txt">
          <span><StatusPill status={state.is_open ? 'done' : 'paused'} label={state.is_open ? 'Open to guests' : 'Closed to guests'} /></span>
          <p>{state.is_open
            ? `Guests can choose a campsite in the booking form. ${plural(state.booked, 'spot')} of ${state.small + state.medium + state.large} booked from today on.${toCheck.length ? ` Before the first camper arrives, check ${toCheck.join(' and ')}.` : ''}`
            : `Nobody sees camping in the booking form.${state.booked ? ` ${plural(state.booked, 'stay')} already booked ${state.booked === 1 ? 'stays' : 'stay'} as ${state.booked === 1 ? 'it is' : 'they are'}.` : ''}${missing ? ' It needs a price a night before it can open.' : ' Everything is ready to open.'}`}</p>
        </div>
        {admin && (state.is_open
          ? <Button variant="secondary" disabled={busy} onClick={() => void open(false)}>Close camping</Button>
          : <Button disabled={busy || dirty || missing} onClick={() => void open(true)}>Open to guests</Button>)}
      </section>

      <section className="v4-card cmp-form v4-form">
        <div className="v4-field">
          <span>Before the first camper arrives</span>
          {check('rain', 'The ground stays usable after heavy rain.', 'Water drains where the tents go, or they have a roof or platforms.')}
          {check('path', 'The path to the camping ground is safe.', 'People can walk it with bags, in the dark and in the wet.')}
        </div>
        <div className="v4-field">
          <span>Spots guests can book <small>guests choose where on the land; this is how many groups fit at once</small></span>
          <div className="v4-form__row cmp-prices">{SIZES.map(([k, label, people]) => number(k, `${label}, up to ${people} people`))}</div>
        </div>
        <div className="v4-field">
          <span>Limits</span>
          <div className="v4-form__row cmp-prices">
            {number('max_people', 'Campers a night, at most')}
            {number('notice_days', 'Days of notice')}
          </div>
        </div>
        <div className="v4-field">
          <span>Price a person <small>in {STAY_RULES.currency}{STAY_RULES.vatPercent ? `, before ${STAY_RULES.vatPercent}% tax` : ''}; everyone in a group pays it</small></span>
          <div className="v4-form__row cmp-prices">
            {UNITS.map(u => (
              <label key={u} className="v4-field">
                <small className="v4-hint">A {u}</small>
                <input className="v4-input" inputMode="decimal" value={one[u]} disabled={!admin} onChange={e => setOne(p => ({ ...p, [u]: e.target.value }))} />
              </label>
            ))}
          </div>
        </div>
        {SIZES.map(([k, label]) => (
          <label key={k} className="v4-field">
            <span>What guests read <small>{label.toLowerCase()} spots</small></span>
            <textarea className="v4-input" rows={3} value={words[k]} disabled={!admin} onChange={e => setWords(w => ({ ...w, [k]: e.target.value }))} />
          </label>
        ))}
        {error && <p className="v4-error-box" role="alert">{error}</p>}
        {admin ? (
          <div className="cmp-foot">
            <Button disabled={busy || !dirty} onClick={() => void save()}>{busy ? 'Saving…' : 'Save'}</Button>
            {saved && !dirty && <small className="v4-hint" role="status">Saved</small>}
          </div>
        ) : <p className="v4-hint">Only an admin can change camping.</p>}
      </section>
    </>
  )
}
