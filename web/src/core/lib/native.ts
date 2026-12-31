'use client'
/**
 * The portal inside the iPhone and Android app (mobile/). The app shows these same pages and says so in its user agent;
 * the phone's own parts (notifications, sharing, the app's badge) are reached through here. In a browser nothing of this is
 * downloaded.
 */
export const inApp = (): boolean => typeof navigator !== 'undefined' && /\bPortalApp\//.test(navigator.userAgent)

type Off = { remove: () => Promise<void> }
type Receive = { receive: 'granted' | 'denied' | 'prompt' | 'prompt-with-rationale' }
export interface AppNotification { title?: string; body?: string; data?: unknown }

export interface Phone {
  App: {
    addListener(e: 'appUrlOpen', f: (x: { url: string }) => void): Promise<Off>
    addListener(e: 'backButton', f: (x: { canGoBack: boolean }) => void): Promise<Off>
    addListener(e: 'resume' | 'pause', f: () => void): Promise<Off>
    minimizeApp(): Promise<void>
  }
  Messaging: {
    checkPermissions(): Promise<Receive>
    requestPermissions(): Promise<Receive>
    getToken(): Promise<{ token: string }>
    deleteToken(): Promise<void>
    removeAllDeliveredNotifications(): Promise<void>
    getDeliveredNotifications(): Promise<{ notifications: AppNotification[] }>
    removeDeliveredNotifications(o: { notifications: AppNotification[] }): Promise<void>
    addListener(e: 'tokenReceived', f: (x: { token: string }) => void): Promise<Off>
    addListener(e: 'notificationReceived', f: (x: { notification: AppNotification }) => void): Promise<Off>
    addListener(e: 'notificationActionPerformed', f: (x: { notification: AppNotification }) => void): Promise<Off>
  }
  Badge: { set(o: { count: number }): Promise<void> }
  Share: { share(o: { title?: string; text?: string; url?: string; files?: string[] }): Promise<unknown> }
  Filesystem: { writeFile(o: { path: string; data: string; directory: 'CACHE' }): Promise<{ uri: string }> }
  Keyboard: { setAccessoryBarVisible(o: { isVisible: boolean }): Promise<void> }
  SplashScreen: { hide(): Promise<void> }
  /** 'DARK' is a dark page, so a light clock */
  SystemBars: { setStyle(o: { style: 'DARK' | 'LIGHT'; bar: 'StatusBar' }): Promise<void> }
  Haptics: { vibrate(o: { duration: number }): Promise<void>; impact(o: { style: 'LIGHT' }): Promise<void>; notification(o: { type: 'SUCCESS' }): Promise<void> }
  platform: 'ios' | 'android'
}

let loading: Promise<Phone | null> | null = null

/** The phone's parts; null in a browser */
export function phone(): Promise<Phone | null> {
  if (!inApp()) return Promise.resolve(null)
  return (loading ??= import('@capacitor/core').then(({ Capacitor, registerPlugin }): Phone | null => {
    const platform = Capacitor.getPlatform()
    if (platform !== 'ios' && platform !== 'android') return null
    return {
      platform,
      App: registerPlugin<Phone['App']>('App'), Messaging: registerPlugin<Phone['Messaging']>('FirebaseMessaging'),
      Badge: registerPlugin<Phone['Badge']>('Badge'), Share: registerPlugin<Phone['Share']>('Share'),
      Haptics: registerPlugin<Phone['Haptics']>('Haptics'), Filesystem: registerPlugin<Phone['Filesystem']>('Filesystem'),
      Keyboard: registerPlugin<Phone['Keyboard']>('Keyboard'), SplashScreen: registerPlugin<Phone['SplashScreen']>('SplashScreen'),
      SystemBars: registerPlugin<Phone['SystemBars']>('SystemBars'),
    }
  }).catch(() => { loading = null; return null }))
}

/** The page of the portal an address means; null when it's somewhere else */
export function pathIn(url: unknown, origin: string): string | null {
  if (typeof url !== 'string' || !url) return null
  try {
    const u = new URL(url, origin)
    return u.origin === origin ? u.pathname + u.search + u.hash : null
  } catch { return null }
}
