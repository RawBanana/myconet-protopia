import { NextResponse } from 'next/server'

/** Tells iPhones that the community's app may open the portal's links, and fill in its passwords (instance config "app") */
export function GET() {
  const { APP_ID: id, APP_APPLE_TEAM: team } = process.env
  if (!id || !team) return NextResponse.json({ error: 'Not found' }, { status: 404 })
  const app = `${team}.${id}`
  return NextResponse.json({
    applinks: { details: [{ appIDs: [app], components: [{ '/': '/api/*', exclude: true }, { '/': '/_next/*', exclude: true }, { '/': '/*' }] }] },
    webcredentials: { apps: [app] },
  }, { headers: { 'Cache-Control': 'public, max-age=3600' } })
}
