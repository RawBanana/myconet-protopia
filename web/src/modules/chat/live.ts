'use client'
import { useEffect, useSyncExternalStore } from 'react'
import type { SupabaseClient } from '@supabase/supabase-js'
import { createClient } from '@/core/lib/supabase/client'
import type { ChatHome } from './lib'

/**
 * The chat's one live connection and its topics with their unread counts, shared by the menu and the page. The database says
 * on the private channel "chat" that a message changed (its number and topic, nothing else); the topics are then read again
 * with the person's own session, and the open page asks for that message.
 */
export type Ping = { topic: string; message: number | null }

let home: ChatHome | null = null
let live = false
let users = 0
let stop: (() => void) | null = null
const watchers = new Set<() => void>()
const listeners = new Set<(p: Ping | 'back') => void>()
const tell = () => watchers.forEach(f => f())

export const chatDb = () => createClient() as unknown as SupabaseClient

/** The topics as last read; null before the first time */
export const homeNow = () => home

export function setHome(next: ChatHome) { home = next; tell() }

let asking = 0
export async function refreshHome(): Promise<void> {
  const mine = ++asking
  const { data, error } = await chatDb().rpc('chat_home')
  if (!error && data && mine === asking) setHome(data as ChatHome)
}
let timer: ReturnType<typeof setTimeout> | null = null
const soon = () => { timer ??= setTimeout(() => { timer = null; void refreshHome() }, 250) }

function start(): () => void {
  const supabase = createClient()
  let gone = false, wasLive = false
  const channel = supabase.channel('chat', { config: { private: true } })
    .on('broadcast', { event: 'changed' }, ({ payload }) => { soon(); listeners.forEach(f => f(payload as Ping)) })
  void supabase.realtime.setAuth().then(() => {
    if (gone) return
    channel.subscribe(status => {
      live = status === 'SUBSCRIBED'
      if (live && wasLive) { soon(); listeners.forEach(f => f('back')) }
      if (live) wasLive = true
      tell()
    })
  }).catch(() => { /* no live connection: checked every 20 seconds, below */ })
  const catchUp = () => { if (document.visibilityState === 'visible' && !live) { soon(); listeners.forEach(f => f('back')) } }
  const poll = setInterval(catchUp, 20_000)
  document.addEventListener('visibilitychange', catchUp)
  if (!home) soon()
  return () => {
    gone = true; live = false
    if (timer) { clearTimeout(timer); timer = null }
    clearInterval(poll)
    document.removeEventListener('visibilitychange', catchUp)
    void supabase.removeChannel(channel)
  }
}

/** Keeps the connection open while the portal is (AppShell) */
export function ChatLive() {
  useEffect(() => {
    if (users++ === 0) stop = start()
    return () => { if (--users === 0) { stop?.(); stop = null; home = null } }
  }, [])
  return null
}

export function onPing(f: (p: Ping | 'back') => void): () => void { listeners.add(f); return () => { listeners.delete(f) } }

const watch = (f: () => void) => { watchers.add(f); return () => { watchers.delete(f) } }
export const useHome = (first: ChatHome | null = null) => useSyncExternalStore(watch, () => home ?? first, () => first)
export const useLive = () => useSyncExternalStore(watch, () => live, () => true)
/** Messages waiting in topics that aren't quiet: mentions always count */
export const useChatUnread = () => useSyncExternalStore(watch,
  () => (home?.topics ?? []).reduce((n, t) => n + (t.notify === 'all' ? t.unread : t.mentions), 0), () => 0)
