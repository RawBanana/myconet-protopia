import Link from 'next/link'
import LanguagePicker from '@/core/components/LanguagePicker'
import { COMMUNITY_NAME } from '@/core/lib/instance'
import '../book.css'

const BRAND_MARK = process.env.NEXT_PUBLIC_BRAND_MARK || ''

/**
 * Booking a stay and the private link, on their own: no menu, tab bar or assistant (the booking link "opens on its
 * own", proposal module A). The community's mark, "About <community>" for anyone who wants to read more (new tab, so
 * the booking stays), and "Sign in" or a way back to the Dashboard.
 */
export default function StaysShell({ children, isLoggedIn, pathname }: { children: React.ReactNode; isLoggedIn: boolean; pathname: string }) {
  return (
    <div className="sx">
      <header className="sx-top">
        <Link href={isLoggedIn ? '/dashboard' : '/'} className="sx-brand">
          {BRAND_MARK ? <img src={BRAND_MARK} alt="" aria-hidden="true" /> : null}
          <span>{COMMUNITY_NAME}</span>
        </Link>
        <nav className="sx-links">
          <LanguagePicker signedIn={isLoggedIn} />
          <a href="/about" target="_blank" rel="noopener">About {COMMUNITY_NAME}</a>
          {isLoggedIn
            ? <Link href="/dashboard" className="sx-strong">The portal</Link>
            : <Link href={`/auth/login?redirectTo=${encodeURIComponent(pathname)}`} className="sx-strong">Sign in</Link>}
        </nav>
      </header>
      <main className="sx-main">{children}</main>
    </div>
  )
}
