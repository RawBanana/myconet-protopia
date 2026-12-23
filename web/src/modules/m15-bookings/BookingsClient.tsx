'use client'

import { useServerState } from '@/core/lib/use-server-state'
import { useEffect, useMemo, useState } from 'react'
import { createClient } from '@/core/lib/supabase/client'
import type { Booking, BookingCategory, BookingItem, BookingsTab, PersonLite, AroundPlace } from './types'
import { scopeForCategory, type BookingScope } from './lib/inventory'
import {
  SCOPE_META, bookingErrorMessage, canAddItems, canBook, canDecideItem, canManageItem, isHolding,
} from './lib/inventory'
import { BOOKING_SELECT, ITEM_SELECT, toBooking, toItem } from './lib/queries'
import { ItemModal } from './ItemModal'
import { ItemFormModal, type ItemPayload } from './ItemFormModal'
import { tagLabel } from './lib/tag-labels'
import BookingsV4 from './BookingsV4'
import { fmtDate } from '@/core/lib/format'

export default function BookingsClient({
  scope, initialItems, initialBookings, userId, me, role, leadCircles, initialTab, initialCategory, initialItemId, admin = false, embedded = false, siteMapUrl = null, around = [],
}: {
  scope: BookingScope
  initialItems: BookingItem[]
  initialBookings: Booking[]
  userId: string | null
  me: PersonLite | null
  role: string
  leadCircles: string[]
  initialTab: BookingsTab
  initialCategory: BookingCategory | null
  initialItemId: string | null
  /** Admin › Bookings (v4): only the requests and the inventory, at /admin/bookings */
  admin?: boolean
  /** Inside another admin page (Stays › Rooms): no page header of its own */
  embedded?: boolean
  /** The picture of the land for the Amenities map (v4.43.0) */
  siteMapUrl?: string | null
  /** Map places with nothing to book, listed under Spaces */
  around?: AroundPlace[]
}) {
  const supabase = createClient()
  const [items, setItems] = useServerState(initialItems)
  const scopeMeta = SCOPE_META[scope]
  const CATEGORIES = scopeMeta.categories
  const [bookings, setBookings] = useServerState(initialBookings)
  const isManager = canAddItems(role)
  const [tab, setTab] = useState<BookingsTab>(admin ? 'manage' : initialTab === 'manage' && !isManager ? 'browse' : initialTab)
  const path = admin ? (scope === 'stays' ? '/admin/bookings/rooms' : scope === 'resources' ? '/admin/bookings/tools' : '/admin/bookings') : scopeMeta.path
  const [category, setCategory] = useState<BookingCategory | null>(initialCategory)
  const [tag, setTag] = useState<string | null>(null)
  const [query, setQuery] = useState('')
  const [openId, setOpenId] = useState<string | null>(initialItemId)
  const [form, setForm] = useState<{ existing: BookingItem | null } | null>(null)
  const [toast, setToast] = useState<string | null>(null)
  const [mapUrl, setMapUrl] = useState<string | null>(siteMapUrl)

  // Times render in the viewer's zone, so wait for mount
  const [now, setNow] = useState<Date | null>(null)
  useEffect(() => setNow(new Date()), [])

  useEffect(() => {
    const params = new URLSearchParams()
    if (tab !== 'browse' && !admin) params.set('tab', tab)
    if (category) params.set('category', category)
    if (openId) params.set('item', openId)
    const qs = params.toString()
    window.history.replaceState(null, '', `${path}${qs ? `?${qs}` : ''}`)
  }, [tab, category, openId, path, admin])

  useEffect(() => {
    if (!toast) return
    const t = setTimeout(() => setToast(null), 3500)
    return () => clearTimeout(t)
  }, [toast])

  // This page only shows its own categories (accommodation vs tools + spaces)
  const scopeItems = items.filter(i => CATEGORIES.includes(i.category))
  const activeItems = scopeItems.filter(i => i.is_active)
  const itemById = useMemo(() => new Map(items.map(i => [i.id, i])), [items])
  const knownTags = [...new Set(scopeItems.flatMap(i => i.tags))].sort()
  const inScope = (b: Booking) => { const it = itemById.get(b.item_id); return !!it && CATEGORIES.includes(it.category) }

  const inCategory = activeItems.filter(i => !category || i.category === category)
  const tagsHere = [...new Set(inCategory.flatMap(i => i.tags))].sort()
  const q = query.trim().toLowerCase()
  const shown = inCategory
    .filter(i => !tag || i.tags.includes(tag))
    // Under the design review the tags' plain words match too ("women" finds `female`)
    .filter(i => !q || [i.name, i.description ?? '', i.location ?? '', ...i.tags, ...i.tags.map(tagLabel)].some(s => s.toLowerCase().includes(q)))
    .sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }))

  const myBookings = userId ? bookings.filter(b => b.user_id === userId && inScope(b)) : []
  const myUpcoming = now ? myBookings.filter(b => isHolding(b) && new Date(b.ends_at) > now).sort((a, b) => a.starts_at.localeCompare(b.starts_at)) : []
  const myPast = now ? myBookings.filter(b => !myUpcoming.includes(b)).sort((a, b) => b.starts_at.localeCompare(a.starts_at)).slice(0, 20) : []
  const pending = bookings
    .filter(b => b.status === 'pending' && inScope(b) && (() => { const it = itemById.get(b.item_id); return it && canDecideItem(it, userId, role, leadCircles) })())
    .sort((a, b) => a.starts_at.localeCompare(b.starts_at))

  const openItem = openId ? itemById.get(openId) ?? null : null

  /** What's happening with an item right now — for the card footer. */
  function availability(item: BookingItem): { text: string; color: string } | null {
    if (!now || !userId || !canBook(role)) return null
    const holding = bookings.filter(b => b.item_id === item.id && isHolding(b) && new Date(b.ends_at) > now)
      .sort((a, b) => a.starts_at.localeCompare(b.starts_at))
    const current = holding.find(b => new Date(b.starts_at) <= now)
    if (current) {
      return { text: `In use until ${fmtDate(current.ends_at, 'dayTime')}`, color: '#b45309' }
    }
    if (holding.length) return { text: `Free now · next booking ${fmtDate(holding[0].starts_at, 'day')}`, color: '#16a34a' }
    return { text: 'Available now', color: '#16a34a' }
  }

  async function book(item: BookingItem, startsAt: Date, endsAt: Date, note: string, guests = 1): Promise<string | null> {
    if (!userId) return 'Sign in to book.'
    const { data, error } = await supabase.from('bookings')
      .insert({ item_id: item.id, user_id: userId, starts_at: startsAt.toISOString(), ends_at: endsAt.toISOString(), note: note || null, ...(guests > 1 ? { guests } : {}) })
      .select(BOOKING_SELECT).single()
    if (error) return bookingErrorMessage(error)
    setBookings(list => [...list, { ...toBooking(data), person: me, guests }])
    return null
  }

  async function setStatus(b: Booking, status: Booking['status'], okMsg: string) {
    const { data, error } = await supabase.from('bookings').update({ status }).eq('id', b.id).select(BOOKING_SELECT)
    if (error || !data?.length) {
      setToast(error ? bookingErrorMessage(error) : 'That change didn’t save.')
      return
    }
    const saved: Booking = { ...toBooking(data[0]), guests: b.guests }
    setBookings(list => list.map(x => (x.id === saved.id ? saved : x)))
    setToast(okMsg)
  }

  /** The item's own photo (v4.76.0): uploaded to the public branding bucket, its URL kept on the item */
  async function saveItemPhoto(item: BookingItem, photo: File | 'remove'): Promise<string | null | Error> {
    const old = item.photo_url?.split('/object/public/branding/')[1]?.split('?')[0] ?? null
    let url: string | null = null
    if (photo !== 'remove') {
      const ext = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp' }[photo.type] ?? 'jpg'
      const path = `item-${item.id}-${Date.now()}.${ext}`
      const { error } = await supabase.storage.from('branding').upload(path, photo, { contentType: photo.type })
      if (error) return new Error(`The photo didn’t upload: ${error.message}`)
      url = supabase.storage.from('branding').getPublicUrl(path).data.publicUrl
    }
    const { data, error } = await supabase.from('booking_items').update({ photo_url: url }).eq('id', item.id).select('id')
    if (error || !data?.length) return new Error('The photo didn’t save.')
    // An uploaded photo is no longer a stand-in drawing (v4.116.0); older databases have no such column, so no error check
    await supabase.from('booking_items').update({ photo_drawn: false }).eq('id', item.id)
    if (old) await supabase.storage.from('branding').remove([old])
    return url
  }

  async function saveItem(payload: ItemPayload, photo?: File | 'remove' | null): Promise<string | null> {
    const existing = form?.existing
    if (existing) {
      const { data, error } = await supabase.from('booking_items').update(payload).eq('id', existing.id).select(ITEM_SELECT)
      if (error) return bookingErrorMessage(error)
      if (!data?.length) return 'You can’t edit this item. Admins, and circle leads of its circle, can.'
      let saved: BookingItem = { ...existing, ...toItem(data[0]), stay_prices: payload.stay_prices, admins_approve: payload.admins_approve ?? existing.admins_approve }
      if (photo) {
        const res = await saveItemPhoto(saved, photo)
        if (res instanceof Error) return res.message
        saved = { ...saved, photo_url: res, photo_drawn: false }
      }
      setItems(list => list.map(i => (i.id === saved.id ? saved : i)))
      setForm(null)
      setOpenId(saved.id)
      setToast('Item updated')
      return null
    }
    const { data, error } = await supabase.from('booking_items').insert({ ...payload, created_by: userId }).select(ITEM_SELECT).single()
    if (error) {
      return error.code === '42501'
        ? 'Circle leads can only add items to circles they lead, or with no circle.'
        : bookingErrorMessage(error)
    }
    let saved: BookingItem = { ...toItem(data), stay_prices: payload.stay_prices, admins_approve: payload.admins_approve ?? false }
    if (photo && photo !== 'remove') {
      const res = await saveItemPhoto(saved, photo)
      if (res instanceof Error) setToast(res.message)
      else saved = { ...saved, photo_url: res, photo_drawn: false }
    }
    if (!CATEGORIES.includes(saved.category)) {
      // Added from the other page's category — send them where it lives
      window.location.assign(`${SCOPE_META[scopeForCategory(saved.category)].path}?item=${saved.id}`)
      return null
    }
    setItems(list => [...list, saved])
    setForm(null)
    setTab('browse')
    setCategory(saved.category)
    setToast('Added to the inventory')
    return null
  }

  /** Places (or removes) an item's pin on the Amenities map. RLS: whoever may edit the item. */
  async function setPin(item: BookingItem, x: number | null, y: number | null) {
    const pin = x === null || y === null ? { map_x: null, map_y: null } : { map_x: Math.round(x * 10) / 10, map_y: Math.round(y * 10) / 10 }
    const { data, error } = await supabase.from('booking_items').update(pin).eq('id', item.id).select('id')
    if (error || !data?.length) {
      setToast(error ? bookingErrorMessage(error) : 'You can’t move this one. Admins, and circle leads of its circle, can.')
      return
    }
    setItems(list => list.map(i => (i.id === item.id ? { ...i, ...pin } : i)))
    setToast(pin.map_x === null ? `${item.name} is off the map` : `${item.name} is on the map`)
  }

  /** Uploads or removes the picture of the land. Admins only (RLS on community_settings). */
  async function setMapPicture(file: File | null) {
    try {
      const { setBrandingImage, clearBrandingImage } = await import('@/modules/m04-blueprint/lib/branding-upload')
      if (file) {
        await setBrandingImage('site_map', file, mapUrl)
        const { data } = await supabase.from('community_settings').select('site_map_url').maybeSingle()
        setMapUrl((data)?.site_map_url ?? null)
        setToast('Map picture saved')
      } else {
        await clearBrandingImage('site_map', mapUrl)
        setMapUrl(null)
        setToast('Map picture removed')
      }
    } catch (e) {
      setToast(e instanceof Error ? e.message : 'That didn’t save.')
    }
  }

  async function toggleActive(item: BookingItem) {
    const { data, error } = await supabase.from('booking_items').update({ is_active: !item.is_active }).eq('id', item.id).select(ITEM_SELECT)
    if (error || !data?.length) {
      setToast('That change didn’t save.')
      return
    }
    // Keep what ITEM_SELECT doesn't read back (photos, pin, prices)
    const saved: BookingItem = { ...item, ...toItem(data[0]) }
    setItems(list => list.map(i => (i.id === saved.id ? saved : i)))
    setToast(saved.is_active ? 'Item restored' : 'Item archived — it’s hidden from members')
  }

  // The v4 look: same state and writes, its own view (BookingsV4.tsx)
  const modals = (
    <>
      {openItem && now && !form && (
        <ItemModal
          key={openItem.id}
          item={openItem}
          bookings={bookings.filter(b => b.item_id === openItem.id)}
          now={now}
          userId={userId}
          role={role}
          canManage={canManageItem(openItem, userId, role, leadCircles)}
          onClose={() => setOpenId(null)}
          onBook={(s, e, note, guests) => book(openItem, s, e, note, guests)}
          onEdit={() => setForm({ existing: openItem })}
          onToggleActive={() => toggleActive(openItem)}
        />
      )}
      {form && (
        <ItemFormModal
          existing={form.existing}
          defaultCategory={category ?? CATEGORIES[0]}
          categories={CATEGORIES}
          role={role}
          leadCircles={leadCircles}
          knownTags={knownTags}
          onClose={() => setForm(null)}
          onSave={saveItem}
        />
      )}
    </>
  )
  return (
    <BookingsV4
      modals={modals}
      vm={{
        admin, embedded, scope, heading: scopeMeta.heading, categories: CATEGORIES, activeItems, scopeItems, shown, bookings, itemById, tagsHere,
        myUpcoming, myPast, pending, now, userId, role, leadCircles, isManager, canBookHere: canBook(role),
        tab, category, tag, query, toast, availability,
        setTab, setCategory, setTag, setQuery,
        open: setOpenId, add: () => setForm({ existing: null }), edit: i => setForm({ existing: i }),
        toggleActive, setStatus: (b, st, msg) => { void setStatus(b, st, msg) },
        around, mapUrl, setPin: (i, x, y) => { void setPin(i, x, y) }, setMapPicture: f => { void setMapPicture(f) },
        isAdmin: role === 'admin', canManage: i => canManageItem(i, userId, role, leadCircles),
      }}
    />
  )
}

