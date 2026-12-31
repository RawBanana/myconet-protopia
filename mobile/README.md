# The iPhone and Android app

A [Capacitor](https://capacitorjs.com) 8 app that shows the live portal (`server.url` in `capacitor.config.ts`). A change to the
portal is in the app as soon as it's live; only changes in this folder need a new version in the stores.

What the app adds: notifications (`web/src/modules/chat/fcm.ts`, `push-client.ts`), the unread number on its icon, links to the portal
that open in it, the back button and sharing (`web/src/core/components/NativeApp.tsx`), a page for when there's no connection
(`www/offline.html`). `web/src/core/lib/native-touch.ts` makes the pages behave like an app: files go to the share sheet, a photo
field asks for the camera or the gallery on Android, small vibrations, the keyboard, a tap on the top of the screen scrolls up.
Anything that opens over a page needs `<BackLayer onBack={close}/>`, so back (the button on Android, a swipe on iPhone) closes it
instead of leaving the page. A page with a dark picture at its top needs `<LightClock/>`, or the clock can't be read on it. The portal knows it's in the app by `PortalApp/` in the user agent.

## Build it

Node 22 or newer, Xcode 26, Android Studio with Java 21.

    npm ci
    npx cap sync
    npx cap open ios        # or: npx cap run ios
    cd android && ./gradlew assembleDebug

To try a portal on your own computer: `PORTAL_URL=http://localhost:3000 npx cap sync ios`. Sync again without it before a release.

## Never in this repo

It's public. These stay on the computer that builds the app, and `.gitignore` leaves them out:

- `ios/App/App/GoogleService-Info.plist` and `android/app/google-services.json`, from the Firebase project. Without them the app
  builds, and has no notifications.
- Android's upload key and its passwords, read from `~/.protopia-app/upload.properties` (`storeFile`, `storePassword`, `keyAlias`,
  `keyPassword`).
- Apple's push key (.p8), uploaded to Firebase and nowhere else.
- `FIREBASE_SERVICE_ACCOUNT`, a secret of the portal's Worker.

## Release

- iPhone: raise the build number, archive in Xcode for "Any iOS Device", then Distribute to TestFlight.
- Android: `APP_BUILD=<number> ./gradlew bundleRelease`, then upload `app/build/outputs/bundle/release/app-release.aab`.
- Links open in the app only once `app` in `instance/config.jsonc` has the Apple team and the SHA-256 fingerprints of Android's
  upload key and of Google's own signing key (Play Console, App signing), and the portal is deployed with them.
