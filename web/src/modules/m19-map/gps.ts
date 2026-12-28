'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { apart, type Pair } from './lib/geo'

/** The phone's location for the Map page. It is asked for only after a tap, and stays on the phone until something is saved. */
export interface Here { lat: number; lng: number; acc: number }

const OPTIONS: PositionOptions = { enableHighAccuracy: true, maximumAge: 0, timeout: 30000 }
const here = (p: GeolocationPosition): Here => ({ lat: p.coords.latitude, lng: p.coords.longitude, acc: Math.round(p.coords.accuracy) })
const why = (e: GeolocationPositionError) => e.code === e.PERMISSION_DENIED
  ? 'Your phone didn’t share its location. Allow it for this site in your browser’s settings, then try again.'
  : 'Your phone can’t find where it is. Step out from under the trees and try again.'
const NONE = 'This device can’t tell where it is.'

/** The best of up to 12 seconds of readings: under trees the first ones are far off */
export function readHere(): Promise<Here | string> {
  return new Promise(resolve => {
    if (!navigator.geolocation) { resolve(NONE); return }
    let best: Here | null = null
    const done = (answer: Here | string) => { navigator.geolocation.clearWatch(id); clearTimeout(timer); resolve(answer) }
    const id = navigator.geolocation.watchPosition(p => {
      const now = here(p)
      if (!best || now.acc < best.acc) best = now
      if (best.acc <= 5) done(best)
    }, e => { if (!best) done(why(e)) }, OPTIONS)
    const timer = setTimeout(() => done(best ?? 'Your phone is taking too long to find where it is. Try again with more open sky.'), 12000)
  })
}

/** Follows the phone while `on` */
export function useHere(on: boolean, onError: (text: string) => void, onReading?: (at: Here) => void): Here | null {
  const [at, setAt] = useState<Here | null>(null)
  const fail = useRef(onError), read = useRef(onReading)
  useEffect(() => { fail.current = onError; read.current = onReading })
  useEffect(() => {
    if (!on) return
    if (!navigator.geolocation) { fail.current(NONE); return }
    let any = false
    const id = navigator.geolocation.watchPosition(p => { any = true; setAt(here(p)); read.current?.(here(p)) }, e => { if (!any) fail.current(why(e)) }, OPTIONS)
    return () => { navigator.geolocation.clearWatch(id); setAt(null) }
  }, [on])
  return at
}

export interface Walk { trail: string; path: Pair[] }
const KEY = 'map-walk'
/** A recording that a reload or a closed page cut short */
export function unsavedWalk(): Walk | null {
  try {
    const w = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Walk | null
    return w && typeof w.trail === 'string' && Array.isArray(w.path) && w.path.length > 1 ? w : null
  } catch { return null }
}

/**
 * Records a walk while the page is open. Browsers stop giving a location once the screen is off, so the screen is
 * kept on; the path is also kept on the phone at every step.
 */
export function useRecorder(onError: (text: string) => void) {
  const [walk, setWalk] = useState<Walk | null>(null)
  const now = useHere(!!walk, text => { onError(text); setWalk(null) }, at => {
    // Readings worse than 25 m, or a step shorter than the usual error, only add zigzags
    if (at.acc > 25) return
    setWalk(w => {
      if (!w) return w
      const last = w.path[w.path.length - 1], next: Pair = [at.lat, at.lng]
      return last && apart(last, next) < Math.max(3, at.acc / 3) ? w : { ...w, path: [...w.path, next] }
    })
  })
  useEffect(() => {
    if (walk && walk.path.length > 1) try { localStorage.setItem(KEY, JSON.stringify(walk)) } catch { /* private window: only a reload loses it */ }
  }, [walk])

  const recording = !!walk
  useEffect(() => {
    if (!recording) return
    let lock: WakeLockSentinel | null = null, over = false
    const hold = async () => {
      if (document.visibilityState !== 'visible') return
      try { const l = await navigator.wakeLock?.request('screen'); if (over) void l?.release(); else lock = l ?? null } catch { /* low battery: the page says to keep the screen on */ }
    }
    void hold()
    document.addEventListener('visibilitychange', hold)
    return () => { over = true; document.removeEventListener('visibilitychange', hold); void lock?.release() }
  }, [recording])

  const start = useCallback((trail: string, path: Pair[] = []) => setWalk({ trail, path }), [])
  const stop = useCallback(() => setWalk(null), [])
  const forget = useCallback(() => { try { localStorage.removeItem(KEY) } catch { /* nothing kept */ } }, [])
  return { walk, now, start, stop, forget }
}
