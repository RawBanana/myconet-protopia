'use client'
import { chatDb } from './live'
import { inApp, phone } from '@/core/lib/native'

/** Notifications on this phone or computer, also with the portal closed: public/sw.js shows them, or the phone itself in the app */
export type PushState = 'on' | 'off' | 'blocked' | 'unsupported' | 'install'

const isIOS = () => /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
const installed = () => window.matchMedia('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true

const APP = 'fcm:'
/** Turned on in the app on this phone. The phone's permission alone doesn't say it: someone may have turned them off here */
const ON = 'portal:app-push'
const kept = () => { try { return localStorage.getItem(ON) } catch { return null } }
const keep = (token: string | null) => { try { if (token) localStorage.setItem(ON, token); else localStorage.removeItem(ON) } catch { /* asked again next time */ } }

async function saveApp(token: string): Promise<void> {
  const before = kept()
  const { error } = await chatDb().rpc('chat_push_app_on', { p_token: token })
  if (error) throw new Error(error.message)
  // The phone was given a new address: the old one is no longer ours
  if (before && before !== token && before !== 'again') await chatDb().rpc('chat_push_off', { p_endpoint: APP + before })
  keep(token)
}

export async function pushState(): Promise<PushState> {
  if (inApp()) {
    const p = await phone()
    if (!p) return 'unsupported'
    const { receive } = await p.Messaging.checkPermissions()
    return receive === 'denied' ? 'blocked' : receive === 'granted' && kept() ? 'on' : 'off'
  }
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
  if (inApp()) {
    const p = await phone()
    if (!p) return 'unsupported'
    const { receive } = await p.Messaging.requestPermissions()
    if (receive !== 'granted') return receive === 'denied' ? 'blocked' : 'off'
    await saveApp((await p.Messaging.getToken()).token)
    return 'on'
  }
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
  if (inApp()) {
    const token = kept()
    if (token) await chatDb().rpc('chat_push_off', { p_endpoint: APP + token })
    keep(null)
    await (await phone())?.Messaging.deleteToken().catch(() => {})
    return 'off'
  }
  const sub = await (await navigator.serviceWorker.getRegistration('/'))?.pushManager.getSubscription()
  if (sub) {
    await chatDb().rpc('chat_push_off', { p_endpoint: sub.endpoint })
    await sub.unsubscribe()
  }
  return 'off'
}

/** Someone else signed in on this device: its notifications are theirs from now on. In the app also after the phone was
 *  given a new address (`token`) */
export async function keepPushMine(token?: string): Promise<void> {
  if (await pushState() !== 'on') return
  if (inApp()) { const t = token ?? (await (await phone())?.Messaging.getToken())?.token; if (t) await saveApp(t); return }
  const sub = await (await navigator.serviceWorker.getRegistration('/'))?.pushManager.getSubscription()
  if (sub) await save(sub)
}

/** Signing out: nobody's messages show on this device any more. Whoever signs in next gets their own again (keepPushMine) */
export async function pausePush(): Promise<void> {
  const endpoint = inApp() ? kept() && APP + kept()
    : (await (await navigator.serviceWorker?.getRegistration('/'))?.pushManager?.getSubscription())?.endpoint
  if (!endpoint) return
  // Said here first, in case the portal can't be reached: the phone gives up this address, and asks for a new one at the next sign-in
  if (inApp() && !navigator.onLine) { keep('again'); await (await phone())?.Messaging.deleteToken(); return }
  const { error } = await chatDb().rpc('chat_push_off', { p_endpoint: endpoint })
  if (error && inApp()) { keep('again'); await (await phone())?.Messaging.deleteToken() }
}
