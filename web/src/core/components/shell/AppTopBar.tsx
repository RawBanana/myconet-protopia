'use client'
import { sectionUrl } from '@/core/lib/section-return'
import Link from 'next/link'
import LanguagePicker from '@/core/components/LanguagePicker'
import { usePathname, useRouter } from 'next/navigation'
import { isMenuActive, menuGroups } from '@/core/lib/nav'
import { Icon, type IconName } from '@/core/components/v4'
import { createClient } from '@/core/lib/supabase/client'
import { useEffect, useRef, useState } from 'react'
import type { User } from '@supabase/supabase-js'
import { useProfileCompletion } from '@/core/contexts/ProfileCompletion'
import { VERSION } from '@/core/lib/version'
import { COMMUNITY_NAME } from '@/core/lib/instance'
import { useBranding } from '@/core/components/BrandingProvider'
import TopBarSearch from '@/core/components/shell/TopBarSearch'
import BellPanel from '@/core/components/shell/BellPanel'
import { profileDetailsOf } from '@/core/lib/public-profile'
import { initials } from '@/core/lib/format'
import { pausePush } from '@/modules/chat/push-client'

// Protopia's business WhatsApp (+506 8484 0605)
const FEEDBACK_WHATSAPP = '50684840605'

// Design review (#70): the pages visited in this tab, so ‹ Back goes to the last one. document.referrer can't tell:
// it stays the page the tab first loaded from while the app moves between pages without reloading.
const visited: string[] = []

function computeCompletion(
  p: { first_name?: string | null; avatar_url?: string | null; headline?: string | null; city?: string | null; user_types?: string[] | null } | null,
  b: { values_principles?: string | null; skills?: string[] | null; goals?: string | null; places_traveling?: unknown } | null,
  offerCount: number,
  requestCount: number,
): number {
  const checks = [
    !!p?.avatar_url,
    !!p?.first_name,
    !!p?.headline,
    !!p?.city,
    (p?.user_types?.length ?? 0) > 0,
    !!b?.values_principles,
    (b?.skills?.length ?? 0) > 0,
    !!b?.goals,
    offerCount > 0,
    requestCount > 0,
    Array.isArray(b?.places_traveling) && b.places_traveling.length > 0,
  ]
  return Math.round(checks.filter(Boolean).length / checks.length * 100)
}

export default function AppTopBar({ onMobileNavToggle, mobileNavOpen, onDesktopNavToggle, navCollapsed, role, signedIn = false, me = null }: {
  /** The viewer's role from layout.tsx (the bell shows what fits it) */
  role?: string
  /** What the server already knows (layout.tsx), so the bar is right from the first paint: no "Sign in" on a phone or
   *  "? Member" on a computer for a second while the browser asks Supabase (Sonia's QA, 29 Nov) */
  signedIn?: boolean
  me?: { name: string; avatar: string | null; username: string | null } | null
  onMobileNavToggle?: () => void
  mobileNavOpen?: boolean
  onDesktopNavToggle?: () => void
  navCollapsed?: boolean
}) {
  const router = useRouter()
  const pathname = usePathname()
  const menuTitle = menuGroups(COMMUNITY_NAME).flatMap(g => g.items).find(i => isMenuActive(i.href, pathname))?.name
  // A page outside the menu (Start joining, Edit your profile…) is named by its own page heading, read below
  const pageTitle = menuTitle ?? ('')
  const titleRef = useRef<HTMLSpanElement>(null)
  const { logo_url } = useBranding()
  const [user, setUser] = useState<User | null>(null)
  // Until the browser's own check answers, trust the server's
  const [authKnown, setAuthKnown] = useState(false)
  const [displayName, setDisplayName] = useState(me?.name ?? '')
  const [avatarUrl, setAvatarUrl] = useState<string | null>(me?.avatar ?? null)
  const [username, setUsername] = useState<string | null>(me?.username ?? null)
  const [menuOpen, setMenuOpen] = useState(false)
  const menuRef = useRef<HTMLDivElement>(null)
  const headerRef = useRef<HTMLElement>(null)
  const closeTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const { pct: profilePct, setPct: setProfilePct } = useProfileCompletion()

  useEffect(() => {
    const supabase = createClient()
    let gone = false
    supabase.auth.getUser().then(async ({ data }) => {
      setUser(data.user)
      setAuthKnown(true)
      if (data.user) {
        // How complete the profile is: after the page itself, which the name and photo came with
        await new Promise(r => setTimeout(r, 1500))
        if (gone) return
        Promise.all([
          supabase.from('user_profiles')
            .select('first_name, last_name, avatar_url, headline, username')
            .eq('id', data.user.id).single(),
          profileDetailsOf(supabase, data.user.id),
          supabase.from('user_bio')
            .select('values_principles, skills, goals, places_traveling')
            .eq('user_id', data.user.id).maybeSingle(),
          supabase.from('user_offers')
            .select('id', { count: 'exact', head: true })
            .eq('user_id', data.user.id).eq('is_active', true),
          supabase.from('user_requests')
            .select('id', { count: 'exact', head: true })
            .eq('user_id', data.user.id).eq('is_active', true),
        ]).then(([profileRes, details, bioRes, offersRes, requestsRes]) => {
          const p = profileRes.data ? { ...profileRes.data, ...details } : null
          if (p) {
            setDisplayName([p.first_name, p.last_name].filter(Boolean).join(' ') || 'Member')
            setAvatarUrl(p.avatar_url ?? null)
            setUsername(p.username ?? null)
          }
          const pct = computeCompletion(
            p,
            bioRes.data,
            offersRes.count ?? 0,
            requestsRes.count ?? 0,
          )
          setProfilePct(pct)
        })
      }
    })
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_e, session) => {
      setUser(session?.user ?? null)
      setAuthKnown(true)
      if (!session?.user) { setDisplayName(''); setAvatarUrl(null); setUsername(null); setProfilePct(null) }
    })
    return () => { gone = true; subscription.unsubscribe() }
  }, [])

  // The bar grows on small screens (logo, completion bar); the mobile drawer and its
  // backdrop open under it via --topbar-h. The CSS value stays as the fallback.
  useEffect(() => {
    const el = headerRef.current
    if (!el || typeof ResizeObserver === 'undefined') return
    const root = document.documentElement
    const ro = new ResizeObserver(() => root.style.setProperty('--topbar-h', `${el.offsetHeight}px`))
    ro.observe(el)
    return () => { ro.disconnect(); root.style.removeProperty('--topbar-h') }
  }, [])

  // Design review (#41, Sonia 23 Nov): the page name lives in the top bar, with a back button, on every page.
  // A page heading that only repeats that name is hidden (kept for screen readers); an inner page's own title
  // (a task, a person, a meeting) stays. Pages render their heading late, so keep looking while the page is open.
  useEffect(() => {
    if (typeof MutationObserver === 'undefined') return
    const main = document.querySelector('main')
    if (!main) return
    const norm = (t: string | null | undefined) => (t ?? '').replace(/\s+/g, ' ').trim().toLowerCase()
    const mark = () => {
      // Outside the menu, the page's own heading (PageHeader's h1) names it in the bar
      const own = pageTitle ? null : main.querySelector<HTMLHeadingElement>('h1.v4-ph__title')
      const name = pageTitle || own?.textContent?.trim() || COMMUNITY_NAME
      if (!pageTitle && titleRef.current && titleRef.current.textContent !== name) titleRef.current.textContent = name
      // In another language both the bar and the heading are translated: compare with what the bar shows
      const inBar = [norm(pageTitle), norm(titleRef.current?.textContent)]
      main.querySelectorAll('h1').forEach(h => h.classList.toggle('v4-h1--in-bar', h === own || (!!pageTitle && inBar.includes(norm(h.textContent)))))
    }
    mark()
    const mo = new MutationObserver(mark)
    mo.observe(main, { childList: true, subtree: true, characterData: true })
    return () => mo.disconnect()
  }, [pathname, pageTitle])

  // Keep the list of pages visited in this tab: a step back removes the last one
  useEffect(() => {
    if (visited[visited.length - 2] === pathname) visited.pop()
    else if (visited[visited.length - 1] !== pathname) visited.push(pathname)
  }, [pathname])

  function goBack() {
    // The last page in this tab. Opened from outside (a link in an email): one level up, so a proposal goes back
    // to Governance and a task to Operations; a menu page goes to My dashboard.
    if (visited.length > 1) { router.back(); return }
    const section = menuGroups(COMMUNITY_NAME).flatMap(g => g.items).find(i => isMenuActive(i.href, pathname))
    const inner = section && pathname !== section.href || (typeof window !== 'undefined' && window.location.search.length > 1)
    // A section page with filters comes back with them (core/lib/section-return)
    router.push(inner && section ? sectionUrl(section.href) : '/dashboard')
  }

  async function signOut() {
    const supabase = createClient()
    // Never holds up signing out
    await Promise.race([pausePush().catch(() => {}), new Promise(r => setTimeout(r, 2000))])
    // This device only: signing out on a laptop shouldn't sign out the phone
    await supabase.auth.signOut({ scope: 'local' })
    // A full load, so no page kept ready in this browser outlives the session
    window.location.assign('/')
  }

  // Feedback goes to the business WhatsApp, the one way in for bugs, ideas and requests (it replaced Report a bug).
  // The hourly feedback run reads what comes in there and builds what makes sense.
  function sendFeedback() {
    setMenuOpen(false)
    const text = `Portal feedback (${window.location.pathname}): `
    window.open(`https://wa.me/${FEEDBACK_WHATSAPP}?text=${encodeURIComponent(text)}`, '_blank', 'noopener')
  }

  function openMenu() {
    if (closeTimer.current) clearTimeout(closeTimer.current)
    setMenuOpen(true)
  }

  function scheduleClose() {
    closeTimer.current = setTimeout(() => setMenuOpen(false), 120)
  }

  const isIn = authKnown ? !!user : signedIn

  // Design review: the profile bar isn't on every page; finishing your profile is the menu's next step when it matters
  const showBar = false

  // The v4 look: the menu has every page, so this is only about you. Badges stay here until
  // profiles show them; v4 is light mode only (DESIGN-SYSTEM.md › v4).
  const menuItems = [
    username ? { label: 'View my profile', href: `/u/${username}`, icon: '' } : null,
    { label: 'Edit profile', href: '/profile/edit', icon: '' },
    { label: 'Password and account', href: '/account/password', icon: '' },
    { label: 'Achievements', href: '/achievements', icon: '' },
    { label: 'Feedback on WhatsApp', action: sendFeedback, icon: '' },
    'divider',
    { label: 'Sign out', action: signOut, icon: '', danger: true },
  ].filter(Boolean) as (string | { label: string; href?: string; action?: () => void; icon: IconName | ''; danger?: boolean })[]

  return (
    <header ref={headerRef} className="topbar" style={{
      gridColumn: '1 / -1',
      display: 'flex',
      flexDirection: 'column',
      borderBottom: '1px solid var(--rule)',
      background: 'var(--surface)',
      zIndex: 10,
      flexShrink: 0,
    }}>
    <div className="topbar-row" style={{ display: 'flex', alignItems: 'center', gap: 14, padding: '0 22px', flex: 1, minWidth: 0 }}>
      {/* Desktop sidebar collapse toggle (hidden on mobile via CSS) */}
      <button
        className="topbar-collapse-btn"
        onClick={onDesktopNavToggle}
        aria-label={navCollapsed ? 'Expand navigation' : 'Collapse navigation'}
        title={navCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
        style={{
          display: 'none', // shown via CSS on desktop
          alignItems: 'center', justifyContent: 'center',
          width: 34, height: 34, flexShrink: 0,
          background: 'none', border: '1px solid var(--rule)', borderRadius: 8,
          cursor: 'pointer', color: 'var(--ink-2)',
        }}
      >
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ transform: navCollapsed ? 'rotate(180deg)' : 'none', transition: 'transform 150ms' }}>
          <path d="M15 18l-6-6 6-6" />
        </svg>
      </button>

      {/* Mobile modules toggle */}
      <button
        className="topbar-modules-btn"
        onClick={onMobileNavToggle}
        aria-label="Toggle navigation"
        style={{
          display: 'none', // shown via CSS on mobile
          flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 4,
          background: mobileNavOpen ? 'var(--bg-2)' : 'none',
          border: '1px solid var(--rule)', borderRadius: 7,
          cursor: 'pointer', color: 'var(--ink-2)', flexShrink: 0,
          padding: '5px 10px', fontSize: 11, fontFamily: 'var(--mono)', fontWeight: 600,
        }}
      >
        <svg width="14" height="14" viewBox="0 0 16 16" fill="none">
          <rect x="1" y="2" width="6" height="6" rx="1.5" fill="currentColor" opacity="0.8"/>
          <rect x="9" y="2" width="6" height="6" rx="1.5" fill="currentColor" opacity="0.5"/>
          <rect x="1" y="10" width="6" height="6" rx="1.5" fill="currentColor" opacity="0.5"/>
          <rect x="9" y="10" width="6" height="6" rx="1.5" fill="currentColor" opacity="0.3"/>
        </svg>
        <span className="topbar-modules-label">Modules</span>
      </button>

      {/* The v4 look on phones (as in the prototype): the menu button and the page you're on */}
      <>
          <button type="button" className="topbar-v4-menu" onClick={onMobileNavToggle} aria-label="Open the menu" aria-expanded={mobileNavOpen}>
            <Icon name="menu" size={18} />
          </button>
          {/* My dashboard is home: nothing to go back to */}
          {pathname !== '/dashboard' && (
            <button type="button" className="topbar-v4-back" onClick={goBack} aria-label="Back to the last page">
              <Icon name="left" size={20} />
            </button>
          )}
          <span className="topbar-v4-title" ref={titleRef}>{pageTitle}</span>
        </>

      {/* Brand — logo/name and the version badge are sibling links (links can't nest) */}
      <div className="topbar-brand" style={{ display: 'flex', alignItems: 'center', gap: 10, flexShrink: 0 }}>
        {logo_url ? (
          <Link href="/home" aria-label={`${COMMUNITY_NAME} home`} style={{ display: 'flex', flexShrink: 0 }}>
            <img className="topbar-logo" src={logo_url} alt={`${COMMUNITY_NAME} logo`} style={{ height: 44, width: 'auto', maxWidth: 140, objectFit: 'contain', borderRadius: 8 }} />
          </Link>
        ) : (
          <Link href="/home" aria-label={`${COMMUNITY_NAME} home`} style={{
            width: 34, height: 34, borderRadius: 9, flexShrink: 0,
            background: 'radial-gradient(circle at 30% 30%, var(--accent-color), color-mix(in srgb, var(--accent-color) 60%, #000))',
            boxShadow: 'inset 0 1px 0 rgba(255,255,255,.3)',
          }} />
        )}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 1, minWidth: 0 }}>
          <Link href="/home" className="topbar-brand-names" style={{ display: 'flex', alignItems: 'center', gap: 8, textDecoration: 'none', minWidth: 0 }}>
            {/* "{community} · Portal", as in the v4 menu: people call it the {community} Portal, never MyCoNet (LEXICON) */}
            <span className="topbar-name" style={{ fontSize: 18, fontWeight: 700, color: 'var(--ink)', letterSpacing: '-0.01em', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{COMMUNITY_NAME}</span>
            <span className="topbar-brand-sub" style={{ color: 'var(--ink-4)', fontWeight: 400, fontSize: 15 }}>·</span>
            <span className="topbar-brand-myconet" style={{ fontSize: 15, fontWeight: 500, color: 'var(--ink-3)' }}>Portal</span>
          </Link>
          <Link href="/changelog" className="topbar-version" style={{ textDecoration: 'none', fontSize: 11, color: 'var(--ink-4)', fontWeight: 400 }}>
              {VERSION}
            </Link>
        </div>
      </div>

      {/* Search: pages, people, projects, events… or ask the assistant */}
      <TopBarSearch role={role} />

      {/* Right */}
      <div className="topbar-right" style={{ display: 'flex', alignItems: 'center', gap: 12, marginLeft: 'auto', flexShrink: 0 }}>
        <LanguagePicker signedIn={isIn} />
        {/* Bell: what needs you and recent activity (BellPanel) */}
        {user && role && <BellPanel userId={user.id} role={role} />}

        {/* User pill + dropdown */}
        {isIn ? (
          <div
            ref={menuRef}
            onMouseEnter={openMenu}
            onMouseLeave={scheduleClose}
            style={{ position: 'relative', flexShrink: 0 }}
          >
            {/* Pill */}
            <button
              onClick={() => setMenuOpen(o => !o)}
              style={{
                display: 'flex', alignItems: 'center', gap: 8,
                padding: '4px 10px 4px 4px', borderRadius: 999, background: 'var(--bg-2)',
                fontSize: 12, fontWeight: 600, color: 'var(--ink)',
                border: menuOpen ? '1px solid var(--rule)' : '1px solid transparent',
                cursor: 'pointer', flexShrink: 0,
              }}
            >
              <div style={{
                width: 24, height: 24, borderRadius: '50%', flexShrink: 0,
                background: avatarUrl ? 'transparent' : 'linear-gradient(135deg, var(--m1), var(--m4))',
                display: 'grid', placeItems: 'center',
                color: '#fff', fontSize: 10.5, fontWeight: 700, overflow: 'hidden',
              }}>
                {avatarUrl
                  ? <img src={avatarUrl} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                  : initials(displayName)}
              </div>
              <span className="topbar-user-name">{displayName || 'Member'}</span>
              <svg width="10" height="10" viewBox="0 0 10 10" fill="none" style={{ marginLeft: 2, opacity: 0.5, transition: 'transform 150ms', transform: menuOpen ? 'rotate(180deg)' : 'none' }}>
                <path d="M2 3.5L5 6.5L8 3.5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            </button>

            {/* Dropdown */}
            {menuOpen && (
              <div
                onMouseEnter={openMenu}
                onMouseLeave={scheduleClose}
                style={{
                  position: 'absolute', top: 'calc(100% + 6px)', right: 0,
                  background: 'var(--surface)', border: '1px solid var(--rule)',
                  borderRadius: 12, padding: '6px',
                  boxShadow: '0 8px 24px rgba(0,0,0,.12), 0 2px 6px rgba(0,0,0,.06)',
                  minWidth: 200, zIndex: 100,
                }}
              >
                {/* Profile summary */}
                <div style={{ padding: '8px 10px 10px', borderBottom: '1px solid var(--rule)', marginBottom: 6 }}>
                  <div style={{ fontSize: 13, fontWeight: 700, color: 'var(--ink)' }}>{displayName || 'Member'}</div>
                  {profilePct !== null && (
                    <div style={{ fontSize: 11, color: 'var(--ink-4)', fontFamily: 'var(--mono)', marginTop: 2 }}>
                      {profilePct}% profile complete
                    </div>
                  )}
                </div>

                {menuItems.map((item, i) => {
                  if (item === 'divider') return <div key={i} style={{ height: 1, background: 'var(--rule)', margin: '4px 0' }} />
                  const it = item as { label: string; href?: string; action?: () => void; icon: IconName | ''; danger?: boolean }
                  const style: React.CSSProperties = {
                    display: 'flex', alignItems: 'center', gap: 10,
                    padding: '8px 10px', borderRadius: 8, cursor: 'pointer',
                    fontSize: 13, fontWeight: 500, width: '100%', textAlign: 'left',
                    color: it.danger ? '#ef4444' : 'var(--ink)',
                    background: 'none', border: 'none', textDecoration: 'none',
                    transition: 'background 100ms',
                  }
                  const iconEl = it.icon ? <span style={{ width: 18, display: 'inline-grid', placeItems: 'center', flexShrink: 0 }}><Icon name={it.icon} size={15} /></span> : null
                  const labelEl = <span>{it.label}</span>

                  if (it.action) {
                    return (
                      <button key={i} onClick={it.action} style={style}
                        onMouseEnter={e => (e.currentTarget.style.background = it.danger ? '#fef2f2' : 'var(--bg-2)')}
                        onMouseLeave={e => (e.currentTarget.style.background = 'none')}>
                        {iconEl}{labelEl}
                      </button>
                    )
                  }
                  return (
                    <Link key={i} href={it.href!} onClick={() => setMenuOpen(false)} style={style}
                      onMouseEnter={e => ((e.currentTarget as HTMLElement).style.background = 'var(--bg-2)')}
                      onMouseLeave={e => ((e.currentTarget as HTMLElement).style.background = 'none')}>
                      {iconEl}{labelEl}
                    </Link>
                  )
                })}
              </div>
            )}
          </div>
        ) : (
          <Link href="/auth/login" className="topbar-signin" style={{
            fontSize: 13, color: 'var(--ink-2)', padding: '5px 12px',
            borderRadius: 8, border: '1px solid var(--rule)',
            fontWeight: 500, textDecoration: 'none',
          }}>
            Sign in
          </Link>
        )}
      </div>
      </div>


      {/* Profile completion bar */}
      {showBar && (
        <Link href="/profile/edit" style={{ textDecoration: 'none', display: 'block' }}>
          <div style={{ position: 'relative', height: 22, background: 'var(--bg-2)', borderTop: '1px solid var(--rule)', cursor: 'pointer' }}>
            {/* Fill */}
            <div style={{
              position: 'absolute', inset: '0 auto 0 0',
              width: `${profilePct}%`,
              background: profilePct! >= 80
                ? 'color-mix(in srgb, var(--m1) 30%, transparent)'
                : 'color-mix(in srgb, var(--accent-color) 22%, transparent)',
              transition: 'width 600ms ease',
            }} />
            {/* Label */}
            <div style={{
              position: 'absolute', inset: 0, display: 'flex', alignItems: 'center',
              justifyContent: 'center', gap: 6,
              fontFamily: 'var(--mono)', fontSize: 10, fontWeight: 600,
              color: 'var(--ink-3)', letterSpacing: '0.04em',
            }}>
              <span style={{
                width: 22, height: 22,
                borderRadius: '50%', background: 'var(--accent-color)',
                color: '#fff', display: 'grid', placeItems: 'center',
                fontSize: 8, fontWeight: 800, flexShrink: 0,
              }}>{profilePct}%</span>
              profile complete — finish it →
            </div>
          </div>
        </Link>
      )}
    </header>
  )
}
