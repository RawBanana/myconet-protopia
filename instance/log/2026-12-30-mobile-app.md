# 2026-12-30: the portal as an iPhone and Android app

- New: `mobile/` (Capacitor 8), see its README. App id `community.protopia.portal`.
- Database: `instance/migrations/20270505900000_protopia_mobile_app.sql`, to be run once, after the chat's migrations.
- New secret on the Worker: `FIREBASE_SERVICE_ACCOUNT` (the JSON of a service account that may only send messages). Until it's
  set, the app's phones get no notifications; browsers aren't affected.
- To fill in once the Android app is signed: `app.androidCerts` in `instance/config.jsonc`.
- Account deletion is asked for in the portal and done by the team by hand within 30 days: an email goes to the team.
- Checked: database rules on a local Postgres, the pages at phone size with a stand-in for the phone's parts. Not yet on a phone.
