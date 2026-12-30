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
  backgroundColor: '#f8f9fd',
  server: {
    url: portal,
    cleartext: portal.startsWith('http://'),
    // Shown when the portal can't be reached
    errorPath: 'offline.html',
  },
  ios: { contentInset: 'always', scheme: 'Protopia' },
  plugins: {
    SplashScreen: { launchAutoHide: true, launchShowDuration: 1200, backgroundColor: '#f8f9fd', showSpinner: false },
    Keyboard: { resize: 'native' },
    // While the app is open the portal shows a new message itself, unless that chat is already on the screen
    FirebaseMessaging: { presentationOptions: ['badge'] },
  },
  experimental: { ios: { spm: { packageOptions: { '@capacitor-firebase/messaging': { symlink: true } } } } },
}

export default config
