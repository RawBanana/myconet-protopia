'use client'

import { useState } from 'react'
import { useSearchParams } from 'next/navigation'
import { Button, Chip, ChipRow, EmptyState, Icon, PageHeader } from '@/core/components/v4'
import { CircleFilter, parseCircleParam } from '@/core/components/v4/CircleFilter'
import { CircleSeal } from '@/core/components/v4/CircleSeal'
import { useCircles } from '@/core/components/CirclesProvider'
import Lamp from './Lamp'
import { sideLine } from './words'
import LightModal from './LightModal'
import AddLight from './AddLight'
import { circleColor, circleLights, COLOR_LABEL, COLORS, forCircles, limitWords, lit, parts, tally, withUnit, type Board, type Color, type Lit, type Part } from './lib'
import './lights.css'

/** Rows come from the server and follow it live (LiveRefresh). What is chosen stands in the address, so a view can be sent to someone */
export default function LightsClient({ board, admin }: { board: Board; admin: boolean }) {
  const circles = useCircles()
  const at = useSearchParams()
  const known = (s: string) => board.circles.some(c => c.slug === s)
  const [part, setPart] = useState<Part | null>(at.get('part') as Part | null)
  const [color, setColor] = useState<Color | null>(COLORS.find(c => c === at.get('light')) ?? null)
  const [chosen, setChosen] = useState<string[]>(() => parseCircleParam(at.get('circle'), known))
  // Which light is open: its key, and for a circle's own light the circle
  const [open, setOpen] = useState<{ key: string; circle?: string } | null>(at.get('open') ? { key: at.get('open')!, circle: at.get('of') ?? undefined } : null)
  const [adding, setAdding] = useState(false)

  const keep = (p: Record<string, string | null>) => {
    const url = new URL(window.location.href)
    for (const [k, v] of Object.entries(p)) if (v) url.searchParams.set(k, v); else url.searchParams.delete(k)
    window.history.replaceState(window.history.state, '', url)
  }
  const pickPart = (p: Part | null) => { setPart(p); keep({ part: p }) }
  const pickColor = (c: Color | null) => { setColor(c); keep({ light: c }) }
  const pickCircles = (s: string[]) => { setChosen(s); keep({ circle: s.join(',') || null }) }
  const show = (o: typeof open) => { setOpen(o); keep({ open: o?.key ?? null, of: o?.circle ?? null }) }

  const all = lit(board.lights, board.today)
  const inCircles = forCircles(all.filter(l => l.is_on), chosen)
  const overview = parts(inCircles)
  // A part that a circle has nothing in isn't on screen, so it can't stay chosen in silence
  const here = overview.some(p => p.key === part) ? part : null
  const inPart = here ? inCircles.filter(l => l.part === here) : inCircles
  const n = tally(inPart.map(l => l.state.color))
  const groups = parts(color ? inPart.filter(l => l.state.color === color) : inPart)
  const rows = board.circles.filter(c => (!chosen.length || chosen.includes(c.slug)) && (!color || circleColor(c, board.rules) === color))
  const hidden = all.filter(l => !l.is_on)
  const suggested = all.some(l => l.is_on && l.suggested && l.green != null)
  const opened = open ? all.find(l => l.key === open.key) ?? lit(board.rules, board.today).find(l => l.key === open.key) : undefined
  const openedCircle = open?.circle ? board.circles.find(c => c.slug === open.circle) : undefined

  return (
    <div className="v4-page lgt">
      <PageHeader title="Traffic lights" subtitle="How Protopia is doing, in numbers. Open one to see what’s behind it. Only the team sees this page."
        actions={<Button variant="secondary" icon="plus" onClick={() => setAdding(true)}>Add a light</Button>} />

      <div className="lgt-parts" role="group" aria-label="Parts of Protopia">
        {overview.map(p => (
          <button type="button" key={p.key} className={`v4-card lgt-part${here === p.key ? ' is-on' : ''}`} aria-pressed={here === p.key} onClick={() => pickPart(here === p.key ? null : p.key)}>
            <Lamp color={p.color} size={44} />
            <span><b>{p.name}</b><small>{counts(p.n)}</small></span>
          </button>
        ))}
      </div>

      <div className="lgt-bar">
        <ChipRow>
          <Chip on={!color} count={inPart.length} onClick={() => pickColor(null)}>All</Chip>
          {COLORS.filter(c => n[c] > 0 || c === color).map(c => <Chip key={c} on={color === c} count={n[c]} onClick={() => pickColor(color === c ? null : c)}><i className={`lgt-dot is-${c}`} aria-hidden />{COLOR_LABEL[c]}</Chip>)}
        </ChipRow>
        <CircleFilter compact value={chosen} onChange={pickCircles} options={board.circles.map(c => ({ slug: c.slug, label: c.name, color: circles.get(c.slug)?.color ?? '#8a8f9c', count: forCircles(all.filter(l => l.is_on), [c.slug]).length }))} />
      </div>

      {groups.map(g => (
        <section key={g.key} aria-label={g.name}>
          <h2>{g.name}</h2>
          <ul className="v4-card lgt-list">{g.lights.map(l => <li key={l.key}><Row light={l} onOpen={() => show({ key: l.key })} /></li>)}</ul>
        </section>
      ))}
      {!groups.length && (color || !rows.length) && <EmptyState icon="lights" title={color ? `Nothing here says “${COLOR_LABEL[color]}”` : 'No lights here yet'} text={color ? 'Choose All to see the others.' : 'Add one, or choose another circle.'} />}

      {!here && rows.length > 0 && (
        <section aria-label="Each circle’s work">
          <h2>Each circle’s work</h2>
          <ul className="v4-card lgt-list lgt-circles">
            {rows.map(c => (
              <li key={c.slug}>
                <Lamp color={circleColor(c, board.rules)} />
                <button type="button" className="lgt-circle" aria-pressed={chosen.length === 1 && chosen[0] === c.slug} title={`Show only ${c.name}`} onClick={() => pickCircles(chosen.length === 1 && chosen[0] === c.slug ? [] : [c.slug])}><CircleSeal slug={c.slug} size={24} /><b>{c.name}</b></button>
                <span className="lgt-cells">
                  {circleLights(c, board.rules).map(x => (
                    <button type="button" key={x.key} className={`lgt-cell is-${x.color}`} aria-label={`${c.name}, ${x.rule.label}: ${cell(x.key, x.value)}, ${COLOR_LABEL[x.color]}`} onClick={() => show({ key: x.key, circle: c.slug })}>
                      <small>{x.rule.label}</small><b>{cell(x.key, x.value)}</b>
                    </button>
                  ))}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {hidden.length > 0 && !chosen.length && (
        <details className="lgt-more"><summary>{hidden.length} taken off the board</summary>
          <ul className="v4-card lgt-list">{hidden.map(l => <li key={l.key}><Row light={l} onOpen={() => show({ key: l.key })} /></li>)}</ul>
        </details>
      )}
      {suggested && <p className="v4-hint">Limits marked “suggested” are a first guess. Open a light to change them or keep them.</p>}

      {opened && (!open?.circle || openedCircle) && <LightModal key={`${opened.key}-${open?.circle ?? ''}`} light={opened} circle={openedCircle} circles={board.circles} today={board.today} admin={admin} onClose={() => show(null)} />}
      {adding && <AddLight lights={board.lights} circles={board.circles} today={board.today} admin={admin} onClose={() => setAdding(false)} />}
    </div>
  )
}

const cell = (key: string, v: number) => (key === 'circle_led' ? (v ? 'Yes' : 'Nobody') : String(v))
const counts = (n: Record<Color, number>) => COLORS.filter(c => n[c]).map(c => `${n[c]} ${c}`).join(', ')

function Row({ light: l, onOpen }: { light: Lit; onOpen: () => void }) {
  return (
    <button type="button" className="lgt-row" onClick={onOpen}>
      <Lamp color={l.state.color} />
      <span className="lgt-row__main"><b>{l.label}</b><small>{sideLine(l)}</small></span>
      <span className="lgt-row__limits">{l.state.off !== 'nolimits' && limitWords(l)}{l.suggested && (l.green != null || l.how === 'tick') && ' (suggested)'}</span>
      <span className="lgt-row__value">{l.how === 'tick' ? '' : l.value == null ? '–' : withUnit(l.value, l.unit)}</span>
      <Icon name="right" size={16} />
    </button>
  )
}
