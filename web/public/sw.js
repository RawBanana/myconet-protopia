// Shows the chat's notifications, also with the portal closed. It keeps no copies of pages and answers no requests,
// so it can never show an old page.
self.addEventListener('install', () => self.skipWaiting())
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()))

self.addEventListener('push', e => {
  let m = {}
  try { m = e.data.json() } catch { /* shown without its words */ }
  const url = m.url || '/chat'
  e.waitUntil((async () => {
    const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
    // The number on the icon, where the portal is installed as an app
    if (typeof m.badge === 'number') await (m.badge ? self.navigator.setAppBadge?.(m.badge) : self.navigator.clearAppBadge?.())?.catch?.(() => {})
    // Already looking at that topic: the message is on the screen
    if (windows.some(w => w.focused && w.url.startsWith(self.location.origin + url))) return
    await self.registration.showNotification(m.title || 'New message', {
      body: m.body || '', tag: m.tag || 'chat', renotify: true, icon: '/app/icon-192.png', badge: '/app/badge-96.png', data: { url },
    })
  })())
})

self.addEventListener('notificationclick', e => {
  e.notification.close()
  const url = new URL(e.notification.data?.url || '/chat', self.location.origin)
  if (url.origin !== self.location.origin) return
  e.waitUntil((async () => {
    const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
    const open = windows.find(w => new URL(w.url).pathname === '/chat') || windows[0]
    if (!open) return self.clients.openWindow(url.href)
    await open.focus()
    // The page opens the topic itself; a page that isn't the chat goes there
    if (new URL(open.url).pathname === '/chat') open.postMessage({ chat: url.searchParams.get('t') })
    else await open.navigate(url.href).catch(() => self.clients.openWindow(url.href))
  })())
})
