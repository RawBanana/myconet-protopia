'use client'
import type { Phone } from './native'

/**
 * How the page behaves under a thumb inside the app (NativeApp.tsx turns it on): vibration, links and files that would leave the
 * app, no way into nothing without a connection, the keyboard, and where you were on a page. Plain listeners on the whole
 * page, so no component needs to know. Returns what takes it all away again.
 */
export function phoneTouch(p: Phone, on: { go: (path: string) => void; say: (what: 'offline' | 'failed') => void; photo: (input: HTMLInputElement) => void }): () => void {
  const stop = new AbortController()
  const { signal } = stop
  const listen = <K extends keyof WindowEventMap>(type: K | string, f: (e: WindowEventMap[K]) => void, capture = false) =>
    window.addEventListener(type, f as EventListener, { signal, capture, passive: false })

  // --- Links and files
  const FILE = /\.(pdf|png|jpe?g|webp|csv|zip|docx?|xlsx?|pptx?|mp4|mp3|m4a|ics|gpx|txt|md)$/i
  const share = async (href: string, name: string) => {
    try {
      const r = await fetch(href)
      if (!r.ok) throw new Error(String(r.status))
      const said = /filename="?([^";]+)/i.exec(r.headers.get('content-disposition') ?? '')?.[1]
      const data = await base64(await r.blob())
      const { uri } = await p.Filesystem.writeFile({ path: (name || said || 'file').replace(/[^\p{L}\p{N}._ -]+/gu, '-'), data, directory: 'CACHE' })
      // Closing the share sheet without choosing is an answer, not an error
      await p.Share.share({ files: [uri] }).catch(() => {})
    } catch { on.say('failed') }
  }
  /** True when the app takes this link over */
  const take = (a: HTMLAnchorElement): boolean => {
    if (a.protocol === 'blob:' || a.protocol === 'data:') { void share(a.href, a.download); return true }
    if (a.origin !== window.location.origin) return false
    const file = a.hasAttribute('download') || FILE.test(a.pathname)
    if (file || (a.target === '_blank' && a.pathname.startsWith('/api/'))) { void share(a.href, a.download || a.pathname.split('/').pop()!); return true }
    if (a.target === '_blank') { on.go(a.pathname + a.search + a.hash); return true }
    return false
  }
  listen('click', (e: MouseEvent) => {
    const a = (e.target as Element | null)?.closest?.('a[href]') as HTMLAnchorElement | null
    if (!a || e.defaultPrevented) return
    if (a.origin === window.location.origin && a.protocol.startsWith('http') && !navigator.onLine && !a.getAttribute('href')!.startsWith('#')) {
      e.preventDefault(); e.stopPropagation(); on.say('offline'); return
    }
    if (take(a)) e.preventDefault()
  }, true)
  // A link made only to be clicked by code (an export) never reaches the listener above
  const click = HTMLAnchorElement.prototype.click
  HTMLAnchorElement.prototype.click = function () { if (this.isConnected || !take(this)) click.call(this) }
  // A new window would be another browser: our own pages stay here, the phone opens the rest
  const openWindow = window.open
  window.open = (url?: string | URL) => {
    const u = url ? new URL(url, window.location.href) : null
    if (u) { if (u.origin === window.location.origin) on.go(u.pathname + u.search + u.hash); else window.location.assign(u) }
    return null
  }

  // --- Android offers only the gallery for a picture: ask for the camera or the gallery ourselves
  if (p.platform === 'android') listen('click', (e: MouseEvent) => {
    const i = e.target as HTMLInputElement | null
    if (i?.tagName !== 'INPUT' || i.type !== 'file' || !/image/.test(i.accept) || i.dataset.asked !== undefined) return
    e.preventDefault(); e.stopPropagation(); on.photo(i)
  }, true)

  // --- Vibration: a light tick for what switches or sends, as the phone's own buttons do
  const TICK = '.v4-tab, .chat-send, .chat-reacts button, .chat-menu__reacts button, .chat-bubble, [role=switch], [role=tab], [aria-pressed], .app-ask button, summary'
  listen('click', (e: MouseEvent) => {
    const t = e.target as Element | null
    if (t?.closest?.(TICK) || (t instanceof HTMLInputElement && /checkbox|radio/.test(t.type))) void p.Haptics.impact({ style: 'LIGHT' }).catch(() => {})
  }, true)

  // --- The keyboard: the bars make room (native-app.css), and the field you're in stays in sight
  const html = document.documentElement
  listen('keyboardWillShow', () => { html.dataset.keyboard = '' })
  listen('keyboardWillHide', () => { delete html.dataset.keyboard })
  listen('keyboardDidShow', () => { html.dataset.keyboard = ''; inSight(document.activeElement) })
  // On an iPhone the page shrinks only after that: look again
  listen('resize', () => { if (html.dataset.keyboard !== undefined) inSight(document.activeElement) })
  listen('keyboardDidHide', () => { delete html.dataset.keyboard })
  // The bar with Done above an iPhone's keyboard: in forms, not where you chat. The app starts without it, and a change made
  // once a field is in use comes too late for that keyboard, so it's there from the start and again after a chat
  if (p.platform === 'ios') {
    const bar = (isVisible: boolean) => { void p.Keyboard.setAccessoryBarVisible({ isVisible }).catch(() => {}) }
    const chat = (e: Event) => !!(e.target as Element | null)?.closest?.('.chat-compose')
    bar(true)
    listen('pointerdown', (e: PointerEvent) => { if (chat(e)) bar(false) }, true)
    listen('focusin', (e: FocusEvent) => bar(!chat(e)), true)
    listen('focusout', () => bar(true), true)
  }
  // Pulling the messages down puts the keyboard away
  let y = 0
  listen('touchstart', (e: TouchEvent) => { y = e.touches[0]?.clientY ?? 0 })
  listen('touchmove', (e: TouchEvent) => {
    if (html.dataset.keyboard !== undefined && (e.touches[0]?.clientY ?? 0) - y > 40 && (e.target as Element | null)?.closest?.('.chat-scroll')) (document.activeElement as HTMLElement | null)?.blur()
  })

  // --- Where you were on a page, for when you come back to it. The page scrolls inside <main>, which the browser forgets
  const tops = new Map<string, number>()
  const main = () => document.querySelector<HTMLElement>('main.v4-main')
  let back = 0
  listen('scroll', (e: Event) => { if (e.target === main() && !back) tops.set(window.location.href, main()!.scrollTop) }, true)
  listen('popstate', () => {
    const top = tops.get(window.location.href)
    if (!top) return
    const until = Date.now() + 2000
    cancelAnimationFrame(back)
    const again = () => {
      const m = main()
      if (m && m.scrollHeight - m.clientHeight >= top) { m.scrollTop = top; if (Date.now() > until - 1700) { back = 0; return } }
      back = Date.now() < until ? requestAnimationFrame(again) : 0
    }
    back = requestAnimationFrame(again)
  })
  listen('touchstart', () => { cancelAnimationFrame(back); back = 0 })
  // A tap on the clock (iPhone; SceneDelegate.swift sends it)
  listen('statusTap', () => { main()?.scrollTo({ top: 0, behavior: 'smooth' }); window.scrollTo({ top: 0, behavior: 'smooth' }) })

  return () => {
    stop.abort()
    cancelAnimationFrame(back)
    HTMLAnchorElement.prototype.click = click
    window.open = openWindow
  }
}

// The field, and its form's button too when both fit above the keyboard
function inSight(field: Element | null) {
  const button = (field as HTMLInputElement | null)?.form?.querySelector('button[type=submit], button:not([type])')
  if (button && field!.tagName === 'INPUT') {
    const all = button.getBoundingClientRect().bottom - field!.getBoundingClientRect().top
    if (all > 0 && all < window.innerHeight - 120) button.scrollIntoView({ block: 'end' })
  }
  field?.scrollIntoView({ block: 'nearest' })
}

const base64 = (b: Blob) => new Promise<string>((ok, no) => {
  const r = new FileReader()
  r.onload = () => ok(String(r.result).split(',')[1] ?? '')
  r.onerror = () => no(r.error)
  r.readAsDataURL(b)
})

// Fields someone typed in. React keeps a field's default the same as its value, so comparing the two says nothing
const typed = new WeakSet<Element>()
if (typeof document !== 'undefined') document.addEventListener('input', e => { if (e.target instanceof Element) typed.add(e.target) }, true)
/** Something typed and not sent: never thrown away by a reload */
export const writing = () => [...document.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>('textarea, input')]
  .some(f => typed.has(f) && f.value !== '' && f.offsetParent !== null) || !!document.querySelector('[role=dialog]')

/** Opens a photo field again after its question, straight into the camera or the gallery */
export function pickPhoto(i: HTMLInputElement, camera: boolean) {
  if (camera) i.setAttribute('capture', 'environment')
  i.dataset.asked = ''
  i.click()
  delete i.dataset.asked
  i.removeAttribute('capture')
}
