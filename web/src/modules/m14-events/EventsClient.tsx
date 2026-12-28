'use client'

import { useServerState } from '@/core/lib/use-server-state'
import { useEffect, useMemo, useState } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import { createClient } from '@/core/lib/supabase/client'
import { useCircles } from '@/core/components/CirclesProvider'
import { parseCircleParam } from '@/core/components/v4/CircleFilter'
import type { CircleSlug } from '@/core/lib/circles'
import type { BoardTask, CalendarEvent, CalendarFeed, EventKind, EventRsvp, EventsView, LinkOption, PersonLite, RsvpStatus } from './types'
import { boardTaskEvent } from './lib/board-tasks'
import { deliveryEvent, isDeliveryId, type DeliveryDate } from './lib/deliveries'
import { isYearPlanId, yearPlanEvent, type YearPlan } from './lib/year-plans'
import { addDays, communityPlace, isPast, startOfDay, viewerClockDiffers, wall, wallNow } from './lib/calendar'
import { canCreateKind, canEditEvent, EVENT_KINDS } from './lib/permissions'
import { isFullMember, isOpsAdmin } from '@/core/lib/roles'
import { EVENT_SELECT, toEvent } from './lib/queries'
import { DayView, ListView, MonthView, WeekView } from './CalendarViews'
import { EventDetailModal } from './EventDetailModal'
import { EventFormModal, type EventDraft, type EventPayload } from './EventFormModal'
import { CalendarFeedsModal } from './CalendarFeedsModal'
import { CalendarInvitesModal } from './CalendarInvitesModal'
import { PhotoImportModal } from './PhotoImportModal'
import { AgendaView, FilterButton, ReviewToolbar, usePhone } from './CalendarReview'
import './calendar-review.css'
import { Button, Icon, PageHeader } from '@/core/components/v4'
import Link from 'next/link'
import '@/modules/regular/regular.css'

export default function EventsClient({
  initialEvents, boardTasks, deliveries, yearPlans, initialRsvps, userId, me, role, leadCircles, projects, proposals,
  initialKinds, initialView, initialEventId, initialDraft, initialFeeds, canAddFromPhoto,
}: {
  initialEvents: CalendarEvent[]
  /** Dated tasks from the task board, for the Tasks layer */
  boardTasks: BoardTask[]
  /** Deliveries and shopping runs, for the Daily layer */
  deliveries: DeliveryDate[]
  /** Dates held or confirmed in the year, for the Core layer; the team only */
  yearPlans: YearPlan[]
  initialRsvps: EventRsvp[]
  userId: string | null
  me: PersonLite | null
  role: string
  leadCircles: string[]
  projects: LinkOption[]
  proposals: LinkOption[]
  /** The kinds ticked on arrival */
  initialKinds: EventKind[]
  initialView: EventsView
  initialEventId: string | null
  /** Set when arriving from "+ Add event" on a project or proposal. */
  initialDraft: EventDraft | null
  /** Linked calendars; set for admins only */
  initialFeeds: CalendarFeed[] | null
  /** Admins and the circle that hosts the calendar: "Add from a photo" */
  canAddFromPhoto: boolean
}) {
  const circles = useCircles()
  const router = useRouter()
  const supabase = createClient()
  const [events, setEvents] = useServerState(initialEvents)
  const [rsvps, setRsvps] = useServerState(initialRsvps)
  const [kinds, setKinds] = useState<EventKind[]>(initialKinds)
  const [view, setView] = useState<EventsView>(initialView)
  // The circle filter: several circles at once ([] = all), in the address as ?circle=a,b (v4.68.0)
  const searchParams = useSearchParams()
  const [circlePicks, setCirclePicks] = useState<string[]>(() => parseCircleParam(searchParams.get('circle'), c => circles.slugs.length === 0 || circles.has(c)))
  const circleFilter = (circlePicks.length === 1 ? circlePicks[0] : '') as CircleSlug | ''
  // Categories the viewer has unticked ("Food"…); everything else shows
  const [hiddenCategories, setHiddenCategories] = useState<string[]>([])
  const [showPast, setShowPast] = useState(false)
  const [openId, setOpenId] = useState<string | null>(initialEventId)
  const [form, setForm] = useState<{ existing: CalendarEvent | null; draft: EventDraft } | null>(
    initialDraft ? { existing: null, draft: initialDraft } : null,
  )
  const [toast, setToast] = useState<string | null>(null)
  const [showFeeds, setShowFeeds] = useState(false)
  const [showInvites, setShowInvites] = useState(false)
  const [showPhoto, setShowPhoto] = useState(false)
  // The design review: phones get Agenda · Month, computers Week · Month · List; "See all" is the phone's list
  const phone = usePhone()
  const [seeAll, setSeeAll] = useState(false)
  useEffect(() => {
    if (phone && (view === 'week' || view === 'list')) { setSeeAll(view === 'list'); setView('agenda') }
    if (!phone && view === 'agenda') setView(seeAll ? 'list' : 'week')
  }, [phone, view, seeAll])

  // The calendar shows the community's time; it renders after mount (the server renders in UTC)
  const [now, setNow] = useState<Date | null>(null)
  const [anchor, setAnchor] = useState<Date | null>(null)
  // Someone whose clock differs (a guest abroad) is told whose time the calendar shows
  const [otherClock, setOtherClock] = useState(false)
  useEffect(() => {
    const n = wallNow()
    setNow(n)
    setOtherClock(viewerClockDiffers())
    const linked = initialEventId ? initialEvents.find(e => e.id === initialEventId) : null
    setAnchor(startOfDay(linked ? wall(linked.starts_at) : n))
  }, [initialEventId, initialEvents])

  // Board tasks become calendar items in the browser
  const taskEvents = useMemo(() => (now ? boardTasks.map(boardTaskEvent) : []), [boardTasks, now])
  const shown = useMemo(() => [...events, ...taskEvents, ...deliveries.map(deliveryEvent), ...yearPlans.map(yearPlanEvent)], [events, taskEvents, deliveries, yearPlans])
  // A board task opens on the board; everything else opens the event pop-up
  function open(id: string) {
    if (isDeliveryId(id)) { router.push('/shopping?view=deliveries'); return }
    if (isYearPlanId(id)) { router.push(`/calendar/year?y=${yearPlans.find(p => `year:${p.id}` === id)?.starts_on.slice(0, 4) ?? ''}`); return }
    const task = taskEvents.find(e => e.id === id)?.board
    if (task) router.push(task.projectId ? `/operations/${task.projectId}?task=${task.taskId}` : `/operations?task=${task.taskId}`)
    else setOpenId(id)
  }

  // Keep the URL shareable without a navigation
  useEffect(() => {
    const params = new URLSearchParams()
    params.set('show', kinds.join(','))
    params.set('view', view)
    if (openId) params.set('event', openId)
    if (circlePicks.length) params.set('circle', circlePicks.join(','))
    window.history.replaceState(null, '', `/calendar?${params.toString()}`)
  }, [kinds, view, openId, circlePicks])

  useEffect(() => {
    if (!toast) return
    const t = setTimeout(() => setToast(null), 3500)
    return () => clearTimeout(t)
  }, [toast])

  const counts = useMemo(() => Object.fromEntries(
    EVENT_KINDS.map(k => [k, now ? shown.filter(e => e.kind === k && !isPast(e, now)).length : 0]),
  ) as Record<EventKind, number>, [shown, now])

  // Categories ("Food", "Movement"…) used by the ticked kinds, for the checkboxes
  const categories = useMemo(() => [...new Set(shown.filter(e => kinds.includes(e.kind) && e.category).map(e => e.category as string))].sort(), [shown, kinds])
  const visible = shown.filter(e => kinds.includes(e.kind) && (!circlePicks.length || (!!e.circle && circlePicks.includes(e.circle))) && !(e.category && hiddenCategories.includes(e.category)))
  const openEvent = openId ? events.find(e => e.id === openId) ?? null : null
  const canPostCommunity = canCreateKind('community', role)
  // How many filters differ from how the calendar opens (every kind but Tasks, every category, every circle)
  const defaultKinds: EventKind[] = EVENT_KINDS.filter(k => k !== 'task')
  const filterCount = EVENT_KINDS.filter(k => kinds.includes(k) !== defaultKinds.includes(k)).length
    + hiddenCategories.filter(c => categories.includes(c)).length + circlePicks.length

  function step(dir: -1 | 1) {
    if (!anchor) return
    if (view === 'month') setAnchor(new Date(anchor.getFullYear(), anchor.getMonth() + dir, 1))
    else setAnchor(addDays(anchor, (view === 'day' || view === 'agenda' ? 1 : 7) * dir))
  }

  function openNew(draft: EventDraft = {}) {
    const kind = EVENT_KINDS.find(k => k !== 'task' && kinds.includes(k) && canCreateKind(k, role)) ?? 'community'
    setForm({ existing: null, draft: { kind, circle: circleFilter || null, ...draft } })
  }

  async function saveEvent(payload: EventPayload): Promise<string | null> {
    if (!userId) return 'Sign in to post events.'
    const existing = form?.existing
    if (existing) {
      const { data, error } = await supabase.from('events').update(payload).eq('id', existing.id).select(EVENT_SELECT)
      if (error) return error.message
      if (!data?.length) return 'You can’t edit this event. Only its host, an admin, or a lead of its circle can.'
      const saved = toEvent(data[0])
      setEvents(list => list.map(e => (e.id === saved.id ? saved : e)))
      setForm(null)
      setOpenId(saved.id)
      setToast('Event updated')
      push({ action: 'saved', eventId: saved.id }).then(r => setToast(googleNote(r, 'Event updated')))
      return null
    }
    const { data, error } = await supabase.from('events').insert({ ...payload, created_by: userId }).select(EVENT_SELECT).single()
    if (error) {
      return error.code === '42501'
        ? payload.kind === 'core'
          ? 'Only full members, circle leads and task leads can post core events.'
          : 'Only joining members and above can post events.'
        : error.message
    }
    const saved = toEvent(data)
    setEvents(list => [...list, saved])
    setForm(null)
    setKinds(list => (list.includes(saved.kind) ? list : [...list, saved.kind]))
    if (saved.category) setHiddenCategories(list => list.filter(c => c !== saved.category))
    setAnchor(startOfDay(wall(saved.starts_at)))
    setOpenId(saved.id)
    setToast('Event posted')
    push({ action: 'saved', eventId: saved.id }).then(r => setToast(googleNote(r, 'Event posted')))
    return null
  }

  async function rsvp(eventId: string, status: RsvpStatus | null) {
    if (!userId) return
    const prev = rsvps
    setRsvps(list => {
      const rest = list.filter(r => !(r.event_id === eventId && r.user_id === userId))
      return status ? [...rest, { event_id: eventId, user_id: userId, status, person: me }] : rest
    })
    const { error } = status
      ? await supabase.from('event_rsvps').upsert({ event_id: eventId, user_id: userId, status }, { onConflict: 'event_id,user_id' })
      : await supabase.from('event_rsvps').delete().eq('event_id', eventId).eq('user_id', userId)
    if (error) {
      setRsvps(prev)
      setToast('Your RSVP didn’t save. Try again.')
    }
  }

  async function saveNotes(eventId: string, notes: string): Promise<string | null> {
    const { error } = await supabase.rpc('event_set_notes', { p_event_id: eventId, p_notes: notes })
    if (error) return error.code === '42501' ? 'Only full members can add descriptions.' : error.message
    const { data } = await supabase.from('events').select(EVENT_SELECT).eq('id', eventId).single()
    if (data) { const saved = toEvent(data); setEvents(list => list.map(e => (e.id === saved.id ? saved : e))) }
    return null
  }

  // Changes that also go to the linked Google calendar run through the server (it holds the Google key)
  async function push(body: object): Promise<{ ok?: boolean; error?: string; google?: string; googleError?: string }> {
    try {
      const res = await fetch('/api/calendar-push', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
      return await res.json()
    } catch (e) {
      return { error: (e as Error).message }
    }
  }
  const googleNote = (r: { google?: string; googleError?: string }, done: string) =>
    r.googleError ? `${done} here. Google Calendar wasn’t updated: ${r.googleError}`
      : r.google === 'updated' ? `${done}, here and in Google Calendar`
      : r.google === 'added' ? `${done}, and added to Google Calendar`
      : r.google === 'removed' ? `${done}, and removed from Google Calendar`
      : done

  async function saveTimes(eventId: string, startsAt: string, endsAt: string | null): Promise<string | null> {
    const r = await push({ action: 'times', eventId, startsAt, endsAt })
    if (r.error) return r.error
    const { data } = await supabase.from('events').select(EVENT_SELECT).eq('id', eventId).single()
    if (data) { const saved = toEvent(data); setEvents(list => list.map(e => (e.id === saved.id ? saved : e))) }
    setToast(googleNote(r, 'Time changed'))
    return null
  }

  async function deleteEvent(eventId: string) {
    const r = await push({ action: 'delete', eventId })
    if (r.error) {
      setToast('That event couldn’t be deleted.')
      return
    }
    setEvents(list => list.filter(e => e.id !== eventId))
    setRsvps(list => list.filter(r => r.event_id !== eventId))
    setOpenId(null)
    setToast(googleNote(r, 'Event deleted'))
  }

  const toggle = <T,>(list: T[], item: T) => (list.includes(item) ? list.filter(x => x !== item) : [...list, item])

  return (
    <div className="ev-page v4-page v4-page--wide" style={undefined}>
      <>
          <div className="evr-head">
            <PageHeader
              eyebrow="Community"
              title="Calendar"
              subtitle={otherClock ? `What’s on, and what you can join. Times are ${communityPlace()} time.` : 'What’s on, and what you can join'}
              actions={<>
                {isOpsAdmin(role) && <Button variant="secondary" icon="calendar" className="evr-tool" aria-label="The year" href="/calendar/year">The year</Button>}
                {!isOpsAdmin(role) && <Button variant="secondary" icon="calendar" className="evr-tool" aria-label="Coming up" href="/coming-up">Coming up</Button>}
                {initialFeeds && <Button variant="secondary" icon="link" className="evr-tool" aria-label="Linked calendars" onClick={() => setShowFeeds(true)}>Linked calendars{initialFeeds.length > 0 ? ` · ${initialFeeds.length}` : ''}</Button>}
                {role === 'admin' && <Button variant="secondary" icon="mail" className="evr-tool" aria-label="Calendar invites" onClick={() => setShowInvites(true)}>Invites</Button>}
                {canAddFromPhoto && userId && <Button variant="secondary" icon="camera" className="evr-tool" aria-label="Add from a photo" onClick={() => setShowPhoto(true)}>Add from a photo</Button>}
                {canPostCommunity ? <Button variant="primary" icon="plus" className="evr-add" onClick={() => openNew()}>Add event</Button>
                  : userId ? <Button variant="quiet" href="/join">Joining members can post events →</Button> : null}
              </>}
            />
          </div>
          <Link prefetch={false} href="/calendar/regular" className="rw-door"><Icon name="clock" size={20} /><span><b>The regular week:</b> what happens every week</span><Icon name="right" size={16} /></Link>
          <ReviewToolbar
            phone={phone} view={view} anchor={anchor} now={now} seeAll={seeAll} showPast={showPast}
            onView={v => { setSeeAll(false); setView(v) }} onStep={step} onToday={() => now && setAnchor(startOfDay(now))} onShowPast={setShowPast}
            filter={
              <FilterButton
                phone={phone} count={filterCount} signedIn={!!userId}
                kinds={kinds} kindCounts={counts} onKind={k => setKinds(list => toggle(list, k))}
                categories={categories} hiddenCategories={hiddenCategories} onCategory={c => setHiddenCategories(list => toggle(list, c))}
                circlePicks={circlePicks} onCircles={setCirclePicks} mine={leadCircles}
                circleCounts={Object.fromEntries(circles.slugs.map(c => [c, now ? shown.filter(e => e.circle === c && !isPast(e, now)).length : 0]))}
                onClear={() => { setKinds(defaultKinds); setHiddenCategories([]); setCirclePicks([]) }}
              />
            }
          />
          {kinds.length === 0 && <p className="v4-hint">Pick at least one kind of event in Filter to see the calendar.</p>}
        </>

      {/* ── Calendar ──────────────────────────────────────────────────── */}
      {!now || !anchor ? (
        <div style={{ height: 420, borderRadius: 10, background: 'var(--bg-2)', border: '1px solid var(--rule)' }} />
      ) : view === 'agenda' && !seeAll ? (
        <AgendaView
          anchor={anchor} events={visible} rsvps={rsvps} userId={userId} now={now} onOpen={open}
          onSeeAll={() => setSeeAll(true)} onPickDay={setAnchor}
        />
      ) : view === 'day' ? (
        <DayView
          anchor={anchor} events={visible} rsvps={rsvps} userId={userId} now={now} onOpen={open}
          onPickDay={setAnchor}
        />
      ) : view === 'month' ? (
        <MonthView
          anchor={anchor} events={visible} now={now} onOpen={open}
          onPickDay={d => { setAnchor(d); setView('day') }}
        />
      ) : view === 'week' ? (
        <WeekView anchor={anchor} events={visible} now={now} onOpen={open} />
      ) : (
        <ListView events={visible} rsvps={rsvps} userId={userId} now={now} showPast={showPast} onOpen={open} />
      )}

      {/* Legend (the review drops it: events have no kind colours there) */}

      {openEvent && !form && (
        <EventDetailModal
          event={openEvent}
          rsvps={rsvps.filter(r => r.event_id === openEvent.id)}
          userId={userId}
          canEdit={!openEvent.feed_id && canEditEvent(openEvent, userId, role, leadCircles)}
          canAddNotes={!!userId && !!openEvent.feed_id && isFullMember(role)}
          canComment={!!userId && isFullMember(role)}
          isAdmin={role === 'admin'}
          onSaveNotes={notes => saveNotes(openEvent.id, notes)}
          canChangeTime={!!userId}
          onSaveTimes={(start, end) => saveTimes(openEvent.id, start, end)}
          onClose={() => setOpenId(null)}
          onRsvp={status => rsvp(openEvent.id, status)}
          onEdit={() => setForm({ existing: openEvent, draft: {} })}
          onDelete={() => deleteEvent(openEvent.id)}
        />
      )}

      {showPhoto && userId && (
        <PhotoImportModal
          events={events}
          role={role}
          userId={userId}
          circleNames={circles.slugs.map(c => circles.meta(c).label)}
          onClose={() => setShowPhoto(false)}
          onAdded={(added, note) => {
            setEvents(list => [...list, ...added])
            setKinds(list => [...new Set([...list, ...added.map(e => e.kind)])])
            setShowPhoto(false)
            if (added[0]) setAnchor(startOfDay(wall(added[0].starts_at)))
            setView('week')
            setToast(note)
          }}
        />
      )}

      {showFeeds && initialFeeds && (
        <CalendarFeedsModal initial={initialFeeds} onClose={() => setShowFeeds(false)} />
      )}

      {showInvites && <CalendarInvitesModal onClose={() => setShowInvites(false)} />}

      {form && (
        <EventFormModal
          existing={form.existing}
          draft={form.draft}
          role={role}
          projects={projects}
          proposals={proposals}
          onClose={() => setForm(null)}
          onSave={saveEvent}
        />
      )}

      {toast && (
        <div role="status" style={{
          position: 'fixed', bottom: 20, left: '50%', transform: 'translateX(-50%)', zIndex: 10000,
          background: 'var(--ink)', color: 'var(--surface)', fontSize: 13, fontWeight: 600,
          padding: '10px 18px', borderRadius: 10, boxShadow: '0 8px 24px rgba(0,0,0,0.2)', maxWidth: 'calc(100vw - 32px)',
        }}>
          {toast}
        </div>
      )}
    </div>
  )
}
