import { useCallback, useSyncExternalStore } from 'react'

/**
 * A small choice this browser remembers (which sections are folded, how wide the side panel is). The server and the
 * first paint use `fallback`; without localStorage it lasts until the page is closed.
 */
const memory = new Map<string, string>()
const listeners = new Set<() => void>()

function read(key: string): string | null {
  if (memory.has(key)) return memory.get(key)!
  try { return window.localStorage.getItem(key) } catch { return null }
}
function subscribe(fn: () => void) {
  listeners.add(fn)
  return () => { listeners.delete(fn) }
}

export function useKept(key: string, fallback: string): [string, (v: string) => void] {
  const value = useSyncExternalStore(subscribe, () => read(key) ?? fallback, () => fallback)
  const set = useCallback((v: string) => {
    memory.set(key, v)
    try { window.localStorage.setItem(key, v) } catch { /* kept for this visit only */ }
    listeners.forEach(fn => fn())
  }, [key])
  return [value, set]
}
