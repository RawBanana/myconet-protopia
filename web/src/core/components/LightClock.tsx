'use client'
import { useEffect } from 'react'
import { phone } from '@/core/lib/native'

/** In the app: a light clock and battery while this is on the screen, for a page with a dark picture at its top */
export default function LightClock() {
  useEffect(() => {
    const set = (style: 'DARK' | 'LIGHT') => phone().then(p => p?.SystemBars.setStyle({ style, bar: 'StatusBar' })).catch(() => {})
    void set('DARK')
    return () => { void set('LIGHT') }
  }, [])
  return null
}
