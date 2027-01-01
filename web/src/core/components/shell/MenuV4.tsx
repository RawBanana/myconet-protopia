'use client'
import { StayButtons } from '@/modules/m20-stays/StayButtons'
import { StayTrack } from '@/modules/m20-stays/StayTrack'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { useEffect, useRef, useState } from 'react'
import { isAdmin, isCircleAdmin, isJoiningOrAbove, ROLE_LABELS } from '@/core/lib/roles'
import { dailyKeys, isMenuActive, menuGroups, tabKeys, type MenuItem } from '@/core/lib/nav'
import { COMMUNITY_NAME, JOIN_AT_ONCE, NEXT_STEP_MINE } from '@/core/lib/instance'
import { VERSION } from '@/core/lib/version'
import type { MenuState } from '@/core/lib/menu-server'
import { Icon } from '@/core/components/v4'
import TopBarSearch from '@/core/components/shell/TopBarSearch'
import { useChatUnread } from '@/modules/chat/live'
import { colorForId, initialForName } from '@/core/lib/format'
// Design review: the join path's marks and the locked items' note (rules under html[data-review])
import './menu-review.css'

/**
 * The v4 menu (Sonia, 19–20 Nov; design/redesign-prototype/app.js › navHTML), used when the community
 * sets "design": "v4". Full height, like the prototype: the community's letter mark and name on top, the
 * next step, the pages you open every day, then the four parts (core/lib/nav.ts), each folding, and you at the foot. A part
 * with the page you're on is always open; the ones you opened stay open in this browser. On a phone, in the slim menu and
 * for newcomers every part is open. Collapsed, it becomes a
 * slim rail of icons (names on hover) instead of disappearing.
 *
 * Arrows mean "go somewhere" only on the next-step card. The open/slim switch is a sidebar icon (top right
 * when open, under the mark in the rail, where it says "Open"), and the rail's next step is a green flag, so no two arrows sit side
 * by side (v4.99.0). The rail's names show in a quick label beside the icon, on hover and keyboard focus.
 */

// The community's small square mark (instance config "brandMark", e.g. Protopia's spiral); the letter otherwise
const BRAND_MARK = process.env.NEXT_PUBLIC_BRAND_MARK || ''

const JOURNEY = ['Explorer', 'Joining member', 'Member']

function NextStepCard({ state, onClose, collapsed }: { state: MenuState; onClose?: () => void; collapsed: boolean }) {
  const n = state.next
  if (!n) return null
  if (collapsed) {
    return (
      <Link href={n.href} onClick={onClose} className="mv4-next mv4-next--rail" data-tip={`Your next step: ${n.title}`} aria-label={`Your next step: ${n.title}`}>
        <Icon name="flag" size={17} />
      </Link>
    )
  }
  // Design review: an explorer sees the three join steps; nobody sees the role journey (it read as a second "3 steps")
  const progress = state.progress
  const showJourney = false
  return (
    <div className="mv4-nextwrap">
      {/* A stay's step isn't prefetched: opening /stay/me makes a private link */}
      <Link href={n.href} onClick={onClose} prefetch={n.stay ? false : undefined} className={`mv4-next${NEXT_STEP_MINE ? ' mv4-next--mine' : ''}`} title={`${n.title} · ${n.line}`} {...(n.external ? { target: '_blank', rel: 'noopener noreferrer' } : {})}>
        {n.who && (
          // The person waiting on you (Sonia, 29 Nov: "give the name of the person and ideally avatar")
          n.who.avatar
            ? <img className="mv4-next__who" src={n.who.avatar} alt="" />
            : <span className="mv4-next__who" style={{ background: colorForId(n.who.id) }} aria-hidden="true">{initialForName(n.who.name)}</span>
        )}
        <span className="mv4-next__txt">
          <small>Your next step</small>
          <b>{n.title}</b>
          {showJourney && (
            // Where you are on the way in (orientation review O3)
            <span className="mv4-journey" aria-label={`Step ${state.journey! + 1} of 3: ${JOURNEY[state.journey!]}`}>
              <span aria-hidden="true">{JOURNEY.map((s, i) => <i key={s} className={i <= state.journey! ? 'on' : ''} />)}</span>
              <em aria-hidden="true">Step {state.journey! + 1} of 3 · {JOURNEY[state.journey!]}</em>
            </span>
          )}
          {/* Their stay's step: the five steps as bars, as on the stay's own page (Sonia, 6 Dec, #154) */}
          {n.stay && <StayTrack pos={n.stay} />}
          {progress && !n.stay && (
            <span className="mv4-path" aria-label={`${progress.filter(p => p.done).length} of ${progress.length} done`}>
              {/* Bars only: the card's title and line already name the step, and three names wrapped in the narrow card */}
              {progress.map(p => <span key={p.label} className={p.done ? 'on' : undefined} title={p.label}><i aria-hidden="true" /></span>)}
            </span>
          )}
          <span className="mv4-next__line">{n.line}</span>
        </span>
        <span className="mv4-next__go"><Icon name="right" size={15} /></span>
      </Link>
      {n.alt && <div className="mv4-alt">Have an account? <Link href={n.alt.href} onClick={onClose}>{n.alt.label}</Link></div>}
    </div>
  )
}

const LOCK_WHY = 'Opens when you’re a joining member'

/**
 * Design review: a locked item says what opens it, on hover or tap, and links to the first action: Join for a
 * signed-in explorer ("Opens when you're a joining member · Start joining"), Create account for a visitor
 * (Sonia, design/decisions.md #27: a visitor's first action is Create account everywhere).
 */
function LockedItem({ item, onClose, collapsed, signedIn }: { item: MenuItem; onClose?: () => void; collapsed: boolean; signedIn: boolean }) {
  const [open, setOpen] = useState(false)
  const act = signedIn ? { label: 'Start joining', href: '/join' } : { label: 'Create account', href: '/auth/signup' }
  if (collapsed) {
    return (
      <Link href={act.href} onClick={onClose} className="mv4-item locked" data-tip={`${item.name} · ${LOCK_WHY}`} aria-label={`${item.name}: ${LOCK_WHY}. ${act.label}`}>
        <span className="mv4-ic"><Icon name={item.icon} /></span>
      </Link>
    )
  }
  return (
    <div className={`mv4-lock${open ? ' open' : ''}`}>
      <button type="button" className="mv4-item locked" aria-expanded={open} title={`${LOCK_WHY}. Tap to see how`} onClick={() => setOpen(o => !o)}>
        <span className="mv4-ic"><Icon name={item.icon} /></span>
        <span className="mv4-name">{item.name}</span>
        <span className="mv4-note"><Icon name="lock" size={13} /></span>
      </button>
      <span className="mv4-lockwhy">
        {LOCK_WHY} · <Link href={act.href} onClick={onClose}>{act.label}</Link>
      </span>
    </div>
  )
}

function Item({ item, active, locked, count, onClose, collapsed, signedIn = true, inTabs = false }: {
  item: MenuItem; active: boolean; locked: boolean; count?: number; onClose?: () => void; collapsed: boolean; signedIn?: boolean
  /** Also a tab in the phone tab bar: the phone's menu sheet leaves it out (design review, decision #84) */
  inTabs?: boolean
}) {
  const cls = `mv4-item${active ? ' on' : ''}${locked ? ' locked' : ''}${inTabs ? ' mv4-in-tabs' : ''}`
  if (locked) return <LockedItem item={item} onClose={onClose} collapsed={collapsed} signedIn={signedIn} />
  if (locked) {
    // Locked items say why (O5); they aren't links, since the page would turn the person away
    const why = 'Opens when you’re a joining member'
    return (
      <span role="link" aria-disabled="true" title={collapsed ? undefined : `${item.name}: ${why}`} data-tip={collapsed ? `${item.name} · ${why}` : undefined}
        tabIndex={collapsed ? 0 : undefined} className={cls}>
        <span className="mv4-ic"><Icon name={item.icon} /></span>
        <span className="mv4-name">{item.name}<span className="sr-only"> ({why})</span></span>
        <span className="mv4-note"><Icon name="lock" size={13} /></span>
      </span>
    )
  }
  return (
    <Link
      href={item.href}
      data-tip={collapsed ? (count ? `${item.name} · ${count}` : item.name) : undefined}
      aria-label={collapsed ? (count ? `${item.name}, ${count}` : item.name) : undefined}
      onClick={e => {
        onClose?.()
        // The page you're already on: load it fresh, its front page with the latest data (v4.38.2)
        if (active && !e.metaKey && !e.ctrlKey && !e.shiftKey) { e.preventDefault(); window.location.assign(item.href) }
      }}
      aria-current={active ? 'page' : undefined}
      className={cls}
    >
      <span className="mv4-ic"><Icon name={item.icon} />{collapsed && count ? <i className="mv4-dot" /> : null}</span>
      <span className="mv4-name">{item.name}</span>
      {count !== undefined && <span className="mv4-count">{count}</span>}
    </Link>
  )
}

/** Pages where a number means a person is waiting: a folded part shows a dot for them */
const WAITING = ['people', 'bookings', 'applications']

/** Where this browser keeps the menu's open parts */
const OPENED = 'menu-open'

/** With Stays on, Applications shows in the Admin menu only while one is pending (Sonia, 28 Nov) */
const STAYS_MENU = !!process.env.NEXT_PUBLIC_STAY_REQUESTS

export default function MenuV4({ mobileOpen, onClose, role, isLoggedIn, state, collapsed = false, onToggleCollapse }: {
  mobileOpen?: boolean; onClose?: () => void; role: string; isLoggedIn: boolean; state: MenuState
  collapsed?: boolean; onToggleCollapse?: () => void
}) {
  const pathname = usePathname()
  const joined = isLoggedIn && isJoiningOrAbove(role)
  const chatUnread = useChatUnread()
  // Explorers, joining members and visitors get a line under each group (O7)
  const newcomer = state.journey !== 2
  // Their next step moves as they sign values or fill their profile: every save reads the page and this menu again
  // (LiveRefresh). It used to be read again on each new page, which loaded every page twice and forgot the ones already open
  // On a phone the menu opens full, whatever the desktop setting
  const rail = collapsed && !mobileOpen

  // The rail's quick labels: one fixed label beside the hovered or focused icon (the menu clips
  // anything drawn outside it, and the browser's own tooltip takes a second to appear)
  const [tip, setTip] = useState<{ text: string; top: number; left: number } | null>(null)
  const navRef = useRef<HTMLElement>(null)
  const closeRef = useRef<HTMLButtonElement>(null)
  // On a phone, the opened drawer takes the keyboard focus, so Tab and screen readers start in it
  // (Design review: the phone menu is a sheet with no ×, so the sheet itself takes the focus)
  useEffect(() => { if (mobileOpen) (navRef.current)?.focus({ preventScroll: true }) }, [mobileOpen])
  // Design review: the phone's menu sheet closes when you pull it down from its top
  const pull = useRef<number | null>(null)
  const onTouchStart = (e: React.TouchEvent) => { pull.current = mobileOpen && (navRef.current?.scrollTop ?? 0) <= 0 ? e.touches[0].clientY : null }
  const onTouchEnd = (e: React.TouchEvent) => {
    if (pull.current !== null && e.changedTouches[0].clientY - pull.current > 70) onClose?.()
    pull.current = null
  }
  // Pages that are tabs in the phone tab bar (TabBarV4)
  const tabs = new Set(tabKeys(role, isLoggedIn))
  const daily = dailyKeys(role, isLoggedIn)

  // The parts someone opened, remembered by this browser. Read after the first paint, so the server and the browser agree
  const [opened, setOpened] = useState<string[]>([])
  // The part of the page you're on, folded by hand; it opens again on the next page
  const [folded, setFolded] = useState<string | null>(null)
  useEffect(() => { try { setOpened(JSON.parse(localStorage.getItem(OPENED) ?? '[]')) } catch {} }, [])
  useEffect(() => { setFolded(null) }, [pathname])
  const fold = (label: string, isOpen: boolean, here: boolean) => {
    const next = isOpen ? opened.filter(x => x !== label) : [...opened.filter(x => x !== label), label]
    setOpened(next)
    setFolded(isOpen && here ? label : null)
    try { localStorage.setItem(OPENED, JSON.stringify(next)) } catch {}
  }
  const showTip = (e: React.SyntheticEvent) => {
    if (!rail) return
    const el = (e.target as HTMLElement).closest<HTMLElement>('[data-tip]')
    if (!el || !navRef.current?.contains(el)) return setTip(null)
    const r = el.getBoundingClientRect()
    setTip({ text: el.dataset.tip!, top: r.top + r.height / 2, left: navRef.current.getBoundingClientRect().right + 8 })
  }

  const toggle = onToggleCollapse && (
    <button type="button" className="mv4-collapse" onClick={() => { setTip(null); onToggleCollapse() }}
      aria-expanded={!collapsed} aria-label={collapsed ? 'Open the menu, with names' : 'Make the menu slim'}
      data-tip={rail ? 'Open the menu, with names' : undefined} title={rail ? undefined : 'Make the menu slim'}>
      <Icon name="sidebar" size={17} />
      {rail && <span aria-hidden="true">Open</span>}
    </button>
  )

  const countFor = (key: string): number | undefined => {
    if (key === 'dashboard') return (joined && state.counts.tasks) || undefined
    if (key === 'chat') return chatUnread || undefined
    if (key === 'applications') return state.counts.applications || undefined
    if (key === 'bookings' || key === 'places') return state.counts.bookings || undefined
    // Protopia core exception (behind "stays"): stay requests waiting for the team's review (0 for everyone else)
    if (key === 'people') return state.counts.people || undefined
    if (key === 'gaps') return state.counts.gaps || undefined
    return undefined
  }

  // Stay with us as a line in The place, instead of the button
  const stayInList = state.cta?.who === 'member' && !state.cta.stay
  // What this person can open. A visitor's home is About, so Today (which would send them there) isn't listed
  const sees = (i: MenuItem) => (!i.admin || isCircleAdmin(role)) && !(!isLoggedIn && i.key === 'dashboard')
    // The Inbox and Money let in admins only
    && !((i.key === 'inbox' || i.key === 'money') && !isAdmin(role))
    && !(i.key === 'stay' && !stayInList)
    // With joining at once nobody waits for a steward: Applications leaves the menu once none is pending (the page still opens)
    && !((JOIN_AT_ONCE || STAYS_MENU) && i.key === 'applications' && !state.counts.applications)
    // With Stays, Bookings opens for admins and the hospitality lead only: no item that locks
    && !(STAYS_MENU && (i.key === 'bookings' || i.key === 'gaps') && !isAdmin(role) && !state.counts.staysTeam)
  const all = menuGroups(COMMUNITY_NAME).map(g => ({ ...g, items: g.items.filter(sees) }))
  const shown = all.flatMap(g => g.items)
  const groups = all.map(g => ({ ...g, items: g.items.filter(i => !daily.includes(i.key)) }))
  const row = (i: MenuItem) => (
    <Item key={i.key} item={i} active={isMenuActive(i.href, pathname)} locked={!!i.joiningUp && !joined} signedIn={isLoggedIn}
      count={countFor(i.key)} onClose={onClose} collapsed={rail} inTabs={tabs.has(i.key)} />
  )

  return (
    <nav ref={navRef} id="app-menu" aria-label="Menu" tabIndex={-1} onTouchStart={onTouchStart} onTouchEnd={onTouchEnd} className={`app-shell-sidenav menu-v4${mobileOpen ? ' mobile-open' : ''}${rail ? ' mv4--rail' : ''}`}
      onMouseOver={showTip} onMouseMove={e => { if (rail && !tip) showTip(e) }} onFocus={showTip} onMouseLeave={() => setTip(null)} onBlur={() => setTip(null)} onScroll={() => setTip(null)}>
      <div className="mv4-handle" aria-hidden="true" />
      <div className="mv4-top">
        {/* One home per role (design review): About for a visitor, My dashboard once signed in */}
        <Link href={(isLoggedIn ? '/dashboard' : '/')} className="mv4-brand" title={rail ? undefined : COMMUNITY_NAME} data-tip={rail ? COMMUNITY_NAME : undefined} aria-label={rail ? COMMUNITY_NAME : undefined} onClick={onClose}>
          {BRAND_MARK
            ? <img className="mv4-mark mv4-mark--img" src={BRAND_MARK} alt="" aria-hidden="true" />
            : <span className="mv4-mark" aria-hidden="true">{COMMUNITY_NAME.slice(0, 1).toUpperCase()}</span>}
          <span className="mv4-brand__txt"><b>{COMMUNITY_NAME}</b><small>Portal</small></span>
        </Link>
        {toggle}
        <button ref={closeRef} type="button" className="mv4-close" onClick={onClose} aria-label="Close the menu"><Icon name="x" size={16} /></button>
      </div>

      {/* Today shows its own next step (TodayV4), so the menu doesn't repeat it there (O3) */}
      {pathname !== '/dashboard' && <NextStepCard state={state} onClose={onClose} collapsed={rail} />}
      {/* Join the portal / Stay with us / Your stay, as buttons (Sonia, 28 Nov); the Dashboard has its own. Someone who has
          joined and has no stay finds Stay with us under The place (Roux, 28 Dec 2026): most of them live here */}
      {state.cta && !stayInList && pathname !== '/dashboard' && (rail
        ? <Link href={state.cta.stay ? '/stay/me' : '/book'} prefetch={state.cta.stay ? false : undefined} onClick={onClose} className="mv4-next mv4-next--rail" data-tip={state.cta.stay ? `Your stay: ${state.cta.stay.action ?? state.cta.stay.status}` : 'Stay with us'} aria-label={state.cta.stay ? `Your stay: ${state.cta.stay.action ?? state.cta.stay.status}` : 'Stay with us'}><Icon name="bed" size={17} /></Link>
        // The next step above already says what the stay needs: the button stays light (one green thing, #154)
        : <StayButtons cta={state.cta} size="sm" className="mv4-stay" quiet={!!state.next?.stay} />)}

      {/* A phone's top bar has no room for the search, so it stands here, where your thumb is */}
      {mobileOpen && <TopBarSearch role={role} inMenu onGo={onClose} />}

      <div className="mv4-groups">
        <div role="group" aria-label="Every day" className="mv4-group mv4-group--daily">
          {daily.map(k => shown.find(i => i.key === k)).filter(i => !!i).map(row)}
        </div>
        {groups.map(g => {
          if (!g.items.length) return null
          const here = g.items.some(i => isMenuActive(i.href, pathname))
          const flat = rail || !!mobileOpen || newcomer
          const open = flat || (here ? folded !== g.label : opened.includes(g.label))
          const waits = !open && g.items.some(i => WAITING.includes(i.key) && countFor(i.key))
          return (
            <div key={g.label} role="group" aria-label={g.label} className={`mv4-group${flat ? '' : ' mv4-group--folds'}`}>
              {flat ? <div className="mv4-label">{g.label}</div> : (
                <button type="button" className="mv4-part" aria-expanded={open} onClick={() => fold(g.label, open, here)}>
                  <span>{g.label}</span>
                  {waits && <i className="mv4-part__dot" title="Someone is waiting for an answer" />}
                  <Icon name="down" size={15} />
                </button>
              )}
              {newcomer && g.line && !rail && <div className="mv4-line">{g.line}</div>}
              {open && g.items.map(row)}
            </div>
          )
        })}
      </div>

      <div className="mv4-foot">
        {state.me ? (
          <Link href={state.me.username ? `/u/${state.me.username}` : '/profile/edit'} className="mv4-me" onClick={onClose}
            data-tip={rail ? state.me.name : undefined} aria-label={rail ? state.me.name : undefined}>
            {state.me.avatar ? <img loading="lazy" decoding="async" src={state.me.avatar} alt="" className="mv4-av" /> : <span className="mv4-av">{state.me.name.slice(0, 1).toUpperCase()}</span>}
            <span className="mv4-me__txt"><b>{state.me.name}</b><small>{state.me.tier ?? ROLE_LABELS[role] ?? 'Explorer'}</small></span>
            <span className="mv4-me__go"><Icon name="right" size={15} /></span>
          </Link>
        ) : null}
        <Link href="/changelog" className="mv4-version" onClick={onClose}>{VERSION}</Link>
      </div>
      {rail && tip && <span className="mv4-tip" role="presentation" style={{ top: tip.top, left: tip.left }}>{tip.text}</span>}
    </nav>
  )
}
