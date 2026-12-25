'use client'

import { useEffect, useRef } from 'react'

/** Inside a row of tabs that scrolls sideways on a phone: brings the tab you're on into view, so it's never cut off */
export function ActiveInView() {
  const ref = useRef<HTMLSpanElement>(null)
  useEffect(() => {
    const row = ref.current?.parentElement
    const on = row?.querySelector<HTMLElement>('.on')
    if (!row || !on || row.scrollWidth <= row.clientWidth) return
    // Only the row moves, never the page
    row.scrollLeft += on.getBoundingClientRect().left + on.offsetWidth / 2 - (row.getBoundingClientRect().left + row.clientWidth / 2)
  }, [])
  return <span ref={ref} hidden />
}
