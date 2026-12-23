'use client'
import { useState, type Dispatch, type SetStateAction } from 'react'

/**
 * State that starts from what the server sent and takes the server's newer rows when they arrive (`router.refresh()`,
 * LiveRefresh). Plain `useState(initial)` keeps the first rows for as long as the page is open, so other people's changes
 * never show. For rows, not for what someone is typing.
 */
export function useServerState<T>(fromServer: T): [T, Dispatch<SetStateAction<T>>] {
  const [value, setValue] = useState(fromServer)
  const [seen, setSeen] = useState(fromServer)
  if (!same(seen, fromServer)) { setSeen(fromServer); setValue(fromServer) }
  return [value, setValue]
}

/** A missing prop's default (`= []`, `= {}`) is a new, empty value on every render: not newer rows */
function same(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object' || Array.isArray(a) !== Array.isArray(b)) return false
  return Object.keys(a).length === 0 && Object.keys(b).length === 0
}
