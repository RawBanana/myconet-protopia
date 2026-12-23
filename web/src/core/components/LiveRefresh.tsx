'use client'
import { useEffect } from 'react'
import { usePathname, useRouter } from 'next/navigation'
import { createClient } from '@/core/lib/supabase/client'

/**
 * Pages open at once from the browser's copy (next.config.ts › staleTimes); this is what keeps that copy true.
 * `router.refresh()` reads the page you're on again and throws every other copy away. It runs when:
 *   - someone changes something: the database says which table changed, never what (channel "portal",
 *     instance/migrations/20270218900000_protopia_live_updates.sql). A burst is one refresh; a hidden tab waits until you
 *     come back to it
 *   - you save something yourself: any write from this browser, at once
 *   - you go to another page while the live connection is down: shown at once, then checked
 * Also gets a page ready while you're about to open it (pointing at its link, touching it), and the menu's pages one by
 * one after the first page has loaded.
 *
 * Long lists' links say prefetch={false}: otherwise every row on screen is asked for again after each change.
 *
 * Pages keep the rows they were given in state with useServerState (core/lib/use-server-state.ts), so they follow.
 */

/** Tells a page that reads its own rows (the inbox) that a table changed */
export const PORTAL_CHANGED = 'portal:changed'

const SETTLE_MS = 400
const AT_MOST_EVERY_MS = 3000

/** Opening these does something (a stay's private page makes a link) or isn't a page of the portal's shell */
const NOT_AHEAD = /^\/(api|auth|stay|book|join|onboarding|account|admin\/stays\/new)(\/|$|\?)/

export default function LiveRefresh() {
  const router = useRouter()
  const pathname = usePathname()

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | null = null
    let last = 0
    let waiting = false // something changed while the tab was hidden
    const refresh = () => {
      if (timer) { clearTimeout(timer); timer = null }
      waiting = false
      last = Date.now()
      router.refresh()
    }
    const soon = () => {
      if (document.visibilityState !== 'visible') { waiting = true; return }
      timer ??= setTimeout(refresh, Math.max(SETTLE_MS, last + AT_MOST_EVERY_MS - Date.now()))
    }

    // Someone changed something
    const supabase = createClient()
    const channel = supabase.channel('portal', { config: { private: true } })
      .on('broadcast', { event: 'changed' }, ({ payload }) => {
        window.dispatchEvent(new CustomEvent(PORTAL_CHANGED, { detail: payload?.table }))
        if (!OWN_READER.test(String(payload?.table))) soon()
      })
    let gone = false
    let wasLive = false
    void supabase.realtime.setAuth().then(() => {
      if (gone) return
      channel.subscribe(status => {
        live = status === 'SUBSCRIBED'
        // Back after a gap: whatever changed meanwhile was missed
        if (live && wasLive) soon()
        if (live) wasLive = true
      })
    }).catch(() => { /* no live connection: each page is checked when it opens, below */ })
    const onVisible = () => { if (document.visibilityState === 'visible' && waiting) refresh() }
    document.addEventListener('visibilitychange', onVisible)

    // You saved something: every write goes through fetch (Supabase's own client included)
    const plain = window.fetch
    const watched: typeof fetch = async (input, init) => {
      const res = await plain(input, init)
      if (res.ok && isWrite(input, init)) refresh()
      return res
    }
    window.fetch = watched

    return () => {
      gone = true
      live = false
      if (timer) clearTimeout(timer)
      void supabase.removeChannel(channel)
      document.removeEventListener('visibilitychange', onVisible)
      if (window.fetch === watched) window.fetch = plain
    }
  }, [router])

  // No live connection: the page may be an older copy, so read it again now that it's showing
  useEffect(() => {
    if (shown && shown !== pathname && !live) router.refresh()
    shown = pathname
  }, [pathname, router])

  // Ready before the click
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | null = null
    const ahead = (e: Event) => {
      const a = (e.target as Element | null)?.closest?.('a[href]') as HTMLAnchorElement | null
      if (timer) { clearTimeout(timer); timer = null }
      const href = a && pageOf(a)
      if (!href) return
      // A moment's pause, so sweeping the pointer across the menu doesn't load every page; a touch is already a tap
      timer = setTimeout(() => router.prefetch(href, { kind: 'full' } as Parameters<typeof router.prefetch>[1]), e.type === 'pointerover' ? 50 : 0)
    }
    const kinds = ['pointerover', 'touchstart', 'focusin'] as const
    for (const k of kinds) document.addEventListener(k, ahead, { passive: true })

    // The menu's pages, one at a time, once this page is done
    let stop = false
    const saving = (navigator as { connection?: { saveData?: boolean } }).connection?.saveData
    const start = setTimeout(async () => {
      if (saving) return
      const pages = [...new Set([...document.querySelectorAll<HTMLAnchorElement>('#app-menu a[href]')].map(pageOf).filter((x): x is string => !!x))]
      for (const href of pages) {
        if (stop || document.visibilityState !== 'visible') return
        router.prefetch(href, { kind: 'full' } as Parameters<typeof router.prefetch>[1])
        await new Promise(r => setTimeout(r, 300))
      }
    }, 1500)
    return () => {
      stop = true
      clearTimeout(start)
      if (timer) clearTimeout(timer)
      for (const k of kinds) document.removeEventListener(k, ahead)
    }
  }, [router])

  return null
}

/** Messages come often (sent, delivered, read…) and only the inbox shows them, which reads its own rows on PORTAL_CHANGED */
const OWN_READER = /^(whatsapp|email|instagram)_/

/** The live connection is up (module-wide: one shell, one connection) */
let live = false
let shown = ''

/** The portal page a link opens, when it may be loaded ahead */
function pageOf(a: HTMLAnchorElement): string | null {
  if (a.target && a.target !== '_self') return null
  if (a.origin !== window.location.origin || a.hasAttribute('download')) return null
  const href = a.pathname + a.search
  return NOT_AHEAD.test(href) || a.pathname === window.location.pathname ? null : href
}

/** A save: to the database, a database function or one of the portal's own API routes. Sign-in, uploads and the
 *  assistant's answers aren't (the assistant refreshes the page itself when it changed something) */
function isWrite(input: RequestInfo | URL, init?: RequestInit): boolean {
  const method = (init?.method ?? (input instanceof Request ? input.method : 'GET')).toUpperCase()
  if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') return false
  const url = new URL(input instanceof Request ? input.url : String(input), window.location.href)
  if (url.origin === window.location.origin) return url.pathname.startsWith('/api/') && !/^\/api\/(assistant|scan|reports|chat)(\/|$)/.test(url.pathname)
  return url.pathname.startsWith('/rest/v1/') && !READS.test(url.pathname)
}
/** Database functions the browser calls only to read, and the chat's, which keeps itself live (modules/chat/live.ts) */
const READS = /\/rpc\/(profile_details|profile_sections|pill_counts|public_circle_directory|tier_counts|my_tier|chat_[a-z_]+|people_on_site|stayed_months|open_proposal_voter_roles)$/
