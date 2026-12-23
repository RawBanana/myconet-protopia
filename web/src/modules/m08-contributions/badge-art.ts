/**
 * A badge's drawing: a scalloped seal in the badge's colour with one of the land's drawings on it in cream
 * (core/components/v4/circle-land.ts). One SVG text for every place it shows: the page (BadgeArt), the picture a shared
 * link shows and the one for stories (app/badge/[link]/image). Those are drawn outside a browser, so no CSS variables.
 */
// The extension lets `npm test` (plain node) read it too
import { LAND_GLYPHS } from '../../core/components/v4/circle-land.ts'

export type BadgeGlyph = keyof typeof LAND_GLYPHS
export const BADGE_GLYPHS = Object.keys(LAND_GLYPHS) as BadgeGlyph[]

/** Dark enough for the cream drawing (at least 4.5:1), the ones to pick from for a new badge */
export const BADGE_COLORS: { value: string; name: string }[] = [
  { value: '#A8481F', name: 'Clay' }, { value: '#8A6A12', name: 'Ochre' }, { value: '#4B7A1E', name: 'Leaf' },
  { value: '#2F6B47', name: 'Forest' }, { value: '#1F6B75', name: 'River' }, { value: '#2B5DA8', name: 'Sky' },
  { value: '#6A4BA3', name: 'Orchid' }, { value: '#9A2F4F', name: 'Hibiscus' },
]
const CREAM = '#F3EAD7'
const FALLBACK = '#2F6B47'

const safeColor = (c: string) => (/^#[0-9a-f]{6}$/i.test(c) ? c : FALLBACK)

/** The colour, darker: 0 is the colour itself, 1 is black */
export function darker(color: string, by: number): string {
  const n = parseInt(safeColor(color).slice(1), 16)
  return `#${[n >> 16, (n >> 8) & 255, n & 255].map(v => Math.round(v * (1 - by)).toString(16).padStart(2, '0')).join('')}`
}

/** A round with `n` soft bumps around it */
function scallop(n: number, r: number, bump: number): string {
  const at = (i: number, radius: number) => {
    const a = (i / n) * 2 * Math.PI - Math.PI / 2
    return `${(60 + radius * Math.cos(a)).toFixed(2)} ${(60 + radius * Math.sin(a)).toFixed(2)}`
  }
  return `M${at(0, r)}${Array.from({ length: n }, (_, i) => `Q${at(i + 0.5, r + bump)} ${at(i + 1, r)}`).join('')}Z`
}
const EDGE = scallop(18, 53, 11)

export function badgeSvg(glyph: string, color: string): string {
  const c = safeColor(color)
  const art = (LAND_GLYPHS[glyph as BadgeGlyph] ?? LAND_GLYPHS.ring).replaceAll('var(--seal)', c)
  const clip = `badge-round`
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120" width="120" height="120">`
    + `<defs><clipPath id="${clip}"><circle cx="60" cy="60" r="42"/></clipPath></defs>`
    + `<path d="${EDGE}" fill="${darker(c, 0.28)}"/><circle cx="60" cy="60" r="47" fill="${CREAM}"/><circle cx="60" cy="60" r="44.5" fill="${c}"/>`
    + `<g clip-path="url(#${clip})"><g transform="translate(24 24) scale(.72)">${art}</g></g></svg>`
}

/** "Builder of the year 2026" */
export const badgeName = (b: { title: string; edition: string }) => [b.title, b.edition].filter(Boolean).join(' ')
