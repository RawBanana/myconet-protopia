import type { Metadata, Viewport } from 'next'
import { cookies, headers } from 'next/headers'
import { Geist, Geist_Mono, Inter, Inter_Tight } from 'next/font/google'
import './globals.css'
// The v4 look on phones; after globals.css so it can adjust it (rules apply under data-design="v4", always set below)
import './v4-mobile.css'
// The design review's look (rules apply under data-review on <html>, always set below)
import './v4-review.css'
import AppShell from '@/core/components/shell/AppShell'
import NativeApp from '@/core/components/NativeApp'
import { createClient } from '@/core/lib/supabase/server'
import { loadCircleRows } from '@/core/lib/circles-server'
import { CirclesProvider } from '@/core/components/CirclesProvider'
import { loadBranding, loadBrandingForHead } from '@/core/lib/branding-server'
import { BrandingProvider } from '@/core/components/BrandingProvider'
import { COMMUNITY_NAME, JOIN_AT_ONCE } from '@/core/lib/instance'
import { WHOLE_PICTURE_SCRIPT } from '@/core/lib/whole-picture'
import { loadMenuState } from '@/core/lib/menu-server'
import { STAYS_ON } from '@/modules/m20-stays/lib/config'
import { loadMyStay, stayCta } from '@/modules/m20-stays/lib/my-stay'
import { isJoiningOrAbove } from '@/core/lib/roles'
import { loadMyTier, TIER_LABEL } from '@/core/lib/tiers'
import { LANG_COOKIE, pickLang } from '@/core/i18n/languages'
import { dictVersion } from '@/core/i18n/dicts'
import { LanguageSetup } from '@/core/components/LanguagePicker'

// Geist is only used by the Blueprint wizard (wizard.css), so it isn't preloaded on every page
const geist = Geist({ subsets: ['latin'], variable: '--font-geist', preload: false })
const geistMono = Geist_Mono({ subsets: ['latin'], variable: '--font-geist-mono', preload: false })
// The v4 look (DESIGN-SYSTEM.md › v4): Inter for text, Inter Tight for headings
const inter = Inter({ subsets: ['latin'], variable: '--font-inter' })
const interTight = Inter_Tight({ subsets: ['latin'], variable: '--font-inter-tight' })

// With joining at once, people read "<community> Portal", never MyCoNet (LEXICON.md › Joining; Sonia, 28 Nov): the tab,
// and the link preview an invite link shows on WhatsApp
const TITLE = `${COMMUNITY_NAME} Portal`
const DESCRIPTION = JOIN_AT_ONCE
  ? `The ${COMMUNITY_NAME} Portal: where the people of ${COMMUNITY_NAME} meet, plan and decide together.`
  : `The member portal for ${COMMUNITY_NAME}, a regenerative neighborhood. Connect, plan, and build together.`

// The link preview (WhatsApp, Slack, social media) uses the community's share image, else its banner
export async function generateMetadata(): Promise<Metadata> {
  const branding = await loadBrandingForHead(await createClient())
  const image = branding.share_image_url ?? branding.banner_url
  return {
    metadataBase: process.env.NEXT_PUBLIC_APP_URL ? new URL(process.env.NEXT_PUBLIC_APP_URL) : undefined,
    title: TITLE,
    description: DESCRIPTION,
    openGraph: {
      type: 'website', siteName: COMMUNITY_NAME, title: TITLE, description: DESCRIPTION, url: '/',
      ...(image ? { images: [{ url: image, width: 1200, height: 630, alt: COMMUNITY_NAME }] } : {}),
    },
    twitter: { card: image ? 'summary_large_image' : 'summary', title: TITLE, description: DESCRIPTION, ...(image ? { images: [image] } : {}) },
    // The community's own small icon, not its logo: a logo with the name in it can't be read in a tab
    icons: {
      icon: [{ url: '/favicon.ico', sizes: '16x16 32x32 48x48', type: 'image/x-icon' }, { url: '/app/favicon-96.png', sizes: '96x96', type: 'image/png' }],
      apple: { url: '/app/apple-touch-icon.png', sizes: '180x180' },
    },
    appleWebApp: { capable: true, title: COMMUNITY_NAME, statusBarStyle: 'default' },
  }
}

/** Opened in the iPhone or Android app (mobile/), which says so in its user agent */
const isApp = async () => /\bPortalApp\//.test((await headers()).get('user-agent') ?? '')

// In the app the page fills the whole screen, behind the clock and the camera; native-app.css keeps what matters clear of them
export async function generateViewport(): Promise<Viewport> {
  return { width: 'device-width', initialScale: 1, ...(await isApp() ? { viewportFit: 'cover' as const } : {}) }
}

const AUTH_HASH_LANDING = `(function(){try{var h=location.hash;if(h.indexOf('access_token=')<0&&h.indexOf('error_description=')<0)return;var p=location.pathname;if(p==='/auth/login'||p==='/auth/reset-password')return;var t=new URLSearchParams(h.slice(1)).get('type');location.replace((t==='recovery'||t==='invite'?'/auth/reset-password':'/auth/login')+h)}catch(e){}})()`

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const supabase = await createClient()
  const [{ data: { user } }, circles, branding] = await Promise.all([supabase.auth.getUser(), loadCircleRows(supabase), loadBranding(supabase)])

  let role = 'explorer'
  let me: { name: string; avatar: string | null; username: string | null; tier?: string | null } | null = null
  // Together, not one after the other: who they are, where they are and their stay
  const [profileRes, tier, myStay] = user ? await Promise.all([
    supabase
      .from('user_profiles')
      .select('role, first_name, last_name, username, avatar_url')
      .eq('id', user.id)
      .maybeSingle(),
    loadMyTier(supabase, user.id),
    // Their stay also feeds the next step, when it needs something from them (Sonia, 6 Dec: decision #154)
    STAYS_ON ? loadMyStay(supabase, user.id) : null,
  ]) : [null, null, null]
  if (user) {
    const profile = profileRes?.data
    role = profile?.role ?? 'explorer'
    me = profile ? {
      name: [profile.first_name, profile.last_name].filter(Boolean).join(' ') || profile.username || 'You',
      avatar: profile.avatar_url ?? null, username: profile.username ?? null,
    } : null
    // Member tiers on: explorers, joining members and members are shown where they are (Explorer · Guest · On site ·
    // Extended community, LEXICON.md › Members); leads and admins keep their role
    if (me && ['explorer', 'joining', 'member'].includes(role)) {
      if (tier) me.tier = TIER_LABEL[tier.tier]
    }
  }
  // The v4 menu's next step and counts, and who you are for its foot (only for the v4 look)
  // Join the portal / Stay with us / Your stay as buttons (Sonia, 28 Nov), by who's looking and their own stay
  const cta = STAYS_ON ? stayCta(!!user, isJoiningOrAbove(role), myStay) : null
  const menu = { ...await loadMenuState(supabase, user?.id ?? null, role, myStay), me, cta }

  const lang = pickLang((await cookies()).get(LANG_COOKIE)?.value, (await headers()).get('accept-language'))
  const dict = lang === 'en' ? undefined : `/api/i18n/${lang}?v=${dictVersion(lang)}`

  return (
    <html lang={lang} data-lang={lang} data-dict={dict} className={`${geist.variable} ${geistMono.variable} ${inter.variable} ${interTight.variable}`} data-design="v4" data-review="" data-app={await isApp() ? '' : undefined} suppressHydrationWarning>
      <head>
        {/* The words of the reader's language, before anything draws (core/i18n) */}
        {/* eslint-disable-next-line @next/next/no-sync-scripts */}
        {dict && <script src={dict} />}
        <script dangerouslySetInnerHTML={{
          __html: `(function(){var t=localStorage.getItem('theme');if(t)document.documentElement.dataset.theme=t;})()`
        }} />
        {/* A link Supabase sends without PKCE (one sent from its dashboard, an invite, an admin's reset) lands on
            the Site URL with #access_token=, which only the browser sees, and / sends it on to /join, which ignored
            it: the person arrived signed out (Roux, 21 Dec: a magic link sent to Alban). Before anything else runs,
            take it to the page that finishes it: a reset or invite to choosing a password, anything else to sign in */}
        <script dangerouslySetInnerHTML={{ __html: AUTH_HASH_LANDING }} />
        {/* Photos appear once they are complete, never filling in (Roux, 28 Dec 2026) */}
        <script dangerouslySetInnerHTML={{ __html: WHOLE_PICTURE_SCRIPT }} />
      </head>
      <body>
        <NativeApp signedIn={!!user} />
        <LanguageSetup saved={typeof user?.user_metadata?.lang === 'string' ? user.user_metadata.lang : null} />
        <BrandingProvider branding={branding}>
          <CirclesProvider rows={circles}>
            <AppShell role={role} isLoggedIn={!!user} menu={menu} navCollapsed={(await cookies()).get('navCollapsed')?.value === '1'}>{children}</AppShell>
          </CirclesProvider>
        </BrandingProvider>
      </body>
    </html>
  )
}
