'use client'
import { StayButtons } from '@/modules/m20-stays/StayButtons'
import { useEffect, useState } from 'react'
import { usePathname } from 'next/navigation'
import AppTopBar from '@/core/components/shell/AppTopBar'
import MenuV4 from '@/core/components/shell/MenuV4'
import TabBarV4 from '@/core/components/shell/TabBarV4'
import type { MenuState } from '@/core/lib/menu-server'
import BackLayer from '@/core/components/BackLayer'
import AppFooter from '@/core/components/shell/AppFooter'
import { ProfileCompletionProvider } from '@/core/contexts/ProfileCompletion'
import AssistantChat from '@/modules/assistant/AssistantChat'
import LiveRefresh from '@/core/components/LiveRefresh'
import { ChatLive } from '@/modules/chat/live'
import { moduleOn } from '@/core/lib/modules'
import FocusShell from '@/core/components/shell/FocusShell'
import StaysShell from '@/modules/m20-stays/book/StaysShell'
import { STAYS_ON } from '@/modules/m20-stays/lib/config'
import { JOIN_AT_ONCE } from '@/core/lib/instance'
import { isJoiningOrAbove } from '@/core/lib/roles'

/** `menu` is the v4 menu's state (layout.tsx): the menu, the phone tab bar and the stay buttons. */
/** `navCollapsed` comes from the `navCollapsed` cookie (layout.tsx), so the slim menu is slim from the first paint. */
export default function AppShell({ children, role, isLoggedIn = false, menu, navCollapsed: initialCollapsed = false }: {
  children: React.ReactNode; role: string; isLoggedIn?: boolean; menu: MenuState; navCollapsed?: boolean
}) {
  const pathname = usePathname()
  const [mobileNavOpen, setMobileNavOpen] = useState(false)
  const [navCollapsed, setNavCollapsed] = useState(initialCollapsed)

  useEffect(() => {
    // Moves an older choice (kept only in this browser) to the cookie, once
    try {
      const old = localStorage.getItem('navCollapsed')
      if (old !== null) {
        localStorage.removeItem('navCollapsed')
        document.cookie = `navCollapsed=${old === '1' ? '1' : '0'}; path=/; max-age=31536000; samesite=lax`
        setNavCollapsed(old === '1')
      }
    } catch {}
  }, [])

  // The phone drawer closes when you go to another page (also with the back button) and on Escape
  const [drawerPath, setDrawerPath] = useState(pathname)
  if (drawerPath !== pathname) { setDrawerPath(pathname); setMobileNavOpen(false) }
  useEffect(() => {
    if (!mobileNavOpen) return
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setMobileNavOpen(false) }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [mobileNavOpen])

  const toggleDesktopNav = () =>
    setNavCollapsed(prev => {
      const next = !prev
      document.cookie = `navCollapsed=${next ? '1' : '0'}; path=/; max-age=31536000; samesite=lax`
      return next
    })

  if (pathname.startsWith('/auth/')) {
    return <>{children}</>
  }

  // A badge someone shared: its own page, for people who don't know the portal (M08)
  if (pathname.startsWith('/badge/')) return <>{children}</>

  // A chat group's link: its own page, for people who don't know the portal
  if (pathname.startsWith('/chat/invite/')) return <>{children}</>

  // Joining at once (decision #107): each screen is the whole phone screen, with its own top bar
  if (JOIN_AT_ONCE && pathname === '/join') return <>{children}</>

  // Start joining is one focused flow (Sonia, 24 Nov: "isolate more while providing links to read more"): no menu,
  // tab bar or assistant around it, only the community's mark and a way out
  if (pathname === '/join') {
    // Joined, or every join step done (the application is sent): "Back to Dashboard" instead of "Continue later"
    const done = isLoggedIn && (isJoiningOrAbove(role) || (!!menu.progress?.length && menu.progress.every(p => p.done)))
    return <FocusShell isLoggedIn={isLoggedIn} joined={done}>{children}</FocusShell>
  }

  // Booking a stay and its private link open on their own (M20, only with "stays.requests" on). Signed in, a stay's
  // private page keeps the portal's menu (Sonia, 29 Nov: "the navbar disappears in this view"); the booking wizard
  // and "lost your link" stay on their own for everyone
  const ownStayPage = isLoggedIn && pathname.startsWith('/stay/') && pathname !== '/stay/lost'
  if (STAYS_ON && (pathname === '/book' || pathname.startsWith('/stay/')) && !ownStayPage) {
    return <StaysShell isLoggedIn={isLoggedIn} pathname={pathname}>{children}</StaysShell>
  }

  return (
    <ProfileCompletionProvider>
      <div className={`app-shell-layout${navCollapsed ? ' nav-collapsed' : ''} shell-v4`}>
        <AppTopBar
          role={isLoggedIn ? role : undefined}
          signedIn={isLoggedIn}
          me={menu.me ?? null}
          onMobileNavToggle={() => setMobileNavOpen(o => !o)}
          mobileNavOpen={mobileNavOpen}
          onDesktopNavToggle={toggleDesktopNav}
          navCollapsed={navCollapsed}
        />
        <MenuV4
          mobileOpen={mobileNavOpen}
          onClose={() => setMobileNavOpen(false)}
          role={role}
          isLoggedIn={isLoggedIn}
          state={menu}
          collapsed={navCollapsed}
          onToggleCollapse={toggleDesktopNav}
        />
        <main className="v4-main" style={{ overflowY: 'auto', background: 'var(--bg)', display: 'flex', flexDirection: 'column' }}>
          {/* Phones: Join the portal / Stay with us / Your stay under the top bar (computers have it in the menu); not on the
              Dashboard, which has its own, nor in Admin. Joined with no stay: it's a line in the menu (The place) */}
          {menu.cta && !(menu.cta.who === 'member' && !menu.cta.stay) && pathname !== '/dashboard' && !pathname.startsWith('/admin') && !pathname.startsWith('/stay/') && <StayButtons cta={menu.cta} size="sm" className="stb-strip" />}
          <div style={{ flex: 1 }}>{children}</div>
          <AppFooter />
        </main>
      </div>

      {isLoggedIn && <LiveRefresh />}
      {isLoggedIn && moduleOn('chat') && <ChatLive />}
      <AssistantChat isLoggedIn={isLoggedIn} />

      <TabBarV4 role={role} signedIn={isLoggedIn} menuOpen={mobileNavOpen} onMenu={() => setMobileNavOpen(o => !o)}
        waiting={menu.counts.people + menu.counts.applications + menu.counts.bookings} />

      {mobileNavOpen && <BackLayer onBack={() => setMobileNavOpen(false)} />}
      {mobileNavOpen && (
        <div
          className="mobile-nav-backdrop"
          onClick={() => setMobileNavOpen(false)}
        />
      )}
    </ProfileCompletionProvider>
  )
}
