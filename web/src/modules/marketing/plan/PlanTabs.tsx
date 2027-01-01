import Link from 'next/link'

/** The two halves of marketing: what we have, and when it goes out */
export default function PlanTabs({ at }: { at: 'assets' | 'plan' }) {
  return (
    <nav className="mkt-tabs v4-seg v4-seg--links" aria-label="Marketing">
      <Link href="/marketing" prefetch={false} className={at === 'assets' ? 'on' : undefined} aria-current={at === 'assets' ? 'page' : undefined}>Assets</Link>
      <Link href="/marketing/plan" prefetch={false} className={at === 'plan' ? 'on' : undefined} aria-current={at === 'plan' ? 'page' : undefined}>Posting plan</Link>
    </nav>
  )
}
