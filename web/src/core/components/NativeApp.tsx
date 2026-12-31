'use client'
import { useCallback, useEffect, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { inApp, pathIn, phone, type AppNotification } from '@/core/lib/native'
import { keepPushMine, pushState, turnPushOn } from '@/modules/chat/push-client'
import { phoneTouch, pickPhoto, writing } from '@/core/lib/native-touch'
import { homeNow, useChatUnread } from '@/modules/chat/live'
import { moduleOn } from '@/core/lib/modules'
import BackLayer from './BackLayer'
import './native-app.css'

const LATER = 'portal:push-later'
/** Away this long, the app looks whether the portal was updated meanwhile: phones keep a page open for days */
const AWAY_MS = 30 * 60_000

/**
 * What the iPhone and Android app needs from the page it shows (mobile/README.md): notifications open their chat, links open
 * here, the back button, the number on the icon, sharing. Does nothing in a browser.
 */
export default function NativeApp({ signedIn }: { signedIn: boolean }) {
  const router = useRouter()
  const unread = useChatUnread()
  const [ask, setAsk] = useState(false)
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState<{ title: string; body: string; path: string | null } | null>(null)
  const [said, setSaid] = useState<'offline' | 'failed' | null>(null)
  const [photo, setPhoto] = useState<HTMLInputElement | null>(null)
  const [wrong, setWrong] = useState('')
  const signed = useRef(signedIn)
  useEffect(() => { signed.current = signedIn }, [signedIn])

  const go = useCallback((path: string | null) => {
    if (!path) return
    // The chat is open already: it follows the address, as with the back button
    if (window.location.pathname === '/chat' && path.startsWith('/chat?')) {
      window.history.pushState(null, '', path)
      window.dispatchEvent(new PopStateEvent('popstate'))
    } else if (/^\/(auth|api|stay|join)(\/|\?|$)/.test(path)) window.location.assign(path) // decided by the server
    else router.push(path)
  }, [router])

  useEffect(() => {
    if (!inApp()) return
    let gone = false
    const off: { remove: () => Promise<void> }[] = []
    let touch = () => {}
    // Back from a picture or a file that took the whole screen: the phone's side no longer hears this copy of the page
    const shown = (e: PageTransitionEvent) => { if (e.persisted) window.location.reload() }
    window.addEventListener('pageshow', shown)
    void phone().then(async p => {
      if (!p || gone) return
      void p.SplashScreen.hide().catch(() => {})
      touch = phoneTouch(p, { go, say: setSaid, photo: setPhoto })
      const on = async (x: Promise<{ remove: () => Promise<void> }>) => { try { const h = await x; if (gone) void h.remove(); else off.push(h) } catch { /* not in this version of the app */ } }
      const pathOf = (n: AppNotification) => pathIn((n.data as { url?: unknown } | undefined)?.url, window.location.origin)
      let left = 0
      await Promise.all([
        on(p.App.addListener('appUrlOpen', x => go(pathIn(x.url, window.location.origin)))),
        on(p.App.addListener('pause', () => { left = Date.now() })),
        on(p.App.addListener('resume', () => {
          if (left && Date.now() - left > AWAY_MS) void newer().then(yes => { if (yes && !writing()) window.location.reload() })
          left = 0
        })),
        on(p.Messaging.addListener('notificationActionPerformed', x => go(pathOf(x.notification)))),
        on(p.Messaging.addListener('notificationReceived', x => {
          const path = pathOf(x.notification)
          // Already looking at that chat: the message is on the screen
          if (path && window.location.pathname + window.location.search === path) return
          void p.Haptics.notification({ type: 'SUCCESS' }).catch(() => {})
          setNote({ title: x.notification.title ?? '', body: x.notification.body ?? '', path })
        })),
        on(p.Messaging.addListener('tokenReceived', x => { if (signed.current) void keepPushMine(x.token).catch(() => {}) })),
        ...(p.platform === 'android' ? [on(p.App.addListener('backButton', x => { if (x.canGoBack) window.history.back(); else void p.App.minimizeApp() }))] : []),
      ])
      // Android's web view can't share, an iPhone's can't vibrate
      if (typeof navigator.share !== 'function') {
        Object.defineProperty(navigator, 'share', { configurable: true, value: async (d: ShareData) => { await p.Share.share({ title: d.title, text: d.text, url: d.url }) } })
      }
      if (typeof navigator.vibrate !== 'function') {
        Object.defineProperty(navigator, 'vibrate', { configurable: true, value: () => { void p.Haptics.impact({ style: 'LIGHT' }); return true } })
      }
    })
    return () => { gone = true; touch(); window.removeEventListener('pageshow', shown); off.forEach(h => void h.remove()) }
  }, [go])

  // Signed in: this device's notifications are this person's, in a browser too; in the app, the first time, offer them
  useEffect(() => {
    if (!signedIn || !moduleOn('chat')) return
    let gone = false
    const t = setTimeout(() => {
      void pushState().then(async s => {
        if (s === 'on') await keepPushMine()
        else if (inApp() && s === 'off' && !gone && !later()) setAsk(true)
      }).catch(() => {})
    }, 2500)
    return () => { gone = true; clearTimeout(t) }
  }, [signedIn])

  // The number on the icon follows what's unread, and goes when you sign out
  useEffect(() => {
    if (!inApp() || (signedIn && !homeNow())) return
    void phone().then(async p => {
      if (!p) return
      // The badge asks for the phone's permission by itself, before anyone was told why: only once it's given
      if ((await p.Messaging.checkPermissions()).receive !== 'granted') return
      void p.Badge.set({ count: signedIn ? unread : 0 }).catch(() => {})
      if (!signedIn || !unread) { void p.Messaging.removeAllDeliveredNotifications().catch(() => {}); return }
      // What was read goes from the phone's list, the rest stays
      const read = new Set((homeNow()?.topics ?? []).filter(t => !t.unread).map(t => `/chat?t=${t.slug}`))
      const { notifications } = await p.Messaging.getDeliveredNotifications()
      const done = notifications.filter(n => read.has(String((n.data as { url?: unknown } | undefined)?.url)))
      if (done.length) await p.Messaging.removeDeliveredNotifications({ notifications: done })
    }).catch(() => {})
  }, [unread, signedIn])

  useEffect(() => {
    if (!note) return
    const t = setTimeout(() => setNote(null), 6000)
    return () => clearTimeout(t)
  }, [note])

  useEffect(() => {
    if (!said) return
    const t = setTimeout(() => setSaid(null), 4000)
    return () => clearTimeout(t)
  }, [said])

  const pick = (camera: boolean) => {
    setPhoto(null)
    if (photo) pickPhoto(photo, camera)
  }
  const close = () => { setAsk(false); try { localStorage.setItem(LATER, '1') } catch { /* asked again next time */ } }
  const turnOn = async () => {
    setBusy(true); setWrong('')
    try { await turnPushOn(); close() } catch { setWrong('That didn’t work. Try again in a minute.') }
    setBusy(false)
  }

  return <>
    {note && <button type="button" className="app-note" translate="no" onClick={() => { go(note.path); setNote(null) }}><b>{note.title}</b><span>{note.body}</span></button>}
    {said && <p className="app-note app-note--said" role="status">{said === 'offline' ? 'No connection. Try again when you’re back online.' : 'That file didn’t open. Try again in a minute.'}</p>}
    {photo && <div className="app-sheet" onClick={() => setPhoto(null)}>
      <BackLayer onBack={() => setPhoto(null)} />
      <div role="dialog" aria-label="Add a photo" onClick={e => e.stopPropagation()}>
        <button type="button" onClick={() => pick(true)}>Take a photo</button>
        <button type="button" onClick={() => pick(false)}>{/pdf/.test(photo.accept) ? 'Choose a photo or file' : 'Choose a photo'}</button>
        <button type="button" onClick={() => setPhoto(null)}>Cancel</button>
      </div>
    </div>}
    {ask && signedIn && <div className="app-ask" role="dialog" aria-labelledby="app-ask-title">
      <b id="app-ask-title">Hear when someone writes to you?</b>
      <p>Your phone tells you about new messages, also when the app is closed. You choose which chats.</p>
      {wrong && <p role="alert">{wrong}</p>}
      <div>
        <button type="button" className="app-ask__no" onClick={close}>Not now</button>
        <button type="button" className="app-ask__yes" onClick={() => void turnOn()} disabled={busy}>{busy ? 'One moment…' : 'Turn on'}</button>
      </div>
    </div>}
  </>
}

const later = () => { try { return localStorage.getItem(LATER) === '1' } catch { return false } }

async function newer(): Promise<boolean> {
  try {
    const { sha } = await (await fetch('/api/version', { cache: 'no-store' })).json() as { sha: string | null }
    return !!sha && !!process.env.NEXT_PUBLIC_GIT_SHA && sha !== process.env.NEXT_PUBLIC_GIT_SHA
  } catch { return false }
}
