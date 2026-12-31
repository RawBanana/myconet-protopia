'use client'
import { useEffect, useRef } from 'react'
import { inApp } from '@/core/lib/native'

/**
 * Back closes what's open. In the app, swiping from the edge (iPhone) and the back button (Android) go one step back in the
 * history, so something that opens over a page gets a step of its own: put <BackLayer onBack={close} /> in it. Closed another
 * way, its step is taken out again. In a browser this does nothing.
 */
// `url`: the address under it
type Layer = { id: number; url: string; close: () => void }
const open: Layer[] = []
// Steps back taken here, which nobody else needs to hear about
let quiet = 0
let seq = 0

const stepOf = (state: unknown) => (state as { appLayer?: number } | null)?.appLayer ?? 0
const isOpen = (id: number) => open.some(l => l.id === id)
function stepBack() { quiet++; window.history.back() }

function onPop(e: PopStateEvent) {
  const at = stepOf(e.state)
  if (quiet > 0) {
    quiet--
    e.stopImmediatePropagation()
    if (at && !isOpen(at)) stepBack()
    return
  }
  const top = open.at(-1)
  if (top && window.location.href === top.url) {
    // Only the layer goes: the router and the page needn't know
    e.stopImmediatePropagation()
    do { open.pop()!.close() } while (open.length && at && open.at(-1)!.id > at)
  }
  // A step whose layer is long closed: one further
  if (at && !isOpen(at)) stepBack()
}

function add(layer: Layer) {
  open.push(layer)
  window.history.pushState({ appLayer: layer.id }, '', window.location.href)
}

// Before the router's own listener, which is added once the page is running
if (typeof window !== 'undefined' && inApp()) window.addEventListener('popstate', onPop, true)

export default function BackLayer({ onBack }: { onBack: () => void }) {
  const latest = useRef(onBack)
  useEffect(() => { latest.current = onBack })
  useEffect(() => {
    if (!inApp()) return
    let here = true
    const layer: Layer = {
      id: ++seq, url: window.location.href,
      close: () => {
        latest.current()
        // It stayed open (something unsaved, say): the next back is for it too
        setTimeout(() => { if (here && !open.includes(layer)) { layer.id = ++seq; add(layer) } }, 400)
      },
    }
    add(layer)
    return () => {
      here = false
      const i = open.indexOf(layer)
      if (i < 0) return
      open.splice(i, 1)
      // Not at once: closing may go together with opening another page, which must not be undone
      setTimeout(() => { if (stepOf(window.history.state) === layer.id && window.location.href === layer.url) stepBack() }, 300)
    }
  }, [])
  return null
}
