'use client'

import { useEffect } from 'react'
import { countedAddress, countedReferrer, saidYes } from '../lib/visit-count'

type Counting = Window & { dataLayer?: unknown[]; gtag?: (...args: unknown[]) => void } & Record<`ga-disable-${string}`, boolean>

/** A booking request was sent. Does nothing when this visit isn't counted */
export function countRequest(kind: 'stay' | 'apprentice') {
  (window as unknown as Counting).gtag?.('event', 'booking_request_sent', { kind })
}

/** Counts this visit in Google Analytics, only for someone who said yes on the website (lib/visit-count.ts) */
export function VisitCount({ id }: { id: string }) {
  useEffect(() => {
    if (!id) return
    const w = window as unknown as Counting
    if (!w.gtag && !saidYes(location.search, document.cookie)) return
    w[`ga-disable-${id}`] = false
    const page = { page_location: countedAddress(location.href), page_title: document.title, page_referrer: countedReferrer(document.referrer) }
    if (w.gtag) {
      w.gtag('set', page)
      w.gtag('event', 'page_view')
    } else {
      w.dataLayer = w.dataLayer ?? []
      // Google's tag reads the arguments object itself, not an array
      // eslint-disable-next-line prefer-rest-params
      w.gtag = function gtag() { w.dataLayer!.push(arguments) }
      w.gtag('consent', 'default', { analytics_storage: 'granted', ad_storage: 'denied', ad_user_data: 'denied', ad_personalization: 'denied' })
      w.gtag('js', new Date())
      w.gtag('set', 'linker', { accept_incoming: true })
      w.gtag('config', id, { ...page, allow_google_signals: false, allow_ad_personalization_signals: false })
      const s = document.createElement('script')
      s.async = true
      s.src = `https://www.googletagmanager.com/gtag/js?id=${id}`
      document.head.append(s)
    }
    // The tag stays in memory when someone moves on inside the portal: the rest of the portal is never counted
    return () => { w[`ga-disable-${id}`] = true }
  }, [id])
  return null
}
