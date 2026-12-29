import type { NextConfig } from 'next'
import { loadInstance } from './scripts/instance.mjs'

const instance = loadInstance()
// The Stays module (modules/m20-stays/lib/config.ts): Admin is then Bookings and People
const STAYS = instance.stays?.requests === true
// A community on its own domain (appUrl) still answers on <worker>.<subdomain>.workers.dev. Every page there moves to
// the same address on appUrl, so old links, bookmarks and emails land on the right page and sign-in only ever runs
// on one domain. /api stays on both: webhooks (Fireflies) may still post to the old address.
const ON_WORKERS_DEV = new URL(instance.appUrl).hostname.endsWith('.workers.dev')

// Sent with every page and API answer (static files get the same from public/_headers): no other site may show the
// portal in a frame, browsers don't guess content types, other sites learn only our address, and https only
const SECURITY_HEADERS = [
  { key: 'Content-Security-Policy', value: "frame-ancestors 'self'" },
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  { key: 'Strict-Transport-Security', value: 'max-age=31536000' },
  { key: 'Permissions-Policy', value: 'camera=(), microphone=(self), geolocation=(self), payment=(), usb=()' },
]

const nextConfig: NextConfig = {
  async headers() {
    return [{ source: '/:path*', headers: SECURITY_HEADERS }]
  },
  // Also set here so `next dev` shows the right name without a generated env file
  env: { NEXT_PUBLIC_COMMUNITY_NAME: instance.displayName },
  experimental: {
    // Pages you've opened (or whose link you pointed at) stay ready in the browser for five minutes, so going back to
    // one shows it at once. LiveRefresh (core/components/LiveRefresh.tsx) throws them away the moment anything changes
    staleTimes: { dynamic: 300, static: 300 },
  },
  images: {
    remotePatterns: [
      // Avatars and other uploads come from this community's Supabase storage
      { protocol: 'https', hostname: new URL(instance.supabase.url).hostname },
    ],
  },
  // Every module's address matches its name (LEXICON.md). The old addresses live on in
  // second-brain notes, meeting emails and shared links, so they redirect for good.
  async redirects() {
    const moved: [string, string][] = [
      ['/network/seeks', '/members/requests'],
      ['/network', '/members'],
      ['/ops', '/operations'],
      ['/contributions', '/achievements'],
      ['/events', '/calendar'],
      ['/org', '/circles'],
      // The v4 menu (Sonia, 19 Nov) renames four pages
      ['/blueprint', '/about'],
      ['/accommodation', '/amenities'],
      ['/resources', '/amenities'],
      ['/stays', '/amenities'],
      ['/bookings', '/amenities'],
      // Admin is People and Bookings (Sonia, 28 Nov): Users and Permissions are People › Roles (which opens People
      // itself when Stays is off)
      ...(STAYS
        ? [['/admin/users', '/admin/people/roles'], ['/admin/permissions', '/admin/people/roles']]
        : [['/admin/users', '/admin/permissions']]) as [string, string][],
    ]
    const toAppUrl = ON_WORKERS_DEV ? [] : [{
      source: '/:path((?!api(?:/|$)).*)',
      has: [{ type: 'host' as const, value: '.+\\.workers\\.dev' }],
      destination: `${instance.appUrl}/:path`,
      permanent: true,
    }]
    return [...toAppUrl, ...moved.flatMap(([from, to]) => [
      { source: from, destination: to, permanent: true },
      { source: `${from}/:path*`, destination: `${to}/:path*`, permanent: true },
    ])]
  },
}

export default nextConfig

import('@opennextjs/cloudflare').then(m => m.initOpenNextCloudflareForDev());
