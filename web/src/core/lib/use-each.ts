'use client'
import { useRef, useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'

type Work = () => PromiseLike<{ error: { message: string } | null }>
export type Busy = (key: string) => boolean
/** What went wrong with one row, or '' */
export type Failed = (key: string) => string
export type RunEach = (key: string, work: Work) => Promise<boolean>

/**
 * For a list where every row has its own button: each row saves, waits and fails by itself, and the others stay usable.
 * `key` is the row's id. One `busy` for a whole list greys out every button at once (Roux, 29 Dec 2026).
 * After a save the page follows the server, and the row stays busy until its new state is there; `refresh: false` when the
 * list keeps its own rows.
 */
export function useEach({ refresh = true }: { refresh?: boolean } = {}) {
  const router = useRouter()
  const [keys, setKeys] = useState<string[]>([])
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [, start] = useTransition()
  // A second tap before the button is drawn as busy
  const going = useRef(new Set<string>())

  const run: RunEach = async (key, work) => {
    if (going.current.has(key)) return false
    going.current.add(key)
    setKeys(k => [...k, key])
    setErrors(e => ({ ...e, [key]: '' }))
    let wrong = ''
    try { wrong = (await work()).error?.message ?? '' } catch (e) { wrong = e instanceof Error ? e.message : String(e) }
    going.current.delete(key)
    const free = () => setKeys(k => k.filter((x, i) => i !== k.indexOf(key)))
    if (wrong) {
      setErrors(e => ({ ...e, [key]: /failed to fetch|load failed|networkerror/i.test(wrong) ? 'That didn’t save. Check your connection and try again.' : wrong }))
      free()
    } else if (refresh) start(() => { router.refresh(); free() })
    else free()
    return !wrong
  }
  const busy: Busy = key => keys.includes(key)
  const error: Failed = key => errors[key] ?? ''
  return { run, busy, error, /** Anything still saving */ any: keys.length > 0 }
}
