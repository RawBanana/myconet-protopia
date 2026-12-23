import { test } from 'node:test'
import assert from 'node:assert/strict'
import { BADGE_COLORS, BADGE_GLYPHS, badgeName, badgeSvg, darker } from './badge-art.ts'

const light = (hex: string) => {
  const [r, g, b] = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255).map(v => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

test('every drawing stands on its own, without CSS variables', () => {
  for (const g of BADGE_GLYPHS) {
    const svg = badgeSvg(g, '#A8481F')
    assert.ok(!svg.includes('var('), g)
    assert.ok(svg.startsWith('<svg') && svg.endsWith('</svg>'), g)
  }
})

test('an unknown drawing or colour falls back, and nothing else gets into the SVG', () => {
  const svg = badgeSvg('"><script>', 'red;}</style><script>')
  assert.ok(!svg.includes('script'))
  assert.ok(svg.includes('#2F6B47'))
})

test('the cream is readable on every colour', () => {
  for (const c of BADGE_COLORS) assert.ok((light('#F3EAD7') + 0.05) / (light(c.value) + 0.05) >= 4, c.name)
})

test('names and shades', () => {
  assert.equal(badgeName({ title: 'Builder of the year', edition: '2026' }), 'Builder of the year 2026')
  assert.equal(badgeName({ title: 'Building crew', edition: '' }), 'Building crew')
  assert.equal(darker('#ffffff', 0.5), '#808080')
})
