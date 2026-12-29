'use client'

import { WholePicture } from '@/core/components/WholePicture'
import { useEffect, useMemo, useState } from 'react'
import { createClient } from '@/core/lib/supabase/client'
import { useCircles } from '@/core/components/CirclesProvider'
import { PhotoStrip } from '@/core/components/PhotoStrip'
import { Button, Chip, EmptyState, Icon, IconTile, List, ListRow, PageHeader } from '@/core/components/v4'
import SiteMap, { type SitePin } from '@/core/components/v4/SiteMap'
import { canEditPlace, isKind, KIND_META, KINDS, near, PLACE_SELECT, slugify, type Place, type PlaceKind } from './lib/places'
import PlaceFormModal, { type PlacePayload } from './PlaceFormModal'
import FindFormModal, { type FindPayload } from './FindFormModal'
import TrailFormModal, { type Spot } from './TrailFormModal'
import WebsiteModal, { type WebsiteRow } from './WebsiteModal'
import { FIND_KINDS, FIND_META, FIND_PIN, FIND_SELECT, finderName, isFindKind, isMapTeam, keepStopsSeen, photoUrl, solves, SETUP_SELECT, stopPin, stopsSeen, TREASURE, type Find, type FindKind, type MapSetup, type Trail, type TrailStop } from './lib/finds'
import SetupModal, { type PictureKey } from './SetupModal'
import { fitMarks, inPicture, pathLength, pathUntil, readGpx, roundPath, thin, toPicture, type Mark, type Pair } from './lib/geo'
import { readHere, unsavedWalk, useHere, useRecorder, type Here } from './gps'
import { useServerState } from '@/core/lib/use-server-state'
import './finds.css'
import { SPACE_PURPOSE, SPACE_TITLE, SpaceBar, type SpaceView } from '@/modules/m15-bookings/SpaceReview'

/** A bookable thing with a pin on the Amenities map (booking_items) */
export interface MapBookable { id: string; name: string; category: 'accommodation' | 'tools' | 'spaces'; map_x: number; map_y: number }

/** Which place kind a booking category shows under in the filter */
const KIND_OF_CATEGORY: Record<MapBookable['category'], PlaceKind> = { accommodation: 'stay', spaces: 'space', tools: 'amenity' }
const CATEGORY_LABEL: Record<MapBookable['category'], string> = { accommodation: 'Accommodation', spaces: 'Space to book', tools: 'Tool to book' }
const bookHref = (id: string) => `/amenities?item=${encodeURIComponent(id)}`
const B = 'b:' // pin ids of bookable things, so they never clash with a place's id

export default function MapV4({ communityName, mapUrl: drawnUrl, initialSetup, initialPlaces, bookables, tasks, taskOptions, role, leadCircles, initialPlace, initialKind, placesReady, userId, initialFinds, initialTrails, canAddFinds, placesOnWebsite }: {
  communityName: string
  /** The drawn map (community_settings.site_map_url) */
  mapUrl: string | null
  /** The pictures from the air and how they line up with GPS; null for someone who isn't accepted */
  initialSetup: MapSetup | null
  initialPlaces: Place[]
  bookables: MapBookable[]
  tasks: { id: string; title: string }[]
  taskOptions: { id: string; title: string }[]
  role: string
  leadCircles: string[]
  initialPlace: string | null
  initialKind: PlaceKind | null
  placesReady: boolean
  userId: string
  initialFinds: Find[]
  initialTrails: Trail[]
  /** People who live here or are accepted add finds (the database says so) */
  canAddFinds: boolean
  placesOnWebsite: string[]
}) {
  const supabase = useMemo(() => createClient(), [])
  const circles = useCircles()
  const [places, setPlaces] = useState(initialPlaces)
  const [taskTitles, setTaskTitles] = useState(() => new Map(tasks.map(t => [t.id, t.title])))
  const [kind, setKind] = useState<PlaceKind | FindKind | null>(initialKind)
  // The design review's search (decision #23): narrows the pins and the list by name
  const [query, setQuery] = useState('')
  const q = query.trim().toLowerCase()
  const matches = (name: string) => !q || name.toLowerCase().includes(q)
  const [editing, setEditing] = useState(false)
  const [placingId, setPlacingId] = useState<string | null>(null)
  const [form, setForm] = useState<Place | 'new' | null>(null)
  const [toast, setToast] = useState<string | null>(null)
  useEffect(() => { if (!toast) return; const t = setTimeout(() => setToast(null), 3500); return () => clearTimeout(t) }, [toast])

  const [storedFinds, setFinds] = useServerState(initialFinds)
  const [trails, setTrails] = useServerState(initialTrails)
  const [publicPlaces, setPublicPlaces] = useServerState(placesOnWebsite)
  const [findForm, setFindForm] = useState<Find | 'new' | null>(null)
  const [placingFindId, setPlacingFindId] = useState<string | null>(null)
  const [trailForm, setTrailForm] = useState<Trail | 'new' | null>(null)
  const [websiteOpen, setWebsiteOpen] = useState(false)
  // The trail being walked, and how many of its stops show
  const [walk, setWalk] = useState<{ id: string; seen: number } | null>(null)
  const [setup, setSetup] = useServerState(initialSetup)
  const [setupOpen, setSetupOpen] = useState(false)
  const [drawnMap, setDrawnMap] = useState(false)
  const mapUrl = (!drawnMap && setup?.aerial_url) || drawnUrl || setup?.aerial_url || null
  const fit = setup?.fit ?? null
  // The picture's width over its height, for lining it up
  const [ratio, setRatio] = useState<number | null>(null)
  useEffect(() => {
    if (!setupOpen || !mapUrl) return
    const img = new Image()
    img.onload = () => setRatio(img.naturalWidth / img.naturalHeight)
    img.src = mapUrl
  }, [setupOpen, mapUrl])
  const [following, setFollowing] = useState(false)
  const lost = (text: string) => { setFollowing(false); setToast(text) }
  const followed = useHere(following, lost)
  const recorder = useRecorder(lost)
  const recording = recorder.walk
  // Standing somewhere to line the map up: reading GPS, then waiting for the tap on the picture
  const [marking, setMarking] = useState<'reading' | Here | null>(null)
  const [reading, setReading] = useState(false)
  // A path being drawn on the picture, for a trail
  const [drawing, setDrawing] = useState<Pair[] | null>(null)
  const team = isMapTeam(role)
  // A find added on the spot sits where its coordinates are, also after the picture is lined up better
  const finds = useMemo(() => storedFinds.map(f => {
    if (!fit || f.lat == null || f.lng == null) return f
    const p = toPicture(fit, f.lat, f.lng)
    return inPicture(p) ? { ...f, map_x: p.x, map_y: p.y } : f
  }), [storedFinds, fit])
  const canEditFind = (f: Find) => canAddFinds && (team || f.created_by === userId)

  const canAdd = placesReady && canEditPlace(null, role, leadCircles)
  const canEdit = (p: Place) => canEditPlace(p, role, leadCircles)

  // Bookable things whose pin sits on a place belong to that place's card; the rest get their own pin
  const pinned = places.filter(p => p.map_x != null && p.map_y != null)
  const bookablesAt = (p: Place) => p.map_x == null ? [] : bookables.filter(b => near({ x: b.map_x, y: b.map_y }, { x: p.map_x!, y: p.map_y! }))
  const looseBookables = bookables.filter(b => !pinned.some(p => near({ x: b.map_x, y: b.map_y }, { x: p.map_x!, y: p.map_y! })))

  const kindsHere = KINDS.filter(k => pinned.some(p => p.kind === k) || looseBookables.some(b => KIND_OF_CATEGORY[b.category] === k))
  const count = (k: PlaceKind) => pinned.filter(p => p.kind === k).length + looseBookables.filter(b => KIND_OF_CATEGORY[b.category] === k).length

  const findPins = finds.filter(f => f.map_x != null && f.map_y != null)
  const findKindsHere = FIND_KINDS.filter(k => findPins.some(f => f.kind === k))

  const allPins: SitePin[] = [
    ...findPins.filter(f => !kind || f.kind === kind).filter(f => matches(f.name)).map(f => ({
      id: FIND_PIN + f.id, name: f.name, x: f.map_x!, y: f.map_y!, icon: FIND_META[f.kind].icon, tone: FIND_META[f.kind].tone, emoji: f.emoji,
      sub: [FIND_META[f.kind].label, f.hidden ? 'hidden' : null].filter(Boolean).join(' · '),
    })),
    ...pinned.filter(p => !kind || p.kind === kind).filter(p => matches(p.name) || bookablesAt(p).some(b => matches(b.name))).map(p => ({
      id: p.id, name: p.name, x: p.map_x!, y: p.map_y!, icon: KIND_META[p.kind].icon, tone: KIND_META[p.kind].tone,
      sub: [KIND_META[p.kind].label, bookablesAt(p).length ? 'to book' : null].filter(Boolean).join(' · '),
    })),
    ...looseBookables.filter(b => !kind || KIND_OF_CATEGORY[b.category] === kind).filter(b => matches(b.name)).map(b => {
      const m = KIND_META[KIND_OF_CATEGORY[b.category]]
      return { id: B + b.id, name: b.name, x: b.map_x, y: b.map_y, icon: m.icon, tone: m.tone, sub: CATEGORY_LABEL[b.category] }
    }),
  ]
  // A trail's stops that can be shown to this person: still on the map, and not hidden
  const spots: Spot[] = [
    ...findPins.filter(f => !f.hidden).map(f => ({ pin: FIND_PIN + f.id, name: f.name, group: 'Finds' as const })),
    ...pinned.map(p => ({ pin: p.id, name: p.name, group: 'Places' as const })),
  ]
  const spotPins = new Set(spots.map(s => s.pin))
  const stopsOf = (t: Trail) => t.stops.filter(s => spotPins.has(stopPin(s)))
  const trail = walk ? trails.find(t => t.id === walk.id) ?? null : null
  const stops = trail ? stopsOf(trail) : []
  const seen = Math.min(walk?.seen ?? 1, stops.length)
  const spotOf = (s: TrailStop) => {
    const f = s.find_id ? finds.find(x => x.id === s.find_id) : null
    if (f) return { name: f.name, text: f.note, photo: f.photo_path ? photoUrl(f.photo_path) : null, x: f.map_x!, y: f.map_y!, emoji: f.emoji, ...FIND_META[f.kind] }
    const p = places.find(x => x.id === s.place_id)
    return p ? { name: p.name, text: p.description, photo: p.photo_url, x: p.map_x!, y: p.map_y!, emoji: null, ...KIND_META[p.kind] } : null
  }
  const pins: SitePin[] = !trail ? allPins : stops.slice(0, seen).flatMap((s, i) => {
    const at = spotOf(s)
    return at ? [{ id: stopPin(s), name: `${i + 1}. ${at.name}`, x: at.x, y: at.y, icon: at.icon, tone: at.tone, emoji: trail.treasure && i === stops.length - 1 ? TREASURE : at.emoji }] : []
  })
  const onMap = (path: Pair[]) => fit ? path.map(([lat, lng]) => toPicture(fit, lat, lng)).filter(inPicture) : []
  const trailPath = !trail ? [] : trail.drawn ? trail.drawn.map(([x, y]) => ({ x, y })) : onMap(trail.walked ?? [])
  const path = drawing ? drawing.map(([x, y]) => ({ x, y })) : recording ? onMap(recording.path)
    : trail ? pathUntil(trailPath, stops.flatMap(s => spotOf(s) ?? []), seen) : []
  const here = recorder.now ?? followed
  const meAt = here && fit ? toPicture(fit, here.lat, here.lng) : null
  const me = here && fit && meAt && inPicture(meAt) ? { ...meAt, r: here.acc * Math.hypot(fit.xe, fit.xn) } : null
  const openId = initialPlace ? places.find(p => p.slug === initialPlace || p.id === initialPlace)?.id ?? null : null

  function renderCard(id: string) {
    if (id.startsWith(FIND_PIN)) {
      const f = finds.find(x => FIND_PIN + x.id === id)
      if (!f) return null
      const by = finderName(f)
      return (
        <>
          {f.photo_path
            ? <PhotoStrip className="v4-mapcard__photo" alt="" photos={[photoUrl(f.photo_path)]} />
            : <span className={`v4-mapcard__nophoto v4-tile--${FIND_META[f.kind].tone}`}>{f.emoji ?? <Icon name={FIND_META[f.kind].icon} size={22} />}</span>}
          <b>{f.name}</b>
          <small>{[FIND_META[f.kind].label, by ? `added by ${by}` : null, f.hidden ? 'hidden' : null].filter(Boolean).join(' · ')}</small>
          {f.note && <p className="v4-mapcard__text">{f.note}</p>}
          {canEditFind(f) && <div className="v4-mapcard__actions"><Button size="sm" variant="secondary" onClick={() => setFindForm(f)}>Edit</Button></div>}
        </>
      )
    }
    if (id.startsWith(B)) {
      const b = bookables.find(x => B + x.id === id)
      if (!b) return null
      return (
        <>
          <b>{b.name}</b>
          <small>{CATEGORY_LABEL[b.category]}</small>
          <Button size="sm" href={bookHref(b.id)}>See and book</Button>
        </>
      )
    }
    const p = places.find(x => x.id === id)
    if (!p) return null
    const here = bookablesAt(p)
    const circle = p.circle ? circles.meta(p.circle) : null
    const task = p.project_id ? taskTitles.get(p.project_id) : null
    return (
      <>
        {p.photo_url
          ? <PhotoStrip className="v4-mapcard__photo" alt="" photos={[p.photo_url, ...(p.photos ?? [])]} />
          : <span className={`v4-mapcard__nophoto v4-tile--${KIND_META[p.kind].tone}`}><Icon name={KIND_META[p.kind].icon} size={22} /></span>}
        <b>{p.name}</b>
        <small>{[KIND_META[p.kind].label, circle ? `${circle.label} circle` : null].filter(Boolean).join(' · ')}</small>
        {p.description && <p className="v4-mapcard__text">{p.description}</p>}
        {here.length > 1 && (
          <div className="v4-mapcard__book">
            <small>To book here</small>
            {here.map(b => <a key={b.id} href={bookHref(b.id)} className="v4-linkbtn">{b.name}</a>)}
          </div>
        )}
        <div className="v4-mapcard__actions">
          {here.length === 1 && <Button size="sm" href={bookHref(here[0].id)}>Book {here[0].name}</Button>}
          {p.circle && circle && <Button size="sm" variant="secondary" href={`/circles?c=${encodeURIComponent(p.circle)}`}>{circle.label} circle</Button>}
          {p.project_id && task && <Button size="sm" variant="secondary" href={`/operations/${p.project_id}`}>Task: {task}</Button>}
          {canEdit(p) && <Button size="sm" variant="quiet" onClick={() => setForm(p)}>Edit</Button>}
        </div>
      </>
    )
  }

  async function save(payload: PlacePayload, existing: Place | null, photo: File | null | 'remove'): Promise<string | null> {
    let row: Place
    if (existing) {
      const { data, error } = await supabase.from('places').update(payload).eq('id', existing.id).select(PLACE_SELECT)
      if (error || !data?.length) return error?.message ?? 'That didn’t save. You may not be allowed to change this place.'
      row = data[0] as Place
    } else {
      const { data, error } = await supabase.from('places').insert({ ...payload, slug: payload.slug ?? slugify(payload.name) }).select(PLACE_SELECT)
      if (error || !data?.length) return error?.code === '23505' ? 'There is already a place with that name.' : error?.message ?? 'That didn’t save.'
      row = data[0] as Place
    }
    if (photo) {
      const err = await savePhoto(row, photo)
      if (typeof err === 'string') { setToast(err); } else row = err
    }
    setPlaces(list => existing ? list.map(p => p.id === row.id ? row : p) : [...list, row])
    if (payload.project_id && !taskTitles.has(payload.project_id)) {
      const { data } = await supabase.from('projects').select('id, title').eq('id', payload.project_id).maybeSingle()
      if (data) setTaskTitles(m => new Map(m).set(data.id, data.title))
    }
    // A new place without a pin: put it on the map next
    if (!existing && mapUrl) { setEditing(true); setPlacingId(row.id) }
    setToast(existing ? 'Saved' : `${row.name} added${mapUrl ? ': now click where it is' : ''}`)
    return null
  }

  /** The place's photo, in the public branding bucket (admins may upload there) */
  async function savePhoto(p: Place, photo: File | 'remove'): Promise<Place | string> {
    const old = p.photo_url?.split('/object/public/branding/')[1]?.split('?')[0] ?? null
    let url: string | null = null
    if (photo !== 'remove') {
      const ext = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp' }[photo.type] ?? 'jpg'
      const path = `place-${p.slug}-${Date.now()}.${ext}`
      const { error } = await supabase.storage.from('branding').upload(path, photo, { contentType: photo.type })
      if (error) return `The photo didn’t upload: ${error.message}`
      url = supabase.storage.from('branding').getPublicUrl(path).data.publicUrl
    }
    const { data, error } = await supabase.from('places').update({ photo_url: url }).eq('id', p.id).select(PLACE_SELECT)
    if (error || !data?.length) return 'The photo didn’t save.'
    if (old) await supabase.storage.from('branding').remove([old])
    return data[0] as Place
  }

  async function setPin(p: Place, x: number | null, y: number | null) {
    const { data, error } = await supabase.from('places').update({ map_x: x, map_y: y }).eq('id', p.id).select(PLACE_SELECT)
    if (error || !data?.length) { setToast('That didn’t save.'); return }
    setPlaces(list => list.map(q => q.id === p.id ? data[0] as Place : q))
    setToast(x == null ? `${p.name} is off the map` : `${p.name} is on the map`)
  }

  async function remove(p: Place) {
    if (!confirm(`Remove ${p.name} from the map? This can’t be undone.`)) return
    const { error } = await supabase.from('places').delete().eq('id', p.id)
    if (error) { setToast('That didn’t delete.'); return }
    setPlaces(list => list.filter(q => q.id !== p.id))
    setForm(null)
    setToast(`${p.name} removed`)
  }

  async function saveFind(payload: FindPayload, existing: Find | null, photo: Blob | null | 'remove'): Promise<string | null> {
    let path: string | null | undefined
    if (photo === 'remove') path = null
    else if (photo) {
      path = `${userId}/${crypto.randomUUID()}.jpg`
      const { error } = await supabase.storage.from('finds').upload(path, photo, { contentType: 'image/jpeg' })
      if (error) return `The photo didn’t upload: ${error.message}`
    }
    const row = { ...payload, ...(path !== undefined ? { photo_path: path } : {}) }
    const { data, error } = existing
      ? await supabase.from('finds').update(row).eq('id', existing.id).select(FIND_SELECT)
      : await supabase.from('finds').insert(row).select(FIND_SELECT)
    if (error || !data?.length) {
      if (path) await supabase.storage.from('finds').remove([path])
      return error?.message ?? 'That didn’t save. You may not be allowed to change this find.'
    }
    const saved = data[0] as Find
    if (path !== undefined && existing?.photo_path) await supabase.storage.from('finds').remove([existing.photo_path])
    setFinds(list => existing ? list.map(f => f.id === saved.id ? saved : f) : [...list, saved])
    if (existing) setToast('Saved')
    else startPlacing(saved.id)
    return null
  }

  function startPlacing(id: string) {
    setFindForm(null); setEditing(false); setWalk(null); setKind(null); setQuery('')
    setPlacingFindId(id)
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  async function placeFind(f: Find, x: number, y: number, at: Here | null = null) {
    const [{ data, error }] = await Promise.all([
      supabase.from('finds').update({ map_x: Math.round(x * 10) / 10, map_y: Math.round(y * 10) / 10, lat: at?.lat ?? null, lng: at?.lng ?? null }).eq('id', f.id).select(FIND_SELECT),
      // The map moves up when the bar above it goes. Sooner than this, a phone's click after the tap lands on another pin
      new Promise(done => setTimeout(done, 400)),
    ])
    setPlacingFindId(null)
    if (error || !data?.length) { setToast('That didn’t save.'); return }
    setFinds(list => list.map(q => q.id === f.id ? data[0] as Find : q))
    setToast(`${f.name} is on the map`)
  }

  /** The find is where the phone is: its coordinates are kept, and its pin follows from them */
  async function placeFindHere(f: Find) {
    if (!fit) return
    setReading(true)
    const at = await readHere()
    setReading(false)
    if (typeof at === 'string') { setToast(at); return }
    const p = toPicture(fit, at.lat, at.lng)
    if (!inPicture(p)) { setToast('You’re outside the picture. Tap the spot on the map instead.'); return }
    if (at.acc > 25) { setToast(`Your phone is only sure within ${at.acc} m. Try again with more open sky, or tap the spot.`); return }
    await placeFind(f, p.x, p.y, at)
  }

  async function saveSetup(change: Partial<MapSetup>): Promise<string | null> {
    const { data, error } = await supabase.from('map_setup').update({ ...change, updated_at: new Date().toISOString() } as never).eq('id', true).select(SETUP_SELECT)
    if (error || !data?.length) return error?.message ?? 'That didn’t save. Only admins set up the map.'
    setSetup(data[0] as unknown as MapSetup)
    return null
  }

  async function savePicture(key: PictureKey, file: File | null): Promise<string | null> {
    const old = setup?.[key]?.split('/object/public/branding/')[1] ?? null
    let url: string | null = null, added: string | null = null
    if (file) {
      const ext = { 'image/png': 'png', 'image/webp': 'webp' }[file.type] ?? 'jpg'
      const path = added = `land-${crypto.randomUUID()}.${ext}`
      const { error } = await supabase.storage.from('branding').upload(path, file, { contentType: file.type })
      if (error) return `The picture didn’t upload: ${error.message}`
      url = supabase.storage.from('branding').getPublicUrl(path).data.publicUrl
    }
    const err = await saveSetup({ [key]: url })
    // The picture it replaces, or the new one when saving failed
    const left = err ? added : old
    if (left) await supabase.storage.from('branding').remove([left])
    return err
  }

  const saveMarks = (marks: Mark[]) => saveSetup({ marks, fit: ratio ? fitMarks(marks, ratio) : null })

  async function startMark() {
    setSetupOpen(false); setEditing(false); setWalk(null); setKind(null); setQuery('')
    setMarking('reading')
    window.scrollTo({ top: 0, behavior: 'smooth' })
    const at = await readHere()
    if (typeof at === 'string' || at.acc > 20) {
      setMarking(null)
      setToast(typeof at === 'string' ? at : `Your phone is only sure within ${at.acc} m. Find more open sky and try again.`)
      return
    }
    setMarking(m => m === 'reading' ? at : m)
  }

  async function placeMark(at: Here, x: number, y: number) {
    const [err] = await Promise.all([
      saveMarks([...(setup?.marks ?? []), { ...at, x: Math.round(x * 100) / 100, y: Math.round(y * 100) / 100 }]),
      new Promise(done => setTimeout(done, 400)), // as in placeFind
    ])
    setMarking(null)
    setToast(err ?? 'Spot marked')
    setSetupOpen(true)
  }

  async function savePath(id: string, change: { walked: Pair[] | null; drawn: Pair[] | null }, said: string): Promise<boolean> {
    const { data, error } = await supabase.from('trails').update(change).eq('id', id).select('on_website')
    if (error || !data?.length) { setToast(error?.message ?? 'That didn’t save.'); return false }
    setTrails(list => list.map(t => t.id === id ? { ...t, ...change, on_website: data[0].on_website } : t))
    setToast(said)
    return true
  }
  /** Kept small, and rounded to about 10 cm */
  async function saveWalked(id: string, walked: Pair[]): Promise<boolean> {
    let small = thin(walked)
    for (let off = 4; small.length > 3000; off *= 2) small = thin(walked, off)
    return savePath(id, { walked: roundPath(small, 6), drawn: null }, fit ? 'The path is saved' : 'The path is saved. It shows once an admin lines the map up with GPS.')
  }
  async function finishWalk() {
    if (!recording) return
    if (recording.path.length < 2) { recorder.stop(); setToast('There’s no path yet: walk a little farther with the page open.'); return }
    if (await saveWalked(recording.trail, recording.path)) { recorder.stop(); recorder.forget() }
  }
  async function addGpx(t: Trail, file: File) {
    const walked = file.size < 20_000_000 ? readGpx(await file.text()) : null
    if (!walked) { setToast('There’s no path in that file. Export the walk as GPX and try again.'); return }
    if (fit && !walked.some(([lat, lng]) => inPicture(toPicture(fit, lat, lng)))) { setToast('That walk is somewhere else: none of it is on this map.'); return }
    await saveWalked(t.id, walked)
  }

  async function removeFind(f: Find) {
    if (!confirm(`Remove ${f.name}? This can’t be undone.`)) return
    const { data, error } = await supabase.from('finds').delete().eq('id', f.id).select('id')
    if (error || !data?.length) { setToast('That didn’t delete.'); return }
    if (f.photo_path) await supabase.storage.from('finds').remove([f.photo_path])
    setFinds(list => list.filter(q => q.id !== f.id))
    setTrails(list => list.map(t => ({ ...t, stops: t.stops.filter(s => s.find_id !== f.id) })))
    setFindForm(null)
    setToast(`${f.name} removed`)
  }

  async function saveTrail(t: { name: string; note: string; treasure: boolean; stops: TrailStop[] }, existing: Trail | null): Promise<string | null> {
    const { data, error } = await supabase.rpc('save_trail', { p_id: existing?.id ?? null, p_name: t.name, p_note: t.note, p_stops: t.stops.map(s => ({ ...s })), p_treasure: t.treasure })
    if (error || !data) return error?.message ?? 'That didn’t save.'
    // Someone who isn't an admin takes it off the website by changing it (the database does the same)
    const row: Trail = { id: data, name: t.name, note: t.note || null, treasure: t.treasure, stops: t.stops, walked: existing?.walked ?? null, drawn: existing?.drawn ?? null, on_website: role === 'admin' && !!existing?.on_website }
    setTrails(list => existing ? list.map(x => x.id === row.id ? row : x) : [...list, row])
    setTrailForm(null)
    setToast('Saved')
    return null
  }

  async function removeTrail(t: Trail) {
    if (!confirm(`Remove the trail ${t.name}? Its stops stay on the map. This can’t be undone.`)) return
    const { data, error } = await supabase.from('trails').delete().eq('id', t.id).select('id')
    if (error || !data?.length) { setToast('That didn’t delete.'); return }
    setTrails(list => list.filter(x => x.id !== t.id))
    setTrailForm(null); setWalk(null)
    setToast(`${t.name} removed`)
  }

  async function setOnWebsite(row: WebsiteRow, on: boolean): Promise<boolean> {
    const { data, error } = await supabase.from(row.table).update({ on_website: on }).eq('id', row.id).select('id')
    if (error || !data?.length) return false
    if (row.table === 'places') setPublicPlaces(list => on ? [...list, row.id] : list.filter(id => id !== row.id))
    else if (row.table === 'finds') setFinds(list => list.map(f => f.id === row.id ? { ...f, on_website: on } : f))
    else setTrails(list => list.map(t => t.id === row.id ? { ...t, on_website: on } : t))
    return true
  }

  // Read when a trail opens; the recorder keeps it up to date
  const unsaved = trail && team && !recording ? unsavedWalk() : null

  function show(n: number) {
    if (!walk) return
    keepStopsSeen(walk.id, n)
    setWalk({ ...walk, seen: n })
  }

  const placingFind = finds.find(f => f.id === placingFindId) ?? null
  // One thing at a time: while something is being put on the map, the rest of the page's tools are away
  const busy = !!placingFind || !!marking || !!drawing || !!recording
  const placingNow = placingFind ?? (marking && marking !== 'reading' ? { name: 'you' } : drawing ? { name: 'the path' } : null)
  function place(x: number, y: number) {
    if (placingFind) void placeFind(placingFind, x, y)
    else if (marking && marking !== 'reading') void placeMark(marking, x, y)
    else if (drawing && drawing.length < 300) setDrawing([...drawing, [Math.round(x * 10) / 10, Math.round(y * 10) / 10]])
  }
  const unplacedFinds = finds.filter(f => f.map_x == null && canEditFind(f))
  const websiteRows: WebsiteRow[] = !websiteOpen ? [] : [
    ...trails.map(t => ({ table: 'trails' as const, id: t.id, name: t.name, on: t.on_website, note: `${stopsOf(t).length} stops` })),
    ...findPins.filter(f => !f.hidden).map(f => ({ table: 'finds' as const, id: f.id, name: f.name, on: f.on_website, note: FIND_META[f.kind].label })),
    ...pinned.filter(p => p.kind !== 'stay').map(p => ({ table: 'places' as const, id: p.id, name: p.name, on: publicPlaces.includes(p.id), note: KIND_META[p.kind].label })),
  ]

  const placing = places.find(p => p.id === placingId) ?? null
  const mine = places.filter(canEdit).sort((a, b) => Number(a.map_x != null) - Number(b.map_x != null) || a.sort_order - b.sort_order || a.name.localeCompare(b.name))
  const unplaced = places.filter(p => p.map_x == null)

  const headerActions = (canAdd || canAddFinds) && !busy && (
    editing
      ? <><Button variant="secondary" onClick={() => setForm('new')} icon="plus">Add a place</Button><Button onClick={() => { setEditing(false); setPlacingId(null) }}>Done</Button></>
      : <>
          {canAdd && <Button variant="secondary" onClick={() => { setWalk(null); setEditing(true) }} icon="pencil">Edit places</Button>}
          {canAddFinds && mapUrl && <Button onClick={() => setFindForm('new')} icon="plus">Add a find</Button>}
        </>
  )
  // Requests and the inventory live in Admin › Bookings; a place's Edit button is on its photo (decision #43)
  const views: SpaceView[] = ['places', 'map', 'mine']

  return (
    <div className="v4-page v4-page--wide spr-map">
      {/* The design review (decision #23): the same heading and toolbar row as Places */}
      <>
        <div className={`spr-head${editing || (canAdd && canAddFinds) ? ' spr-head--wrap' : ''}`}>
          <PageHeader eyebrow="Community" title={SPACE_TITLE}
            subtitle={<>{SPACE_PURPOSE}{pins.length > 0 && <span className="spr-counts">{pinned.length + looseBookables.length + findPins.length} on the map of {communityName}</span>}</>}
            actions={headerActions} />
        </div>
        <SpaceBar on="map" views={views}
          search={mapUrl && !editing && !busy && !trail ? { value: query, onChange: setQuery, placeholder: 'Find a place', label: 'Find a place on the map' } : undefined}
          filter={mapUrl && !editing && !busy && !trail && kindsHere.length + findKindsHere.length > 1 ? {
            label: 'Filter the map',
            groups: [{
              legend: 'Kind',
              options: [{ value: null, label: 'All', count: pinned.length + looseBookables.length + findPins.length },
                ...findKindsHere.map(k => ({ value: k, label: FIND_META[k].plural, count: findPins.filter(f => f.kind === k).length })),
                ...kindsHere.map(k => ({ value: k, label: KIND_META[k].label, count: count(k) }))],
              value: kind,
              onPick: v => setKind(isFindKind(v) || isKind(v) ? v : null),
            }],
            onClear: () => setKind(null),
          } : undefined} />
      </>

      {!mapUrl ? (
        <EmptyState icon="map" title="No map yet"
          text={role === 'admin' ? 'Upload an aerial photo or a drawn plan of the land in Admin › Bookings › Map. Then the places go on it here.' : 'An admin adds a picture of the land; then every place shows here.'}
          action={role === 'admin' ? { href: '/admin/bookings', label: 'Open Bookings' } : undefined} />
      ) : (
        <>
          {placingFind && (
            <div className="fnd-bar" role="status">
              <span><b>Tap where {placingFind.name} is</b>Zoom in and drag the map to get close.</span>
              {fit && <Button onClick={() => void placeFindHere(placingFind)} disabled={reading}>{reading ? 'Finding you…' : 'I’m standing there'}</Button>}
              <Button variant="secondary" onClick={() => setPlacingFindId(null)}>Later</Button>
            </div>
          )}
          {marking && (
            <div className="fnd-bar" role="status">
              <span>{marking === 'reading' ? <><b>Finding where you are…</b>Stand still for a few seconds.</> : <><b>Tap where you’re standing</b>Your phone is sure within {marking.acc} m. Zoom in to get it right.</>}</span>
              <Button variant="secondary" onClick={() => setMarking(null)}>Cancel</Button>
            </div>
          )}
          {drawing && trail && (
            <div className="fnd-bar" role="status">
              <span><b>Tap along the path</b>{drawing.length === 0 ? 'Start at the first stop.' : `${drawing.length} points`}</span>
              <Button variant="secondary" onClick={() => setDrawing(drawing.slice(0, -1))} disabled={drawing.length === 0}>Undo</Button>
              <Button variant="secondary" onClick={() => setDrawing(null)}>Cancel</Button>
              <Button disabled={drawing.length < 2} onClick={async () => { if (await savePath(trail.id, { drawn: drawing, walked: null }, 'The path is saved')) setDrawing(null) }}>Save</Button>
            </div>
          )}
          {recording && (
            <div className="fnd-bar" role="status">
              <span><b>Recording: {Math.round(pathLength(recording.path))} m</b>Keep this page open and the screen on until you’re done.{here ? ` Your phone is sure within ${here.acc} m.` : ' Waiting for GPS…'}</span>
              <Button variant="secondary" onClick={() => { if (recording.path.length < 2 || confirm('Throw this walk away?')) { recorder.stop(); recorder.forget() } }}>Cancel</Button>
              <Button onClick={() => void finishWalk()}>Done</Button>
            </div>
          )}
          {trail && !drawing && !recording && (
            <div className="fnd-bar">
              <span><b>{trail.name}</b>{trail.note}</span>
              <Button variant="secondary" onClick={() => setWalk(null)}>Close</Button>
            </div>
          )}
          {!editing && !busy && !trail && (trails.length > 0 || (team && spots.length > 1)) && (
            <div className="fnd-trails">
              <b>Trails</b>
              {trails.filter(t => stopsOf(t).length > 0).map(t => <Chip key={t.id} count={stopsOf(t).length} onClick={() => setWalk({ id: t.id, seen: stopsSeen(t.id) })}>{t.name}</Chip>)}
              {team && <Button size="sm" variant="quiet" onClick={() => setTrailForm('new')}>Make a trail</Button>}
            </div>
          )}

          {!editing && !busy && ((fit && canAddFinds) || (setup?.aerial_url && drawnUrl)) && (
            <div className="fnd-trails">
              {fit && canAddFinds && <Button variant="secondary" icon="pin" aria-pressed={following} onClick={() => setFollowing(!following)}>{following ? (here && !me ? 'You’re outside the picture' : here ? 'Stop following me' : 'Finding you…') : 'Where am I?'}</Button>}
              {setup?.aerial_url && drawnUrl && <Button variant="secondary" icon="map" onClick={() => setDrawnMap(!drawnMap)}>{drawnMap ? 'See it from the air' : 'See the drawn map'}</Button>}
            </div>
          )}

          {editing ? (
            <>
              <div className="v4-sec">
                <h2>{placing ? <>Click where <em>{placing.name}</em> is</> : `${mine.filter(p => p.map_x != null).length} of ${mine.length} on the map`}</h2>
                {placing && <span className="v4-ph__actions"><Button size="sm" variant="secondary" onClick={() => setPlacingId(null)}>Cancel</Button></span>}
              </div>
              <div className="v4-mapedit">
                <SiteMap url={mapUrl} alt={`Map of ${communityName}`} pins={pins} selectedId={placingId} wideCard renderCard={renderCard}
                  placing={placing} onPlace={(x, y) => { if (placing) { void setPin(placing, Math.round(x * 10) / 10, Math.round(y * 10) / 10); setPlacingId(null) } }} />
                <List>
                  {mine.length === 0 && <ListRow title="Nothing you can change yet" meta="Add the first place with “Add a place”." />}
                  {mine.map(p => {
                    const on = p.map_x != null
                    return (
                      <ListRow key={p.id}
                        lead={<IconTile name={KIND_META[p.kind].icon} tone={on ? KIND_META[p.kind].tone : 'grey'} off={!on} />}
                        title={p.name}
                        meta={[KIND_META[p.kind].label, on ? null : 'not on the map', p.photo_url ? null : 'no photo'].filter(Boolean).join(' · ')}
                        trail={<>
                          <Button size="sm" variant={placingId === p.id ? 'primary' : 'secondary'} onClick={() => setPlacingId(placingId === p.id ? null : p.id)}>{on ? 'Move' : 'Place'}</Button>
                          <Button size="sm" variant="quiet" onClick={() => setForm(p)}>Edit</Button>
                        </>}
                      />
                    )
                  })}
                </List>
              </div>
            </>
          ) : pins.length === 0 && q && !busy ? (
            <EmptyState icon="search" title="No place by that name" text="Try another word, or clear the search." />
          ) : pins.length === 0 && !busy ? (
            <EmptyState icon="map" title="Nothing on the map yet"
              text={canAdd ? 'Add the houses, gardens, spaces and meeting spots with “Edit places”.' : 'Admins and circle leads put the places on the map.'} />
          ) : (
            <SiteMap url={mapUrl} alt={`Map of ${communityName}`} pins={drawing ? [] : pins} renderCard={renderCard} showList={!trail && !busy} wideCard
              placing={placingNow} onPlace={place} path={path} me={me} treasure={!!trail?.treasure && !busy}
              listLabel="Places on the map" initialOpen={openId} key={trail?.id ?? kind ?? 'all'} />
          )}

          {trail && !drawing && !recording && (
            <>
              <ol className="fnd-walk">
                {stops.map((s, i) => {
                  const at = spotOf(s)
                  if (!at) return null
                  if (i > seen) return <li key={stopPin(s)} className="fnd-walk--later"><span>{i + 1}</span><div>Still a mystery</div></li>
                  if (i === seen) return (
                    <li key={stopPin(s)}><span>{i + 1}</span><div><b className="fnd-clue">{s.clue ?? 'No clue for this one. Keep your eyes open.'}</b>
                      {s.answer ? <Riddle answer={s.answer} onSolved={() => show(i + 1)} /> : <><br /><Button size="sm" onClick={() => show(i + 1)}>Show me where it is</Button></>}</div></li>
                  )
                  return (
                    <li key={stopPin(s)}><span>{i + 1}</span><div><b>{at.name}</b>{at.text && <p>{at.text}</p>}{at.photo && <WholePicture src={at.photo} sizes="360px" loading="lazy" />}</div></li>
                  )
                })}
              </ol>
              {trail.treasure && stops.length > 1 && seen === stops.length && <p className="fnd-found" role="status">X marks the spot. You made it to the end!</p>}
              <div className="fnd-foot">
                {seen > 1 && <Button variant="secondary" onClick={() => show(1)}>Start again</Button>}
                {team && <Button variant="secondary" onClick={() => setTrailForm(trail)}>Edit this trail</Button>}
              </div>
              {team && (
                <div className="fnd-foot">
                  <span className="v4-hint">{trail.walked ? `Path: ${Math.round(pathLength(trail.walked))} m, walked${fit ? '' : '. It shows once the map is lined up with GPS'}` : trail.drawn ? 'Path: drawn on the map' : 'No path yet:'}</span>
                  {unsaved?.trail === trail.id && <Button onClick={() => recorder.start(trail.id, unsaved.path)}>Go on with the last walk</Button>}
                  <Button variant="secondary" icon="pin" onClick={() => { setFollowing(false); recorder.start(trail.id) }}>Walk it and record</Button>
                  <Button variant="secondary" icon="pencil" onClick={() => { setDrawing([]); window.scrollTo({ top: 0, behavior: 'smooth' }) }}>Draw it</Button>
                  <label className="v4-btn v4-btn--secondary fnd-filebtn">Add a GPX file<input type="file" accept=".gpx,application/gpx+xml,text/xml" className="fnd-file" onChange={e => {
                    const f = e.target.files?.[0]
                    if (f) void addGpx(trail, f)
                    e.target.value = ''
                  }} /></label>
                  {(trail.walked || trail.drawn) && <Button variant="quiet" onClick={() => { if (confirm('Remove the path? The stops stay.')) void savePath(trail.id, { walked: null, drawn: null }, 'The path is removed') }}>Remove the path</Button>}
                </div>
              )}
            </>
          )}
          {!editing && !busy && !trail && unplacedFinds.length > 0 && (
            <div className="fnd-foot">
              <span className="v4-hint">Finds without a spot:</span>
              {unplacedFinds.map(f => <Button key={f.id} variant="secondary" icon="pin" onClick={() => startPlacing(f.id)}>{f.name}</Button>)}
            </div>
          )}
          {role === 'admin' && canAddFinds && !editing && !busy && !trail && (
            <div className="fnd-foot"><Button variant="secondary" icon="globe" onClick={() => setWebsiteOpen(true)}>What the website shows</Button>
              {setup && <Button variant="secondary" icon="map" onClick={() => setSetupOpen(true)}>Set up the map</Button>}</div>
          )}

          {!editing && !busy && !trail && unplaced.length > 0 && canAdd && (
            <p className="v4-hint v4-map__rest">Not on the map yet: {unplaced.map(p => p.name).join(', ')}. Put them on with “Edit places”.</p>
          )}
          {!placesReady && role === 'admin' && (
            <p className="v4-hint v4-map__rest">Only bookable things show: this community’s database doesn’t have places yet (migration 20261211000000_places).</p>
          )}
        </>
      )}

      {form && (
        <PlaceFormModal
          existing={form === 'new' ? null : form}
          role={role}
          leadCircles={leadCircles}
          taken={places.map(p => p.slug)}
          taskOptions={taskOptions}
          onClose={() => setForm(null)}
          onSave={async (payload, photo) => { const err = await save(payload, form === 'new' ? null : form, photo); if (!err) setForm(null); return err }}
          onRemove={form !== 'new' ? () => void remove(form) : undefined}
          onPlace={form !== 'new' && mapUrl ? () => { setEditing(true); setPlacingId(form.id); setForm(null) } : undefined}
        />
      )}
      {findForm && (
        <FindFormModal
          existing={findForm === 'new' ? null : findForm}
          team={team}
          canRemove={findForm !== 'new' && (role === 'admin' || findForm.created_by === userId)}
          onClose={() => setFindForm(null)}
          onSave={async (payload, photo) => { const err = await saveFind(payload, findForm === 'new' ? null : findForm, photo); if (!err) setFindForm(null); return err }}
          onRemove={() => { if (findForm !== 'new') void removeFind(findForm) }}
          onPlace={() => { if (findForm !== 'new') startPlacing(findForm.id) }}
        />
      )}
      {trailForm && (
        <TrailFormModal
          existing={trailForm === 'new' ? null : trailForm}
          spots={spots}
          onClose={() => setTrailForm(null)}
          onSave={t => saveTrail(t, trailForm === 'new' ? null : trailForm)}
          onRemove={() => { if (trailForm !== 'new') void removeTrail(trailForm) }}
        />
      )}
      {setupOpen && setup && (
        <SetupModal setup={setup} ratio={ratio} onPicture={savePicture} onMark={() => void startMark()} onClose={() => setSetupOpen(false)}
          onRemoveMark={at => saveMarks(setup.marks.filter((_, i) => i !== at))} />
      )}
      {websiteOpen && <WebsiteModal hasPicture={!!setup?.website_url} rows={websiteRows} onSet={setOnWebsite} onClose={() => setWebsiteOpen(false)} />}
      {toast && <div role="status" className="v4-toast">{toast}</div>}
    </div>
  )
}

/** A stop that opens with an answer. After a wrong one people can still move on, so nobody gets stuck out there */
function Riddle({ answer, onSolved }: { answer: string; onSolved: () => void }) {
  const [given, setGiven] = useState('')
  const [wrong, setWrong] = useState(false)
  return (
    <form className="fnd-riddle" onSubmit={e => { e.preventDefault(); if (solves(given, answer)) onSolved(); else if (given.trim()) setWrong(true) }}>
      <input className="v4-input" value={given} onChange={e => { setGiven(e.target.value); setWrong(false) }} placeholder="Your answer" aria-label="Your answer" autoComplete="off" enterKeyHint="go" />
      <Button type="submit">Try it</Button>
      <p role="status">{wrong && <>Not quite. Try again, or <button type="button" className="v4-linkbtn" onClick={onSolved}>show me where it is</button>.</>}</p>
    </form>
  )
}
