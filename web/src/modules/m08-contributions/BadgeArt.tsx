import { badgeSvg } from './badge-art'

/** The badge's drawing at any size (badge-art.ts). Greyed when the person doesn't have it yet. */
export function BadgeArt({ glyph, color, size = 96, off = false }: { glyph: string; color: string; size?: number; off?: boolean }) {
  return <span className={`bdg-art${off ? ' bdg-art--off' : ''}`} style={{ width: size, height: size }} aria-hidden="true" dangerouslySetInnerHTML={{ __html: badgeSvg(glyph, color) }} />
}
