'use client'
import { useEffect, useRef } from 'react'
import { PORTAL_CHANGED } from '@/core/components/LiveRefresh'

const AT_MOST_EVERY_MS = 15000

/**
 * Calls `again` when a message came or went. Messages don't make the open page read itself again (LiveRefresh), so what
 * shows them asks for its own part: at most every 15 seconds, and not while the tab is hidden.
 */
export function useMessagesChanged(again: () => void) {
  const latest = useRef(again)
  useEffect(() => { latest.current = again })
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | null = null, last = 0, waiting = false
    const go = () => { timer = null; if (document.visibilityState !== 'visible') { waiting = true; return } waiting = false; last = Date.now(); latest.current() }
    const changed = (e: Event) => {
      if (/^(whatsapp_(messages|contacts)|email_messages|instagram_(messages|contacts))$/.test(String((e as CustomEvent).detail))) timer ??= setTimeout(go, Math.max(800, last + AT_MOST_EVERY_MS - Date.now()))
    }
    const seen = () => { if (waiting && !timer) go() }
    window.addEventListener(PORTAL_CHANGED, changed)
    document.addEventListener('visibilitychange', seen)
    return () => { if (timer) clearTimeout(timer); window.removeEventListener(PORTAL_CHANGED, changed); document.removeEventListener('visibilitychange', seen) }
  }, [])
}
