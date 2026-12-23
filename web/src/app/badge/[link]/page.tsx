import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { cache } from 'react'
import { Button } from '@/core/components/v4'
import { createClient } from '@/core/lib/supabase/server'
import { COMMUNITY_DESCRIPTION, COMMUNITY_NAME } from '@/core/lib/instance'
import { fmtDate } from '@/core/lib/format'
import { STAYS_ON } from '@/modules/m20-stays/lib/config'
import { BadgeArt } from '@/modules/m08-contributions/BadgeArt'
import { badgeName, darker } from '@/modules/m08-contributions/badge-art'
import { loadSharedBadge } from '@/modules/m08-contributions/badges'
import '@/modules/m08-contributions/badges.css'

const BRAND_MARK = process.env.NEXT_PUBLIC_BRAND_MARK || ''

const load = cache(async (link: string) => loadSharedBadge(await createClient(), link))

/** What WhatsApp, Instagram, LinkedIn… show for the link. Search engines are asked to stay away: it's a person's page */
export async function generateMetadata({ params }: { params: Promise<{ link: string }> }): Promise<Metadata> {
  const { link } = await params
  const b = await load(link)
  if (!b) return { title: COMMUNITY_NAME, robots: { index: false } }
  const title = `${b.name} earned ${badgeName(b)} at ${COMMUNITY_NAME}`
  const image = { url: `/badge/${link}/image`, width: 1200, height: 630, alt: title }
  return {
    title, description: b.description, robots: { index: false },
    openGraph: { type: 'website', siteName: COMMUNITY_NAME, title, description: b.description, url: `/badge/${link}`, images: [image] },
    twitter: { card: 'summary_large_image', title, description: b.description, images: [image] },
  }
}

/** A badge its person chose to share: the badge, their words for who they are, and the way to Protopia. No portal around it */
export default async function SharedBadgePage({ params }: { params: Promise<{ link: string }> }) {
  const b = await load((await params).link)
  if (!b) notFound()
  return (
    <div className="bdgp" style={{ '--bdg-deep': darker(b.color, 0.45) } as React.CSSProperties}>
      <header className="bdgp-top"><Link href="/">{BRAND_MARK && <img src={BRAND_MARK} alt="" />}{COMMUNITY_NAME}</Link></header>
      <main className="bdgp-main">
        <BadgeArt glyph={b.glyph} color={b.color} size={220} />
        <h1>{badgeName(b)}</h1>
        <p className="bdgp-who">{b.name} earned this at {COMMUNITY_NAME}</p>
        {b.reason ? <blockquote>“{b.reason}”</blockquote> : <p className="bdgp-what">{b.description}</p>}
        <p className="bdgp-date">{fmtDate(b.earned_at, 'monthYear')}</p>
      </main>
      <footer className="bdgp-foot">
        <h2>Come and earn yours</h2>
        {COMMUNITY_DESCRIPTION && <p>{COMMUNITY_DESCRIPTION}.</p>}
        <div className="bdg-acts">
          <Button href={STAYS_ON ? '/book?via=badge' : '/join'}>{STAYS_ON ? 'Plan a stay' : 'Join us'}</Button>
          <Button variant="secondary" href="/about">About {COMMUNITY_NAME}</Button>
        </div>
      </footer>
    </div>
  )
}
