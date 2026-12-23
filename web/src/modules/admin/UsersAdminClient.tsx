'use client'
import { useServerState } from '@/core/lib/use-server-state'
import { useState } from 'react'
import { createClient } from '@/core/lib/supabase/client'
import { useCircles } from '@/core/components/CirclesProvider'
import type { CircleSlug } from '@/core/lib/circles'
import { Button, Card, Chip, ChipRow, IconTile, List, ListRow, PageHeader, SectionHead, Icon, type IconName } from '@/core/components/v4'

export interface AdminUserRow {
  id: string
  username: string | null
  first_name: string | null
  last_name: string | null
  role: string | null
  lead_circles: string[] | null
  /** false = added by an admin and waiting: not in Members yet */
  approved?: boolean | null
  created_at: string
}

const ROLES = [
  { value: 'explorer',     label: 'Explorer',     color: 'var(--ink-3)' },
  { value: 'joining',      label: 'Joining',      color: 'var(--m5)' },
  { value: 'member',       label: 'Member',       color: 'var(--m9)' },
  { value: 'advisor',      label: 'Advisor',      color: 'var(--m8)' },
  { value: 'project_lead', label: 'Task lead', color: 'var(--m7)' },
  { value: 'circle_lead',  label: 'Circle lead',  color: 'var(--m4)' },
  { value: 'admin',        label: 'Admin',        color: '#dc2626' },
]

/** What each role can do (CLAUDE.md › Member role journey; words from LEXICON.md). Shown on Permissions in v4. */
const ROLE_CAN: Record<string, string> = {
  explorer: 'Invited. Reads About, the members and the calendar.',
  joining: 'Finished joining. Edits their profile, offers help on tasks, suggests tasks, books amenities.',
  member: 'One accepted agreement or an active task. Votes in Governance and earns achievements.',
  advisor: 'A member who reviews Governance proposals with the admins.',
  project_lead: 'A member who manages their own tasks on the board.',
  circle_lead: 'A member who manages the circles they lead: tasks, Blueprint, join applications, agreements, bookings.',
  admin: 'Changes everything, including everyone’s role.',
}

/** Settings only admins change (they live where they're used; this is the one place that lists them). */
const PLATFORM_SETTINGS: { href: string; icon: IconName; title: string; text: string }[] = [
  { href: '/about?step=branding', icon: 'image', title: 'Look and feel', text: 'Logo and banner image' },
  { href: '/about?step=circles', icon: 'circles', title: 'Circles', text: 'Add, rename or retire circles' },
  { href: '/about?step=documents', icon: 'file', title: 'Documents', text: 'What the assistant answers from' },
  { href: '/about?step=s1.4', icon: 'heart', title: 'Community values', text: 'What people sign when they join' },
  { href: '/about?edit=1', icon: 'book', title: 'The Blueprint', text: 'The plan behind About' },
]

function userDisplayName(u: AdminUserRow): string {
  const fl = [u.first_name, u.last_name].filter(Boolean).join(' ').trim()
  return fl || u.username || 'Unnamed user'
}

export default function UsersAdminClient({ initialUsers, openQuestions = 0, circleUnits = [], initialMemberOf = {}, title = 'Users', readOnly = false, embedded = false }: {
  initialUsers: AdminUserRow[]; openQuestions?: number
  /** "Permissions" in the v4 menu; circle leads see it read-only (only admins change roles and circles) */
  title?: string; readOnly?: boolean
  /** Inside People › Roles (with Stays on): no page header of its own */
  embedded?: boolean
  /** Each circle's org-chart unit, and the circles each person is a member of (v4.35.0) */
  circleUnits?: { id: string; circle: string }[]
  initialMemberOf?: Record<string, string[]>
}) {
  const circles = useCircles()
  const supabase = createClient()
  const [users, setUsers] = useServerState<AdminUserRow[]>(initialUsers)
  const [filter, setFilter] = useState('')
  const [savingId, setSavingId] = useState<string | null>(null)
  const [savedId, setSavedId] = useState<string | null>(null)
  const [errorId, setErrorId] = useState<{ id: string; msg: string } | null>(null)
  const [memberOf, setMemberOf] = useServerState(initialMemberOf)

  // Member of a circle: saved straight away (it isn't part of the role's Save)
  async function toggleMember(id: string, circle: CircleSlug) {
    if (readOnly) return
    const unit = circleUnits.find(u => u.circle === circle)
    if (!unit) return
    const isIn = (memberOf[id] ?? []).includes(circle)
    setMemberOf(prev => ({ ...prev, [id]: isIn ? (prev[id] ?? []).filter(c => c !== circle) : [...(prev[id] ?? []), circle] }))
    const { error } = isIn
      ? await supabase.from('org_unit_members').delete().eq('unit_id', unit.id).eq('user_id', id)
      : await supabase.from('org_unit_members').insert({ unit_id: unit.id, user_id: id, role: 'member' })
    if (error) {
      setMemberOf(prev => ({ ...prev, [id]: isIn ? [...(prev[id] ?? []), circle] : (prev[id] ?? []).filter(c => c !== circle) }))
      setErrorId({ id, msg: error.message })
    }
  }

  const filtered = users.filter(u => {
    if (!filter.trim()) return true
    const q = filter.toLowerCase()
    return (
      (u.username ?? '').toLowerCase().includes(q) ||
      (u.first_name ?? '').toLowerCase().includes(q) ||
      (u.last_name ?? '').toLowerCase().includes(q) ||
      (u.role ?? '').toLowerCase().includes(q)
    )
  })

  function updateLocal(id: string, patch: Partial<AdminUserRow>) {
    setUsers(prev => prev.map(u => u.id === id ? { ...u, ...patch } : u))
  }

  async function saveUser(id: string) {
    const u = users.find(x => x.id === id)
    if (!u) return
    setSavingId(id)
    setErrorId(null)
    const { error } = await supabase.from('user_profiles').update({
      role: u.role ?? 'explorer',
      lead_circles: u.lead_circles ?? [],
    }).eq('id', id)
    setSavingId(null)
    if (error) {
      setErrorId({ id, msg: error.message })
    } else {
      setSavedId(id)
      setTimeout(() => setSavedId(s => s === id ? null : s), 2200)
    }
  }

  // Approve someone an admin added: from then on they show in Members. Saved straight away.
  async function approveUser(id: string) {
    setSavingId(id)
    setErrorId(null)
    const { error } = await supabase.from('user_profiles').update({ approved: true }).eq('id', id)
    setSavingId(null)
    if (error) setErrorId({ id, msg: error.message })
    else updateLocal(id, { approved: true })
  }

  function toggleCircle(id: string, pillar: CircleSlug) {
    const u = users.find(x => x.id === id)
    if (!u) return
    const current = u.lead_circles ?? []
    const next = current.includes(pillar)
      ? current.filter(c => c !== pillar)
      : [...current, pillar]
    updateLocal(id, { lead_circles: next })
  }

  // Admin › Permissions: the shared building blocks
  return <PermissionsV4 {...{ title, embedded, users, filtered, filter, setFilter, readOnly, openQuestions, circles, circleUnits, memberOf, toggleMember, toggleCircle, updateLocal, saveUser, approveUser, savingId, savedId, errorId }} />
}

/* ─── Admin › Permissions in the v4 look ─────────────────────────── */

function PermissionsV4({ title, embedded, users, filtered, filter, setFilter, readOnly, openQuestions, circles, circleUnits, memberOf, toggleMember, toggleCircle, updateLocal, saveUser, approveUser, savingId, savedId, errorId }: {
  title: string; embedded?: boolean; users: AdminUserRow[]; filtered: AdminUserRow[]; filter: string; setFilter: (v: string) => void; readOnly: boolean; openQuestions: number
  circles: ReturnType<typeof useCircles>; circleUnits: { id: string; circle: string }[]; memberOf: Record<string, string[]>
  toggleMember: (id: string, c: CircleSlug) => void; toggleCircle: (id: string, c: CircleSlug) => void
  updateLocal: (id: string, patch: Partial<AdminUserRow>) => void; saveUser: (id: string) => void; approveUser: (id: string) => void
  savingId: string | null; savedId: string | null; errorId: { id: string; msg: string } | null
}) {
  const [roleFilter, setRoleFilter] = useState<string | null>(null)
  const [explain, setExplain] = useState(false)
  const count = (r: string) => users.filter(u => (u.role ?? 'explorer') === r).length
  const waiting = users.filter(u => u.approved === false).length
  const shown = filtered.filter(u => roleFilter === 'waiting' ? u.approved === false : !roleFilter || (u.role ?? 'explorer') === roleFilter)

  return (
    <div className={embedded ? undefined : 'v4-page'}>
      {embedded ? (
        <div className="v4-toolbar">
          <p className="sty-quiet" style={{ margin: 0, flex: 1 }}>{readOnly ? <>Everyone’s role and circles. <b>Only admins change them.</b></> : <>Each person’s role, the circles they lead and the circles they’re in. <b>{users.length} people.</b></>}</p>
          {!readOnly && <Button size="sm" variant="secondary" href="/admin/questions" icon="chat">Join questions{openQuestions ? ` · ${openQuestions}` : ''}</Button>}
        </div>
      ) : <PageHeader
        eyebrow="Admin"
        title={title}
        subtitle={readOnly
          ? <>Everyone’s role and circles. <b>Only admins change them.</b></>
          : <>Each person’s role, the circles they lead and the circles they’re in. <b>{users.length} people.</b></>}
        actions={!readOnly ? <Button variant="secondary" href="/admin/questions" icon="chat">Questions{openQuestions ? ` · ${openQuestions}` : ''}</Button> : undefined}
      />}

      <div className="v4-toolbar">
        <ChipRow>
          <Chip on={roleFilter === null} onClick={() => setRoleFilter(null)} count={users.length}>Everyone</Chip>
          {ROLES.filter(r => count(r.value) > 0).map(r => (
            <Chip key={r.value} on={roleFilter === r.value} onClick={() => setRoleFilter(r.value)} count={count(r.value)}>{r.label}</Chip>
          ))}
          {waiting > 0 && <Chip on={roleFilter === 'waiting'} onClick={() => setRoleFilter('waiting')} count={waiting}>Waiting for approval</Chip>}
        </ChipRow>
        <label className="v4-search">
          <Icon name="search" size={16} />
          <input value={filter} onChange={e => setFilter(e.target.value)} placeholder="Search people" aria-label="Search people" />
        </label>
      </div>

      <p className="v4-more" style={{ textAlign: 'left', margin: '0 0 10px' }}>
        <button type="button" className="v4-btn v4-btn--quiet" onClick={() => setExplain(v => !v)}>{explain ? 'Hide' : 'What can each role do?'}</button>
      </p>
      {explain && (
        <List>
          {ROLES.map(r => <ListRow key={r.value} title={r.label} meta={ROLE_CAN[r.value]} />)}
        </List>
      )}

      <div className="v4-people">
        {shown.map(u => {
          const role = u.role ?? 'explorer'
          const leads = u.lead_circles ?? []
          const inCircles = memberOf[u.id] ?? []
          const err = errorId?.id === u.id ? errorId.msg : null
          return (
            <Card key={u.id} className="v4-person">
              <div className="v4-person__top">
                <span className="v4-avatar">{(u.first_name || u.username || '?').slice(0, 1).toUpperCase()}</span>
                <div className="v4-person__who">
                  <b>{userDisplayName(u)}</b>
                  <small>@{u.username ?? '—'}</small>
                </div>
                {readOnly ? (
                  <span className="v4-tag">{ROLES.find(r => r.value === role)?.label ?? role}</span>
                ) : (
                  <>
                    <select className="v4-select" value={role} aria-label={`Role of ${userDisplayName(u)}`} onChange={e => updateLocal(u.id, { role: e.target.value })}>
                      {ROLES.map(r => <option key={r.value} value={r.value}>{r.label}</option>)}
                    </select>
                    <Button size="sm" onClick={() => saveUser(u.id)} disabled={savingId === u.id}>
                      {savingId === u.id ? 'Saving…' : savedId === u.id ? 'Saved' : 'Save'}
                    </Button>
                  </>
                )}
              </div>
              {u.approved === false && (
                <div className="v4-person__line">
                  <small>Not in Members yet</small>
                  {!readOnly && <Button size="sm" variant="secondary" onClick={() => approveUser(u.id)} disabled={savingId === u.id}>Approve</Button>}
                </div>
              )}
              {role === 'circle_lead' && (
                <div className="v4-person__line">
                  <small>Leads</small>
                  {circles.slugs.filter(c => !readOnly || leads.includes(c)).map(c => (
                    <button key={c} type="button" disabled={readOnly} aria-pressed={leads.includes(c)}
                      className={`v4-tag${leads.includes(c) ? ' v4-tag--on' : ''}`} onClick={() => toggleCircle(u.id, c)}>
                      <span className="v4-dot" style={{ background: circles.meta(c).color }} />{circles.meta(c).label}
                    </button>
                  ))}
                  {!readOnly && <small className="v4-muted">Save to keep</small>}
                </div>
              )}
              {circleUnits.length > 0 && (
                <div className="v4-person__line">
                  <small>Member of</small>
                  {circles.slugs.filter(c => circleUnits.some(x => x.circle === c) && (!readOnly || inCircles.includes(c))).map(c => (
                    <button key={c} type="button" disabled={readOnly} aria-pressed={inCircles.includes(c)}
                      className={`v4-tag${inCircles.includes(c) ? ' v4-tag--in' : ' v4-tag--out'}`} onClick={() => toggleMember(u.id, c)}
                      title={readOnly ? undefined : inCircles.includes(c) ? `Remove from ${circles.meta(c).label}` : `Add to ${circles.meta(c).label}`}>
                      <span className="v4-dot" style={{ background: circles.meta(c).color }} />{circles.meta(c).label}
                    </button>
                  ))}
                  {readOnly && inCircles.length === 0 && <small className="v4-muted">No circle yet</small>}
                </div>
              )}
              {err && <p className="v4-error">{err}</p>}
            </Card>
          )
        })}
        {shown.length === 0 && <p className="v4-muted" style={{ textAlign: 'center', padding: 24 }}>Nobody matches that.</p>}
      </div>

      {!readOnly && (
        <>
          <SectionHead title="Community settings" />
          <p className="v4-prose v4-muted" style={{ marginBottom: 10 }}>Only admins change these. Each one opens where it lives.</p>
          <List>
            {PLATFORM_SETTINGS.map(x => (
              <ListRow key={x.href} href={x.href} lead={<IconTile name={x.icon} tone="violet" />} title={x.title} meta={x.text} trail={<Icon name="right" />} />
            ))}
          </List>
        </>
      )}
    </div>
  )
}
