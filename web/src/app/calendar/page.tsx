
import { after } from 'next/server'
import { createClient } from '@/core/lib/supabase/server'
import EventsClient from '@/modules/m14-events/EventsClient'
import { isJoiningOrAbove } from '@/core/lib/roles'
import { loadCircles } from '@/core/lib/circles-server'
import { EVENT_KINDS, isEventKind } from '@/modules/m14-events/lib/permissions'
import { EVENT_SELECT, FEED_SELECT, RSVP_SELECT, toEvent, toRsvp } from '@/modules/m14-events/lib/queries'
import { syncCalendarFeeds } from '@/modules/m14-events/lib/feed-sync'
import { BOARD_TASK_SELECT, toBoardTask } from '@/modules/m14-events/lib/board-tasks'
import { moduleOn } from '@/core/lib/modules'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { DeliveryDate } from '@/modules/m14-events/lib/deliveries'
import type { EventDraft } from '@/modules/m14-events/EventFormModal'
import type { CalendarFeed, EventsView, LinkOption } from '@/modules/m14-events/types'

const VIEWS: EventsView[] = ['day', 'week', 'month', 'list', 'agenda']

export default async function EventsPage({ searchParams }: {
  searchParams: Promise<{ show?: string; tab?: string; view?: string; event?: string; new?: string; project?: string; proposal?: string; circle?: string }>
}) {
  const sp = await searchParams
  // Linked calendars (Google etc.) refresh at most hourly, after this page is sent
  after(() => syncCalendarFeeds().catch(() => {}))
  const supabase = await createClient()
  const [{ data: { user } }, circles] = await Promise.all([supabase.auth.getUser(), loadCircles(supabase)])

  // RLS limits logged-out visitors and explorers to public events
  const since = new Date(Date.now() - 365 * 86400000).toISOString()
  // Together, not one after the other: each was its own trip to the database
  const [profileRes, { data: eventRows }, { data: taskRows }, { data: canPhoto }, { data: deliveryRows }] = await Promise.all([
    user ? supabase.from('user_profiles').select('role, lead_circles, first_name, username').eq('id', user.id).maybeSingle() : { data: null },
    supabase.from('events').select(EVENT_SELECT).gte('starts_at', since).order('starts_at', { ascending: true }),
    // The Tasks layer: dated tasks from the task board (shown here, kept on the board)
    supabase.from('deliverables').select(BOARD_TASK_SELECT)
      .not('due_date', 'is', null).gte('due_date', since.slice(0, 10)).order('due_date', { ascending: true }),
    // Admins and the circle that hosts the calendar can add events from a photo of the board
    user ? supabase.rpc('can_add_events_from_photo') : { data: false },
    // Deliveries and shopping runs (modules/shopping), shown here and changed there
    user && moduleOn('shopping') ? (supabase as unknown as SupabaseClient).rpc('supply_calendar', { p_from: since.slice(0, 10), p_to: new Date(Date.now() + 60 * 86400000).toISOString().slice(0, 10) }) : { data: null },
  ])
  const profile = profileRes.data
  const role = profile?.role ?? 'explorer'
  const leadCircles: string[] = profile?.lead_circles ?? []
  const me = user ? { first_name: profile?.first_name ?? null, username: profile?.username ?? null } : null
  const events = (eventRows ?? []).map(toEvent)
  const boardTasks = (taskRows ?? []).map(toBoardTask)

  // What needs the events or the person's role: answers to the events, the event form's link pickers (only for people who
  // can post) and, for admins, the linked calendars
  const eventIds = events.map(e => e.id)
  const posts = isJoiningOrAbove(role)
  const [{ data: rsvpRows }, projRes, propRes, { data: feedRows }] = await Promise.all([
    user && eventIds.length ? supabase.from('event_rsvps').select(RSVP_SELECT).in('event_id', eventIds) : { data: [] },
    posts ? supabase.from('projects').select('id, title, circle').order('title') : { data: [] },
    posts ? supabase.from('proposals').select('id, title').order('created_at', { ascending: false }).limit(50) : { data: [] },
    role === 'admin' ? supabase.from('calendar_feeds').select(FEED_SELECT).order('created_at') : { data: null },
  ])
  const rsvps = (rsvpRows ?? []).map(toRsvp)
  const projects: LinkOption[] = projRes.data ?? []
  const proposals: LinkOption[] = propRes.data ?? []
  const feeds = (feedRows ?? []) as CalendarFeed[]

  const linked = sp.event ? events.find(e => e.id === sp.event) : undefined
  // Which kinds are ticked: ?show=daily,core (older links use ?tab=core); everything by default
  const asked = (sp.show ?? sp.tab ?? '').split(',').filter(isEventKind)
  // Tasks from the board are off until you tick them (Sonia, 20 Nov): the calendar opens on events
  const initialKinds = asked.length ? asked : EVENT_KINDS.filter(k => k !== 'task')
  if (linked && !initialKinds.includes(linked.kind)) initialKinds.push(linked.kind)
  const draftKind = isEventKind(sp.tab) ? sp.tab : asked[0] ?? 'core'
  // The v4 look opens on the whole week with its time slots (Sonia, 20 Nov); the classic look on today
  const initialView = VIEWS.find(v => v === sp.view) ?? ('week')
  const initialDraft: EventDraft | null = sp.new && isJoiningOrAbove(role)
    ? {
        kind: draftKind,
        project_id: projects.some(p => p.id === sp.project) ? sp.project! : null,
        proposal_id: proposals.some(p => p.id === sp.proposal) ? sp.proposal! : null,
        circle: circles.has(sp.circle)
          ? sp.circle
          : projects.find(p => p.id === sp.project)?.circle ?? null,
      }
    : null

  return (
    <EventsClient
      initialEvents={events}
      boardTasks={boardTasks}
      deliveries={(deliveryRows ?? []) as DeliveryDate[]}
      initialRsvps={rsvps}
      userId={user?.id ?? null}
      me={me}
      role={role}
      leadCircles={leadCircles}
      projects={projects}
      proposals={proposals}
      initialKinds={initialKinds}
      initialView={initialView}
      initialEventId={linked?.id ?? null}
      initialDraft={initialDraft}
      initialFeeds={role === 'admin' ? feeds : null}
      canAddFromPhoto={!!canPhoto && isJoiningOrAbove(role)}
    />
  )
}
