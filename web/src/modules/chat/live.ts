'use client'
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react'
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
// No connection yet a few seconds after opening: only then the page says so, not on every first load
let late = false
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
  const wait = setTimeout(() => { late = true; tell() }, 6000)
  const channel = supabase.channel('chat', { config: { private: true } })
    .on('broadcast', { event: 'changed' }, ({ payload }) => { soon(); listeners.forEach(f => f(payload as Ping)) })
  void supabase.realtime.setAuth().then(() => {
    if (gone) return
    channel.subscribe(status => {
      live = status === 'SUBSCRIBED'
      if (live && wasLive) { soon(); listeners.forEach(f => f('back')) }
      if (live) { wasLive = true; late = true }
      tell()
    })
  }).catch(() => { /* no live connection: checked every 20 seconds, below */ })
  const catchUp = () => { if (document.visibilityState === 'visible' && !live) { soon(); listeners.forEach(f => f('back')) } }
  const poll = setInterval(catchUp, 20_000)
  document.addEventListener('visibilitychange', catchUp)
  if (!home) soon()
  return () => {
    gone = true; live = false; late = false
    clearTimeout(wait)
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

/**
 * Who is typing in a topic. Each topic has its own channel, which the database opens only to the people in it; browsers send
 * on it who is typing and nothing is kept. Someone who stops sending is forgotten after five seconds.
 */
export function useTyping(topic: string, me: string): { ids: string[]; typed: () => void; done: () => void } {
  const [ids, setIds] = useState<string[]>([])
  const say = useRef<(on: boolean) => void>(() => {})
  const last = useRef(0)
  useEffect(() => {
    const supabase = createClient()
    const until = new Map<string, ReturnType<typeof setTimeout>>()
    const show = () => setIds([...until.keys()])
    const drop = (id: string) => { clearTimeout(until.get(id)); if (until.delete(id)) show() }
    let gone = false, joined = false
    const channel = supabase.channel(`chat:${topic}`, { config: { private: true, broadcast: { self: false } } })
      .on('broadcast', { event: 'typing' }, ({ payload }) => {
        const { id, on } = (payload ?? {}) as { id?: unknown; on?: unknown }
        if (typeof id !== 'string' || id === me) return
        if (!on) { drop(id); return }
        clearTimeout(until.get(id))
        until.set(id, setTimeout(() => drop(id), 5000))
        show()
      })
    void supabase.realtime.setAuth().then(() => { if (!gone) channel.subscribe(s => { joined = s === 'SUBSCRIBED' }) }).catch(() => {})
    say.current = on => { if (joined) void channel.send({ type: 'broadcast', event: 'typing', payload: { id: me, on } }) }
    return () => { gone = true; say.current = () => {}; until.forEach(clearTimeout); void supabase.removeChannel(channel) }
  }, [topic, me])
  const typed = useCallback(() => { if (Date.now() - last.current > 2500) { last.current = Date.now(); say.current(true) } }, [])
  const done = useCallback(() => { if (last.current) { last.current = 0; say.current(false) } }, [])
  return { ids, typed, done }
}

const watch = (f: () => void) => { watchers.add(f); return () => { watchers.delete(f) } }
export const useHome = (first: ChatHome | null = null) => useSyncExternalStore(watch, () => home ?? first, () => first)
export const useLive = () => useSyncExternalStore(watch, () => live || !late, () => true)
/** Messages waiting in topics that aren't quiet: mentions always count */
export const useChatUnread = () => useSyncExternalStore(watch,
  () => (home?.topics ?? []).reduce((n, t) => n + (t.notify === 'all' ? t.unread : t.mentions), 0), () => 0)
