'use client'
import { chatDb } from './live'

/** Notifications on this phone or computer, also with the portal closed (public/sw.js shows them) */
export type PushState = 'on' | 'off' | 'blocked' | 'unsupported' | 'install'

const isIOS = () => /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
const installed = () => window.matchMedia('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true

export async function pushState(): Promise<PushState> {
  // iPhones only allow it once the portal is on the Home Screen
  if (isIOS() && !installed()) return 'install'
  if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) return 'unsupported'
  if (Notification.permission === 'denied') return 'blocked'
  const sub = await (await navigator.serviceWorker.getRegistration('/'))?.pushManager.getSubscription()
  return sub && Notification.permission === 'granted' ? 'on' : 'off'
}

async function save(sub: PushSubscription): Promise<void> {
  const j = sub.toJSON()
  const { error } = await chatDb().rpc('chat_push_on', { p_endpoint: sub.endpoint, p_p256dh: j.keys?.p256dh, p_auth: j.keys?.auth })
  if (error) throw new Error(error.message)
}

export async function turnPushOn(): Promise<PushState> {
  const allowed = await Notification.requestPermission()
  if (allowed !== 'granted') return allowed === 'denied' ? 'blocked' : 'off'
  await navigator.serviceWorker.register('/sw.js', { scope: '/' })
  const reg = await navigator.serviceWorker.ready
  const res = await fetch('/api/chat/push')
  const got = await res.json() as { key?: string; error?: string }
  if (!res.ok || !got.key) throw new Error(got.error ?? 'Notifications couldn’t be turned on.')
  const raw = atob(got.key.replace(/-/g, '+').replace(/_/g, '/'))
  const key = Uint8Array.from(raw, c => c.charCodeAt(0))
  await (await reg.pushManager.getSubscription())?.unsubscribe()
  await save(await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key }))
  return 'on'
}

export async function turnPushOff(): Promise<PushState> {
  const sub = await (await navigator.serviceWorker.getRegistration('/'))?.pushManager.getSubscription()
  if (sub) {
    await chatDb().rpc('chat_push_off', { p_endpoint: sub.endpoint })
    await sub.unsubscribe()
  }
  return 'off'
}

/** Someone else signed in on this device: its notifications are theirs from now on */
export async function keepPushMine(): Promise<void> {
  if (await pushState() !== 'on') return
  const sub = await (await navigator.serviceWorker.getRegistration('/'))?.pushManager.getSubscription()
  if (sub) await save(sub)
}
