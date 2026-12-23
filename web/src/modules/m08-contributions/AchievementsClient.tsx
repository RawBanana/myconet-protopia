'use client'
import { useState } from 'react'
import { Button, EmptyState, ListRow, List, PageHeader, SectionHead } from '@/core/components/v4'
import { fmtDate } from '@/core/lib/format'
import { BadgeArt } from './BadgeArt'
import { badgeName } from './badge-art'
import type { Award, Badge, GivenAward } from './badges'
import { ShareBadge } from './ShareBadge'
import { EditBadge, GiveBadge, TakeBack } from './GiveBadge'
import './badges.css'

export interface Person { id: string; name: string; username: string }

/** Where a badge that's earned by itself starts */
const GO: Record<string, { href: string; label: string }> = {
  profile_complete: { href: '/profile/edit', label: 'Edit profile' },
  community_joiner: { href: '/join', label: 'Join' },
  community_member: { href: '/operations', label: 'Open Operations' },
  been_here: { href: '/book', label: 'Plan a stay' },
  one_month: { href: '/book', label: 'Plan a stay' },
}

type Open = { kind: 'share'; id: string } | { kind: 'give' } | { kind: 'edit'; key: string | null } | { kind: 'back'; award: GivenAward } | null

export default function AchievementsClient({ signedIn, badges, mine, points, firstName, given, people }: {
  signedIn: boolean; badges: Badge[]; mine: Award[]; points: number | null; firstName: string
  /** Admins only */
  given: GivenAward[] | null; people: Person[] | null
}) {
  const [open, setOpen] = useState<Open>(null)
  const close = () => setOpen(null)
  const byKey = new Map(badges.map(b => [b.key, b]))
  const have = mine.flatMap(a => { const b = byKey.get(a.badge_key); return b ? [{ a, b }] : [] })
  const todo = badges.filter(b => b.active && !mine.some(a => a.badge_key === b.key))
  const sharing = open?.kind === 'share' ? have.find(h => h.a.id === open.id) : undefined

  return (
    <div className="v4-page bdg">
      <PageHeader eyebrow="You" title="Achievements" subtitle="Badges you earn here, and can share with your friends."
        actions={people ? <Button icon="gift" onClick={() => setOpen({ kind: 'give' })}>Give a badge</Button> : undefined} />
      {points !== null && <p className="bdg-points">Your points: <b>{points}</b></p>}

      {!signedIn && (
        <div className="v4-card bdg-visitor">
          <span>Create an account to start earning badges.</span>
          <span className="bdg-acts"><Button href="/auth/login?mode=register">Create account</Button><Button variant="secondary" href="/auth/login">Sign in</Button></span>
        </div>
      )}

      {signedIn && (
        <section>
          <SectionHead title="Your badges" />
          {have.length === 0
            ? <EmptyState icon="badge" title="No badges yet" text="The first ones are below: finish joining, or come and stay." />
            : (
              <ul className="bdg-grid">
                {have.map(({ a, b }) => (
                  <li key={a.id} className="v4-card bdg-card">
                    <BadgeArt glyph={b.glyph} color={b.color} size={112} />
                    <h3>{badgeName({ title: b.title, edition: a.edition })}</h3>
                    <p>{a.reason || b.description}</p>
                    <small>{fmtDate(a.awarded_at, 'year')}{a.shared_at ? ' · Public' : ' · Only you'}</small>
                    <Button size="sm" variant={a.shared_at ? 'secondary' : 'primary'} icon="link" onClick={() => setOpen({ kind: 'share', id: a.id })}>Share</Button>
                  </li>
                ))}
              </ul>
            )}
        </section>
      )}

      {todo.length > 0 && (
        <section>
          <SectionHead title={signedIn ? 'Still to earn' : 'Badges people earn here'} />
          <List>
            {todo.map(b => (
              <ListRow key={b.key} lead={<BadgeArt glyph={b.glyph} color={b.color} size={44} off={signedIn} />} title={b.title} meta={b.hint || b.description}
                trail={signedIn && b.how === 'earned' && GO[b.key] ? <Button size="sm" variant="secondary" href={GO[b.key].href}>{GO[b.key].label}</Button> : undefined} />
            ))}
          </List>
        </section>
      )}

      {given && (
        <section>
          <SectionHead title="Given by the team" />
          {given.length === 0
            ? <p className="v4-hint">Nobody has been given a badge yet. The person sees it in their bell and decides whether to share it.</p>
            : (
              <List>
                {given.map(a => {
                  const b = byKey.get(a.badge_key)
                  return b && (
                    <ListRow key={a.id} lead={<BadgeArt glyph={b.glyph} color={b.color} size={44} />} title={`${a.who} · ${badgeName({ title: b.title, edition: a.edition })}`}
                      meta={[fmtDate(a.awarded_at, 'year'), a.shared_at ? 'Shared' : null, a.reason].filter(Boolean).join(' · ')}
                      trail={<Button size="sm" variant="quiet" onClick={() => setOpen({ kind: 'back', award: a })}>Take back</Button>} />
                  )
                })}
              </List>
            )}
        </section>
      )}

      {people && (
        <section>
          <div className="v4-sec"><h2>Badges the team gives</h2><button type="button" className="bdg-link" onClick={() => setOpen({ kind: 'edit', key: null })}>+ Add badge</button></div>
          <List>
            {badges.filter(b => b.how === 'given').map(b => (
              <ListRow key={b.key} lead={<BadgeArt glyph={b.glyph} color={b.color} size={44} off={!b.active} />} title={b.title}
                meta={b.active ? b.description : 'Not given any more'}
                trail={<Button size="sm" variant="secondary" icon="pencil" onClick={() => setOpen({ kind: 'edit', key: b.key })}>Edit</Button>} />
            ))}
          </List>
        </section>
      )}

      {sharing && <ShareBadge award={sharing.a} badge={sharing.b} firstName={firstName} onClose={close} />}
      {open?.kind === 'give' && people && <GiveBadge badges={badges.filter(b => b.active && b.how === 'given')} people={people} onClose={close} />}
      {open?.kind === 'edit' && <EditBadge badge={open.key ? byKey.get(open.key) ?? null : null} onClose={close} />}
      {open?.kind === 'back' && <TakeBack award={open.award} name={badgeName({ title: byKey.get(open.award.badge_key)?.title ?? 'this badge', edition: open.award.edition })} onClose={close} />}
    </div>
  )
}
