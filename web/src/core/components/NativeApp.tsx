'use client'
import { useCallback, useEffect, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { inApp, pathIn, phone, type AppNotification } from '@/core/lib/native'
import { keepPushMine, pushState, turnPushOn } from '@/modules/chat/push-client'
import { homeNow, useChatUnread } from '@/modules/chat/live'
import { moduleOn } from '@/core/lib/modules'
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
    document.documentElement.dataset.app = ''
    let gone = false
    const off: { remove: () => Promise<void> }[] = []
    void phone().then(async p => {
      if (!p || gone) return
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
    return () => { gone = true; off.forEach(h => void h.remove()) }
  }, [go])

  // Signed in: this phone's notifications are this person's; the first time, offer them
  useEffect(() => {
    if (!signedIn || !inApp() || !moduleOn('chat')) return
    let gone = false
    const t = setTimeout(() => {
      void pushState().then(async s => {
        if (s === 'on') await keepPushMine()
        else if (s === 'off' && !gone && !later()) setAsk(true)
      }).catch(() => {})
    }, 2500)
    return () => { gone = true; clearTimeout(t) }
  }, [signedIn])

  // The number on the icon follows what's unread, and goes when you sign out
  useEffect(() => {
    if (!inApp() || (signedIn && !homeNow())) return
    void phone().then(p => {
      if (!p) return
      void p.Badge.set({ count: signedIn ? unread : 0 }).catch(() => {})
      if (!signedIn || !unread) void p.Messaging.removeAllDeliveredNotifications().catch(() => {})
    })
  }, [unread, signedIn])

  useEffect(() => {
    if (!note) return
    const t = setTimeout(() => setNote(null), 6000)
    return () => clearTimeout(t)
  }, [note])

  const close = () => { setAsk(false); try { localStorage.setItem(LATER, '1') } catch { /* asked again next time */ } }
  const turnOn = async () => {
    setBusy(true)
    try { await turnPushOn() } catch { /* the chat's bell says what's wrong */ }
    setBusy(false); close()
  }

  return <>
    {note && <button type="button" className="app-note" translate="no" onClick={() => { go(note.path); setNote(null) }}><b>{note.title}</b><span>{note.body}</span></button>}
    {ask && signedIn && <div className="app-ask" role="dialog" aria-labelledby="app-ask-title">
      <b id="app-ask-title">Hear when someone writes to you?</b>
      <p>Your phone tells you about new messages, also when the app is closed. You choose which chats.</p>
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

/** Something typed and not sent: never thrown away by a reload */
const writing = () => [...document.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>('textarea, input:not([type]), input[type=text], input[type=email]')]
  .some(f => f.value !== f.defaultValue && f.offsetParent !== null) || !!document.querySelector('[role=dialog]')
