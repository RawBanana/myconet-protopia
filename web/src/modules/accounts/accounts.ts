/** The community's accounts with others, in words (modules/accounts). No React, no database. Never a password: those are in the password manager */

export type Category = 'website' | 'portal' | 'email' | 'messages' | 'social' | 'listing' | 'money' | 'files' | 'other'
export const CATEGORIES: { key: Category; label: string }[] = [
  { key: 'website', label: 'Website and domain' }, { key: 'portal', label: 'Portal' }, { key: 'email', label: 'Email' },
  { key: 'messages', label: 'WhatsApp and messages' }, { key: 'social', label: 'Social media' }, { key: 'listing', label: 'Booking sites and maps' },
  { key: 'money', label: 'Money' }, { key: 'files', label: 'Files' }, { key: 'other', label: 'Other' },
]
export const LOGIN_WITH = { unknown: 'Not known yet', password: 'Email or username and a password', google: 'Sign in with Google', facebook: 'Sign in with Facebook', apple: 'Sign in with Apple', github: 'Sign in with GitHub', link: 'A link or code sent each time', other: 'Another way' } as const
export const MFA = { unknown: 'Not known yet', off: 'Off', on: 'On' } as const
export const MFA_KIND = { app: 'Authenticator app', sms: 'Text message', email: 'Email code', passkey: 'Passkey', key: 'Security key', prompt: 'A tap on a phone', other: 'Another way' } as const
export const COST_EVERY = { unknown: 'Not known yet', free: 'Free', month: 'A month', year: 'A year', once: 'Paid once', booking: 'A share of each booking' } as const
export const STATUS = { planned: 'Not made yet', active: 'In use', closed: 'Closed' } as const
export type Status = keyof typeof STATUS

export type Missing = 'owner' | 'backup' | 'login' | 'password' | 'mfa' | 'mfa_holder' | 'recovery' | 'note'
export const MISSING: Record<Missing, string> = {
  owner: 'whose it is', backup: 'a second person who can get in', login: 'the login email', password: 'the password in the password manager',
  mfa: 'whether there’s a second step', mfa_holder: 'who has the second step', recovery: 'who has the recovery codes', note: 'a handover note',
}

/** What the list says; how to get in comes with Account, when it's opened */
export interface Row {
  id: string; name: string; category: Category; used_for: string | null; status: Status; owner: string | null; backup: string | null
  mfa: keyof typeof MFA; mfa_holder: string | null; renews_on: string | null; checked_at: string | null; missing: Missing[]
}
export interface Person { id: string; name: string }
export interface Board {
  role: 'admin' | 'edit' | 'see' | 'named'
  accounts: Row[]
  people: Person[] | null
  access: (Person & { can_edit: boolean })[] | null
}
export interface Account extends Omit<Row, 'missing'> {
  login_url: string | null; login_name: string | null; login_with: keyof typeof LOGIN_WITH
  owner_id: string | null; owner_name: string | null; backup_id: string | null; backup_name: string | null
  mfa_kind: keyof typeof MFA_KIND | null; mfa_id: string | null; mfa_name: string | null
  recovery: string | null; recovery_id: string | null; recovery_name: string | null
  vault_url: string | null; password_at: string | null
  cost: number | null; currency: string; cost_every: keyof typeof COST_EVERY; note: string | null
  checked_by: string | null; updated_at: string
}
export interface LogLine { id: number; account_id: string | null; account: string | null; kind: string; detail: Record<string, [unknown, unknown]>; by_name: string; at: string }

export function secondStep(a: Pick<Account, 'mfa' | 'mfa_kind' | 'mfa_holder'>): string {
  if (a.mfa !== 'on') return MFA[a.mfa]
  return ['On', a.mfa_kind && MFA_KIND[a.mfa_kind].toLowerCase(), a.mfa_holder ? `with ${a.mfa_holder}` : 'nobody knows who has it'].filter(Boolean).join(', ')
}

export function costLine(a: Pick<Account, 'cost' | 'currency' | 'cost_every'>): string {
  if (a.cost == null || a.cost_every === 'free') return COST_EVERY[a.cost_every]
  const amount = `${a.currency} ${Number(a.cost).toLocaleString('en-US', { minimumFractionDigits: Number(a.cost) % 1 ? 2 : 0, maximumFractionDigits: 2 })}`
  return a.cost_every === 'unknown' ? amount : `${amount} ${COST_EVERY[a.cost_every].toLowerCase()}`
}

export const passwordLine = (a: Pick<Account, 'vault_url' | 'password_at' | 'login_with'>): string =>
  a.vault_url ? 'In the password manager' : a.password_at ? `Not in the password manager yet. Now: ${a.password_at}`
    : a.login_with === 'unknown' || a.login_with === 'password' || a.login_with === 'other' ? 'Not in the password manager yet' : 'None of its own'

/** Search and one filter over the list; closed accounts only when asked for */
export type Show = 'all' | 'missing' | 'closed'
export function pick(rows: Row[], show: Show, find: string): Row[] {
  const q = find.trim().toLowerCase()
  return rows.filter(r => (show === 'closed' ? r.status === 'closed' : r.status !== 'closed') && (show !== 'missing' || r.missing.length > 0)
    && (!q || [r.name, r.used_for, r.owner, r.backup, r.mfa_holder, CATEGORIES.find(c => c.key === r.category)?.label].some(t => t?.toLowerCase().includes(q))))
}

/** Several accounts as text for whoever takes over: everything but the passwords, and where those are */
export function handoverText(accounts: Account[], on: string): string {
  return [`Accounts and logins, ${on}`, 'Passwords and codes are in the password manager, not in this text.', ...accounts.map(a => [
    a.name.toUpperCase(),
    a.used_for && `What for: ${a.used_for}`,
    a.login_url && `Sign in at: ${a.login_url}`,
    `Login: ${a.login_name ?? 'not known yet'}${a.login_with === 'password' || a.login_with === 'unknown' ? '' : ` (${LOGIN_WITH[a.login_with].toLowerCase()})`}`,
    `Password: ${a.vault_url ?? passwordLine(a)}`,
    `Second step: ${secondStep(a)}`,
    a.mfa === 'on' && `Recovery codes: ${a.recovery ?? 'nobody knows who has them'}`,
    `Whose it is: ${a.owner ?? 'not known yet'}`,
    `Also gets in: ${a.backup ?? 'nobody yet'}`,
    `Cost: ${costLine(a)}${a.renews_on ? `, renews ${a.renews_on}` : ''}`,
    a.note && `\n${a.note}`,
  ].filter(Boolean).join('\n'))].join('\n\n')
}

const FIELD: Record<string, string> = {
  name: 'name', category: 'kind', used_for: 'what it’s for', login_url: 'sign-in page', login_name: 'login', login_with: 'way of signing in', owner: 'whose it is', backup: 'second person',
  mfa: 'second step', mfa_kind: 'kind of second step', mfa_holder: 'who has the second step', recovery: 'recovery codes', vault_url: 'password entry', password_at: 'where the password is',
  cost: 'cost', currency: 'currency', cost_every: 'how often it’s paid', renews_on: 'renewal date', note: 'handover note', status: 'status',
}
const LABELS: Record<string, Record<string, string>> = { login_with: LOGIN_WITH, mfa: MFA, mfa_kind: MFA_KIND, cost_every: COST_EVERY, status: STATUS, category: Object.fromEntries(CATEGORIES.map(c => [c.key, c.label])) }
const DID: Record<string, string> = { added: 'added it', checked: 'checked that it works', closed: 'closed it', reopened: 'opened it again', opened: 'looked at it', copied: 'copied its handover text', password: 'opened its password entry' }
const HOW: Record<string, string> = { none: 'no access', see: 'can see', edit: 'can see and change' }

/** "changed whose it is: Ada → Bo" */
export function logWords(l: Pick<LogLine, 'kind' | 'detail'>): string {
  const changes = Object.entries(l.detail ?? {})
  if (l.kind === 'access') return changes.map(([who, [, now]]) => `${who}: ${HOW[String(now)] ?? now}`).join(', ')
  if (l.kind !== 'changed') return DID[l.kind] ?? l.kind
  return `changed ${changes.map(([f, [was, now]]) => {
    const word = (v: unknown) => (v == null ? 'empty' : LABELS[f]?.[String(v)] ?? String(v))
    return f === 'note' || f === 'vault_url' ? FIELD[f] : `${FIELD[f] ?? f}: ${word(was)} → ${word(now)}`
  }).join('; ')}`
}
