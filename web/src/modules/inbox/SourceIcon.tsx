import { Icon } from '@/core/components/v4'

/**
 * Where a conversation came from, as a small round mark in Admin › Inbox: WhatsApp (green chat bubble), email (blue
 * envelope), Instagram DMs (pink camera), a booking request made in the portal (purple bed, like Admin › Bookings) or the community chat (teal people). Hovering shows the word at once
 * (Roux, 21 Dec 2026: "I can hover on the icons so I can see what the home means").
 */
export type Source = 'whatsapp' | 'email' | 'instagram' | 'portal' | 'chat'

export const SOURCE_LABEL: Record<Source, string> = { whatsapp: 'WhatsApp', email: 'Email', instagram: 'Instagram DM', portal: 'Booking request (portal)', chat: 'Community chat' }
export const SOURCE_SHORT: Record<Source, string> = { whatsapp: 'WhatsApp', email: 'Email', instagram: 'Instagram', portal: 'Bookings', chat: 'Chat' }
export const SOURCE_COLOR: Record<Source, string> = { whatsapp: '#16a34a', email: '#2563eb', instagram: '#db2777', portal: '#7c3aed', chat: '#0f766e' }
const ICON = { whatsapp: 'chat', email: 'mail', instagram: 'camera', portal: 'bed', chat: 'users' } as const

export default function SourceIcon({ source, size = 20, tip = true }: { source: Source; size?: number; tip?: boolean }) {
  const color = SOURCE_COLOR[source]
  return (
    <span className={tip ? 'inbox-src' : undefined} data-tip={tip ? SOURCE_LABEL[source] : undefined} role="img" aria-label={SOURCE_LABEL[source]}
      style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', width: size, height: size, borderRadius: 999,
        background: `${color}1f`, color, flexShrink: 0, position: 'relative' }}>
      <Icon name={ICON[source]} size={Math.round(size * 0.62)} />
    </span>
  )
}

/** The hover label, shown at once (a title attribute waits a second or two). Put once on the page */
export const SOURCE_TIP_CSS = `
  .inbox-src:hover::after { content: attr(data-tip); position: absolute; left: 50%; top: calc(100% + 4px); transform: translateX(-50%);
    white-space: nowrap; font-size: 11.5px; font-weight: 600; padding: 3px 8px; border-radius: 6px; background: var(--ink); color: var(--surface);
    z-index: 20; pointer-events: none; }
`
