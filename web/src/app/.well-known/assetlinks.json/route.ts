import { NextResponse } from 'next/server'

/** The same for Android phones: the app, and the keys it's signed with (instance config "app") */
export function GET() {
  const { APP_ID: id, APP_ANDROID_CERTS: certs } = process.env
  const keys = (certs ?? '').split(',').map(c => c.trim()).filter(Boolean)
  if (!id || !keys.length) return NextResponse.json({ error: 'Not found' }, { status: 404 })
  return NextResponse.json(
    [{ relation: ['delegate_permission/common.handle_all_urls', 'delegate_permission/common.get_login_creds'], target: { namespace: 'android_app', package_name: id, sha256_cert_fingerprints: keys } }],
    { headers: { 'Cache-Control': 'public, max-age=3600' } })
}
