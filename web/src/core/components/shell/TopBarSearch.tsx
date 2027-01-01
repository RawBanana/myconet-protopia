'use client'

import { Icon, InlineIcon } from '@/core/components/v4'
import { useEffect, useMemo, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { createClient } from '@/core/lib/supabase/client'
import { useCircles } from '@/core/components/CirclesProvider'
import { menuGroups } from '@/core/lib/nav'
import { moduleOn } from '@/core/lib/modules'
import { isAdmin, isCircleAdmin, isJoiningOrAbove } from '@/core/lib/roles'
import { fits, mayOpen, PLACES, WORDS } from '@/core/lib/places'
import { COMMUNITY_NAME } from '@/core/lib/instance'
import { ASK_EVENT } from '@/modules/assistant/AssistantChat'
import { LISTED } from '@/core/lib/listed'
import { fmtDate } from '@/core/lib/format'
import { tr } from '@/core/i18n/current'

/**
 * Search, in the top bar and in the phone's menu: every page by its name or another word for it, and what people come to do
 * before anything is typed (Roux, 28 Dec 2026), members, projects, proposals, events and circles, each
 * fetched with the viewer's own session (RLS decides what they may see). The last
 * result always hands the question to the "Ask <community>" assistant.
 * ⌘K / Ctrl+K focuses it; arrows move; Enter opens; Esc closes.
 */

interface Hit { group: string; label: string; detail?: string; href?: string; ask?: string }

const MENU = menuGroups(COMMUNITY_NAME).flatMap(g => g.items.map(i => ({ ...i, under: g.label })))

/** In English, and in the reader's own language */
const fit = (name: string, words: string, term: string) => Math.max(fits(name, words, term), fits(tr(name), tr(words), term))

/** The pages this person can open, best fit first: the menu's own, then the pages inside them (core/lib/places.ts) */
function pagesFor(term: string, role: string): Hit[] {
  const can = { team: isCircleAdmin(role), admin: isAdmin(role) }
  // Bookings and Data gaps let in admins (and the hospitality lead, who has them in the menu); the Inbox and Money admins only
  const own = MENU.filter(i => (!i.admin || can.team) && (can.admin || !['inbox', 'money', 'bookings', 'gaps'].includes(i.key)))
    .map(i => ({ name: i.name, href: i.href, under: i.under, fit: fit(i.name, WORDS[i.key] ?? '', term) + .5 }))
  const inner = PLACES.filter(p => mayOpen(p.who, can) && (!p.module || moduleOn(p.module)))
    .map(p => ({ name: p.name, href: p.href, under: p.under, fit: fit(p.name, p.words ?? '', term) }))
  return [...own, ...inner].filter(p => p.fit >= 1).sort((a, b) => b.fit - a.fit).slice(0, 7)
    .map(p => ({ group: 'Pages', label: p.name, detail: p.under, href: p.href }))
}

/** Before anything is typed: what people come to do */
const actsFor = (role: string): Hit[] => {
  const can = { team: isCircleAdmin(role), admin: isAdmin(role) }
  return PLACES.filter(p => p.act && mayOpen(p.who, can) && (!p.module || moduleOn(p.module)))
    .map(p => ({ group: 'Do', label: p.name, detail: p.under, href: p.href }))
}

export default function TopBarSearch({ role = '', inMenu = false, onGo }: {
  /** Empty when signed out: only the pages everyone reads */
  role?: string
  /** In the phone's menu sheet: full width, the results push the menu down instead of floating over it */
  inMenu?: boolean
  onGo?: () => void
}) {
  const router = useRouter()
  const circles = useCircles()
  const [q, setQ] = useState('')
  const [open, setOpen] = useState(false)
  const [hits, setHits] = useState<Hit[]>([])
  const [active, setActive] = useState(0)
  const inputRef = useRef<HTMLInputElement>(null)
  const boxRef = useRef<HTMLDivElement>(null)

  // ⌘K / Ctrl+K from anywhere
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); inputRef.current?.focus(); setOpen(true) }
    }
    const onClick = (e: MouseEvent) => { if (!boxRef.current?.contains(e.target as Node)) setOpen(false) }
    window.addEventListener('keydown', onKey)
    window.addEventListener('mousedown', onClick)
    return () => { window.removeEventListener('keydown', onKey); window.removeEventListener('mousedown', onClick) }
  }, [])

  // Instant matches (pages, circles); database matches after a short pause in typing
  const local = useMemo<Hit[]>(() => {
    const term = q.trim().toLowerCase()
    if (!term) return []
    return [
      ...pagesFor(term, role),
      ...circles.list.filter(c => c.name.toLowerCase().includes(term)).map(c => ({ group: 'Circles', label: `${c.emoji} ${c.name}`, href: '/circles' })),
    ]
  }, [q, circles, role])

  useEffect(() => {
    const term = q.trim()
    if (term.length < 2) { setHits([]); return }
    let cancelled = false
    const t = setTimeout(async () => {
      const supabase = createClient()
      // Commas and brackets would break the filter syntax, so search on the plain words
      const like = `%${term.replace(/[%_,()]/g, ' ').trim()}%`
      const [members, projects, proposals, events] = await Promise.all([
        supabase.from('user_profiles').select('username, first_name, headline').match(LISTED).or(`username.ilike.${like},first_name.ilike.${like},headline.ilike.${like}`).limit(5),
        supabase.from('projects').select('id, title, status').ilike('title', like).limit(5),
        supabase.from('proposals').select('id, title, status').ilike('title', like).limit(4),
        supabase.from('events').select('id, title, starts_at').ilike('title', like).order('starts_at', { ascending: false }).limit(4),
      ])
      if (cancelled) return
      setHits([
        ...(members.data ?? []).map(m => ({ group: 'Members', label: m.first_name || m.username, detail: m.headline ?? `@${m.username}`, href: `/u/${m.username}` })),
        ...(projects.data ?? []).map(p => ({ group: 'Tasks', label: p.title, detail: p.status?.replace('_', ' '), href: `/operations/${p.id}` })),
        ...(proposals.data ?? []).map(p => ({ group: 'Proposals', label: p.title, detail: p.status, href: '/governance' })),
        ...(events.data ?? []).map(e => ({ group: 'Calendar', label: e.title, detail: fmtDate(e.starts_at, 'weekday', { yearIfOther: true }), href: `/calendar?event=${e.id}` })),
      ])
    }, 200)
    return () => { cancelled = true; clearTimeout(t) }
  }, [q])

  const results: Hit[] = q.trim() ? [...local, ...hits, { group: 'Ask', label: `Ask ${COMMUNITY_NAME}: “${q.trim()}”`, ask: q.trim() }] : role && isJoiningOrAbove(role) ? actsFor(role) : []
  useEffect(() => { setActive(0) }, [q])

  const choose = (h: Hit | undefined) => {
    if (!h) return
    setOpen(false); setQ('')
    inputRef.current?.blur()
    if (h.ask) window.dispatchEvent(new CustomEvent(ASK_EVENT, { detail: h.ask }))
    else if (h.href) router.push(h.href)
    onGo?.()
  }

  return (
    <div ref={boxRef} className={inMenu ? 'mv4-search' : 'topbar-search'} style={inMenu ? undefined : { flex: 1, maxWidth: 420, marginLeft: 16, position: 'relative' }}>
      <div style={{
        display: 'flex', alignItems: 'center', gap: 8, padding: '8px 12px', borderRadius: 999,
        border: `1px solid ${open ? 'var(--accent-color)' : 'var(--rule)'}`, background: open ? 'var(--surface)' : 'var(--bg-2)', color: 'var(--ink-3)',
      }}>
        {/* Design review: the set's search icon instead of a hand-made one */}
        <Icon name="search" size={16} />
        <input ref={inputRef} value={q} placeholder={inMenu ? 'Find a page, person or task' : 'Find a page, person, task or event, or ask a question'}
          aria-label="Search" role="combobox" aria-expanded={open && results.length > 0}
          onChange={e => { setQ(e.target.value); setOpen(true) }} onFocus={() => setOpen(true)}
          onKeyDown={e => {
            if (e.key === 'ArrowDown') { e.preventDefault(); setActive(a => Math.min(a + 1, results.length - 1)) }
            else if (e.key === 'ArrowUp') { e.preventDefault(); setActive(a => Math.max(a - 1, 0)) }
            else if (e.key === 'Enter') { e.preventDefault(); choose(results[active]) }
            else if (e.key === 'Escape') { setOpen(false); inputRef.current?.blur() }
          }}
          style={{ flex: 1, minWidth: 0, border: 'none', outline: 'none', background: 'transparent', color: 'var(--ink)', fontSize: inMenu ? 16 : 13 }} />
        {!inMenu && <span style={{ fontFamily: 'var(--mono)', fontSize: 10.5, color: 'var(--ink-4)', padding: '1px 5px', border: '1px solid var(--rule)', borderRadius: 4, flexShrink: 0 }}>⌘K</span>}
      </div>

      {open && results.length > 0 && (
        <div role="listbox" style={inMenu ? { padding: '6px 0' } : {
          position: 'absolute', top: 'calc(100% + 6px)', left: 0, right: 0, zIndex: 60, maxHeight: 420, overflowY: 'auto',
          background: 'var(--surface)', border: '1px solid var(--rule)', borderRadius: 12, boxShadow: '0 12px 32px rgba(0,0,0,.14)', padding: 6,
        }}>
          {results.map((h, i) => (
            <div key={`${h.group}-${i}`}>
              {(i === 0 || results[i - 1].group !== h.group) && h.group !== 'Ask' && (
                <div style={{ fontFamily: 'var(--mono)', fontSize: 9.5, letterSpacing: '0.1em', textTransform: 'uppercase', color: 'var(--ink-4)', padding: '8px 10px 4px' }}>{h.group}</div>
              )}
              <div role="option" aria-selected={i === active} onMouseEnter={() => setActive(i)} onMouseDown={e => { e.preventDefault(); choose(h) }}
                style={{
                  display: 'flex', alignItems: 'baseline', gap: 8, padding: '8px 10px', borderRadius: 8, cursor: 'pointer',
                  background: i === active ? 'var(--bg-2)' : 'transparent', borderTop: h.group === 'Ask' ? '1px solid var(--rule-soft)' : undefined, marginTop: h.group === 'Ask' ? 4 : 0,
                }}>
                <span style={{ fontSize: 13.5, fontWeight: h.group === 'Ask' ? 700 : 500, color: h.group === 'Ask' ? 'var(--accent-color)' : 'var(--ink)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  {h.group === 'Ask' && <InlineIcon name="chat" />}{h.label}
                </span>
                {h.detail && <span style={{ fontSize: 11.5, color: 'var(--ink-3)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', flexShrink: 1, minWidth: 0 }}>{h.detail}</span>}
              </div>
            </div>
          ))}
          {q.trim().length >= 2 && hits.length === 0 && local.length === 0 && (
            <div style={{ fontSize: 12, color: 'var(--ink-3)', padding: '6px 10px' }}>No direct matches. Try asking instead ↑</div>
          )}
        </div>
      )}
    </div>
  )
}
