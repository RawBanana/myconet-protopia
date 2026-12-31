import type { CapacitorConfig } from '@capacitor/cli'

/**
 * The Protopia app: the live portal inside a real iPhone and Android app, with the phone's own notifications, sharing
 * and links. The pages come from the portal, so what is released there is in the app at once; only a change in this
 * folder needs a new version in the stores. PORTAL_URL=http://localhost:3000 tries it against a local portal.
 */
const portal = process.env.PORTAL_URL ?? 'https://portal.protopia.community'

const config: CapacitorConfig = {
  // Never change it: both stores know the app by this name
  appId: 'community.protopia.portal',
  appName: 'Protopia',
  webDir: 'www',
  // The portal tells the app from a browser by this (web/src/core/lib/native.ts)
  appendUserAgent: 'PortalApp/1',
  // The portal's own page colour, so nothing flashes or shows at the edges
  backgroundColor: '#f1f4fc',
  server: {
    url: portal,
    cleartext: portal.startsWith('http://'),
    // Shown when the portal can't be reached
    errorPath: 'offline.html',
  },
  // The page fills the screen and keeps clear of the camera and the home bar itself (web/src/core/components/native-app.css)
  ios: { contentInset: 'never', scheme: 'Protopia', allowsLinkPreview: false },
  plugins: {
    // The portal takes it away once it's there (NativeApp.tsx); this is only how long it waits for that
    SplashScreen: { launchAutoHide: true, launchShowDuration: 6000, backgroundColor: '#f1f4fc', showSpinner: false },
    // The portal is light in dark mode too, so the clock stays dark ('LIGHT' means a light page)
    SystemBars: { style: 'LIGHT', initialViewportFitValueHint: 'cover' },
    Keyboard: { resize: 'native', style: 'LIGHT' },
    // While the app is open the portal shows a new message itself, unless that chat is already on the screen
    FirebaseMessaging: { presentationOptions: ['badge'] },
  },
  experimental: { ios: { spm: { packageOptions: { '@capacitor-firebase/messaging': { symlink: true } } } } },
}

export default config
