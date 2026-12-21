/**
 * Where a conversation came from, as a small round mark beside it in Admin › Inbox: WhatsApp (green chat bubble),
 * email (blue envelope) or the portal (purple house: a booking request).
 */
export type Source = 'whatsapp' | 'email' | 'portal'

export const SOURCE_LABEL: Record<Source, string> = { whatsapp: 'WhatsApp', email: 'Email', portal: 'Portal booking' }
export const SOURCE_COLOR: Record<Source, string> = { whatsapp: '#16a34a', email: '#2563eb', portal: '#7c3aed' }

const PATHS: Record<Source, string> = {
  // A chat bubble with its tail at the bottom left
  whatsapp: 'M12 4a8 8 0 0 0-6.9 12l-1 3.9 4-1A8 8 0 1 0 12 4Z',
  // An envelope
  email: 'M4 7h16v10H4zM4 7l8 6 8-6',
  // A house
  portal: 'M4 11 12 4l8 7M6 10v9h12v-9M10 19v-5h4v5',
}

export default function SourceIcon({ source, size = 20 }: { source: Source; size?: number }) {
  const color = SOURCE_COLOR[source]
  return (
    <span role="img" aria-label={SOURCE_LABEL[source]} title={SOURCE_LABEL[source]}
      style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', width: size, height: size, borderRadius: 999,
        background: `${color}1f`, color, flexShrink: 0 }}>
      <svg width={size * 0.62} height={size * 0.62} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.2}
        strokeLinecap="round" strokeLinejoin="round" aria-hidden>
        <path d={PATHS[source]} />
      </svg>
    </span>
  )
}
