/**
 * Protopia's account emails (Supabase Auth › Email templates), in the same look and words as the booking's emails
 * (web/src/modules/m20-stays/lib/email-layout.ts). Sonia, 11 Dec: "Yes, reword them" (they were Supabase's plain
 * defaults). Supabase fills in the {{ … }} parts when it sends one.
 *
 * Render:  cd web && node -e "require('esbuild').buildSync({entryPoints:['../instance/auth-emails/build.ts'],bundle:true,
 *          platform:'node',outfile:'/tmp/auth-emails.cjs',tsconfig:'tsconfig.json',
 *          define:{'process.env.NEXT_PUBLIC_COMMUNITY_NAME':'\"Protopia\"','process.env.NEXT_PUBLIC_BRAND_MARK':'\"<brandMark>\"'}})"
 *          && node /tmp/auth-emails.cjs ../instance/auth-emails
 * Apply:   README.md in this folder.
 */
import { writeFileSync } from 'node:fs'
import { renderEmail } from '@/modules/m20-stays/lib/email-layout'
import type { StayMessage } from '@/modules/m20-stays/lib/messages'

const COMMUNITY = 'Protopia'
const PORTAL = `${COMMUNITY} Portal`
const SITE = 'https://portal.protopia.community'
const LINK = '{{ .ConfirmationURL }}'
// The reset link goes straight to the portal with the token; the portal spends it only when the new password is
// sent (web/src/app/auth/reset-password). {{ .ConfirmationURL }} spent it on Supabase's side as soon as anything
// opened the link (mail scanners do), and its ?code= worked only in the browser that asked
const RESET_LINK = `${SITE}/auth/reset-password?token_hash={{ .TokenHash }}&type=recovery`
// The sign-in link likewise: /auth/magic spends it when "Sign me in" is pressed (Roux, 21 Dec)
const MAGIC_LINK = `${SITE}/auth/magic?token_hash={{ .TokenHash }}&type=email`
const NAME = '{{ if .Data.first_name }}, {{ .Data.first_name }}{{ end }}'
const REACH = 'Questions? Just reply to this email: it reaches the team.'

const emails: Record<string, StayMessage> = {
  confirmation: {
    subject: `Confirm your email for the ${PORTAL}`,
    headline: `Welcome to ${COMMUNITY}${NAME}!`,
    lines: [`Confirm your email to finish making your ${PORTAL} account.`],
    button: { label: 'Confirm my email', url: LINK },
    next: "Then add a photo and a few words about you, and you're in.",
    reach: REACH,
    why: `You got this because someone signed up for the ${PORTAL} with this email. If it wasn't you, ignore it: no account starts without this link.`,
  },
  recovery: {
    subject: `Choose a new password for the ${PORTAL}`,
    headline: `Choose a new password${NAME}`,
    lines: ['Someone asked to reset the password of your account. Follow the button to choose a new one.', 'The link works once, for one hour.'],
    button: { label: 'Choose a new password', url: RESET_LINK },
    reach: REACH,
    why: "If you didn't ask, ignore this email: your password stays as it is.",
  },
  magic_link: {
    subject: `Your sign-in link for the ${PORTAL}`,
    headline: `Sign in to the ${PORTAL}${NAME}`,
    lines: ['Follow the button to sign in. No password needed.', 'The link works once, for one hour.'],
    button: { label: 'Sign in', url: MAGIC_LINK },
    reach: REACH,
    why: `You got this because someone asked to sign in to the ${PORTAL} with this email. If it wasn't you, ignore it.`,
  },
  invite: {
    subject: `You're invited to the ${PORTAL}`,
    headline: `You're invited to ${COMMUNITY}${NAME}!`,
    lines: [`The ${COMMUNITY} team made you an account on the ${PORTAL}, where the community's people, projects and stays live.`, 'Accept the invite to choose your password.'],
    button: { label: 'Accept the invite', url: LINK },
    reach: REACH,
    why: `You got this because the ${COMMUNITY} team invited this email address.`,
  },
  email_change: {
    subject: `Confirm your new email for the ${PORTAL}`,
    headline: 'Confirm your new email',
    lines: [`Follow the button to use {{ .NewEmail }} for your ${PORTAL} account from now on.`],
    button: { label: 'Confirm my new email', url: LINK },
    reach: REACH,
    why: "If you didn't ask for this change, ignore this email and your account keeps its email.",
  },
}

const out = process.argv[2] ?? '.'
const subjects: Record<string, string> = {}
for (const [kind, m] of Object.entries(emails)) {
  const r = renderEmail(m, PORTAL, SITE)
  writeFileSync(`${out}/${kind}.html`, r.html)
  subjects[kind] = r.subject
}
writeFileSync(`${out}/subjects.json`, JSON.stringify(subjects, null, 2) + '\n')
console.log(`wrote ${Object.keys(emails).length} templates to ${out}`)
