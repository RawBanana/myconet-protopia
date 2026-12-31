'use client'

import { Icon, InlineIcon } from '@/core/components/v4'
import React, { useState, useEffect, useMemo, useRef } from 'react'
import Link from 'next/link'
import { createClient } from '@/core/lib/supabase/client'
import { FW_DATA, type StepDef, type PhaseDef } from '@/modules/m04-blueprint/lib/wizard-data'
import { computePillarScores, type Values } from '@/modules/m04-blueprint/lib/blueprint-compute'
import { useCircles } from '@/core/components/CirclesProvider'
import CirclesStep from '@/modules/m04-blueprint/CirclesStep'
import CommunityValuesEditor from '@/modules/m04-blueprint/CommunityValuesEditor'
import BrandingStep from '@/modules/m04-blueprint/BrandingStep'
import { useBranding } from '@/core/components/BrandingProvider'
import DocumentsStep from '@/modules/m04-blueprint/DocumentsStep'
import { FOUND_CIRCLES_KEY } from '@/modules/m04-blueprint/lib/circle-setup'
import '@/modules/m04-blueprint/wizard.css'
import { plural } from '@/core/lib/format'
import { DocBody, ProjectDocumentModal } from './ProjectDocument'
import { ImportModal, type ImportScope } from './ImportModal'
import { DashboardView, StepView, WelcomeView } from './WizardViews'
import { PillarBars, PillarRadar, SpiralMini } from './WizardCharts'

interface Props {
  blueprintId: string
  initialAnswers: Values
  initialFlags: Record<string, boolean>
  /** Admins only: circles and the logo/banner are admin-write */
  isAdmin?: boolean
  /** Open on this step (`/blueprint?step=s1.4`), e.g. from the Join page */
  initialStep?: string
}

// ── Helpers ──────────────────────────────────────────────────────────────────

function stepComplete(step: StepDef, values: Values) {
  if (step.kind === 'gate') return false
  const fields = step.fields ?? []
  const sliders = step.sliders ?? []
  const checks = step.checklist ?? []
  if (fields.length === 0 && sliders.length === 0 && checks.length === 0) return false
  let hasAny = false
  fields.forEach(f => { if (values[f.id] && String(values[f.id]).length > 5) hasAny = true })
  sliders.forEach(s => { if (values[s.id] != null) hasAny = true })
  checks.forEach(c => { if (values[c.id]) hasAny = true })
  return hasAny
}

function gateStatus(step: StepDef, values: Values) {
  const criteria = step.criteria ?? []
  const met = criteria.filter(c => {
    const v = values[c.metric]
    return (typeof v === 'boolean' && v) || (typeof v === 'number' && v >= 6)
  }).length
  const ratio = met / criteria.length
  if (ratio >= 0.8) return 'ready'
  if (ratio >= 0.5) return 'warning'
  return 'not-ready'
}

function debounce<T extends (...args: Parameters<T>) => void>(fn: T, ms: number) {
  let timer: ReturnType<typeof setTimeout>
  return (...args: Parameters<T>) => {
    clearTimeout(timer)
    timer = setTimeout(() => fn(...args), ms)
  }
}

// ── Main App ──────────────────────────────────────────────────────────────────

export default function BlueprintClient({ blueprintId, initialAnswers, readOnly = false, isAdmin = false, initialStep }: Props & { readOnly?: boolean }) {
  const D = FW_DATA
  const circles = useCircles()
  const branding = useBranding()

  const [theme, setTheme] = useState<'light' | 'dark'>('light')
  useEffect(() => {
    const t = document.documentElement.dataset.theme
    setTheme(t === 'dark' ? 'dark' : 'light')
  }, [])
  useEffect(() => {
    document.documentElement.dataset.theme = theme
    try { localStorage.setItem('theme', theme) } catch { /* noop */ }
  }, [theme])

  const flat = useMemo(() => {
    const arr: Array<{ id: string; kind: string; phaseRef?: PhaseDef } & Partial<StepDef>> = [
      { id: 'welcome', kind: 'welcome' }
    ]
    D.phases.forEach(p => p.steps.forEach(s => arr.push({ ...s, phaseRef: p })))
    // Setup's last step (INSTANCES.md §6.2)
    arr.push({ id: 'branding', kind: 'branding' })
    arr.push({ id: 'documents', kind: 'documents' })
    arr.push({ id: 'circles', kind: 'circles' })
    arr.push({ id: 'dashboard', kind: 'dashboard' })
    return arr
  }, [D])

  const [values, setValues] = useState<Values>(initialAnswers)
  const [currentId, setCurrentId] = useState(() =>
    initialStep && flat.some(s => s.id === initialStep) ? initialStep
      : readOnly || Object.keys(initialAnswers).length > 0 ? 'dashboard' : 'welcome'
  )

  // One debounced saver per blueprint; it creates its own client so it doesn't
  // depend on a value that changes every render. Only admins and circle leads can
  // save (RLS); a refused update returns no rows rather than an error.
  const [saveFailed, setSaveFailed] = useState(false)
  const save = useMemo(
    () => debounce(async (vals: Values) => {
      const { data, error } = await createClient().from('blueprints').update({ answers: vals }).eq('id', blueprintId).select('id')
      setSaveFailed(!!error || !data?.length)
    }, 1800),
    [blueprintId],
  )

  useEffect(() => {
    if (!readOnly) save(values)
  }, [values, save, readOnly])

  // Applying an import saves straight away (not after the autosave pause) and says so
  const [applied, setApplied] = useState<{ count: number; circles: boolean; status: 'saving' | 'saved' | 'failed' } | null>(null)
  const applyImport = async (extracted: Values) => {
    const count = Object.keys(extracted).filter(k => k !== FOUND_CIRCLES_KEY).length
    const circles = FOUND_CIRCLES_KEY in extracted
    if (!count && !circles) return
    const next = { ...values, ...extracted }
    setValues(next)
    setApplied({ count, circles, status: 'saving' })
    const { data, error } = await createClient().from('blueprints').update({ answers: next }).eq('id', blueprintId).select('id')
    const ok = !error && !!data?.length
    setSaveFailed(!ok)
    setApplied({ count, circles, status: ok ? 'saved' : 'failed' })
    if (ok) setTimeout(() => setApplied(a => (a?.status === 'saved' ? null : a)), 7000)
  }

  const idx = flat.findIndex(s => s.id === currentId)
  const current = flat[idx] ?? flat[0]

  const handleField = (id: string, val: unknown) => setValues(v => ({ ...v, [id]: val }))
  const handleSlider = (id: string, val: number) => setValues(v => ({ ...v, [id]: val }))
  const handleCheck = (id: string, val: unknown) => setValues(v => ({ ...v, [id]: val }))

  const scrollMainToTop = () => {
    const mainEl = document.querySelector('.wizard-root .main')
    if (mainEl) (mainEl as HTMLElement).scrollTop = 0
  }

  const goNext = () => { if (idx < flat.length - 1) { setCurrentId(flat[idx + 1].id); scrollMainToTop() } }
  const goPrev = () => { if (idx > 0) { setCurrentId(flat[idx - 1].id); scrollMainToTop() } }
  const jumpTo = (id: string) => { setCurrentId(id); scrollMainToTop() }

  useEffect(() => {
    const el = document.querySelector(`[data-step-id="${currentId}"]`)
    if (el) el.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
  }, [currentId])

  const pillarScores = computePillarScores(values)
  const hasProgress = Object.keys(values).length > 0

  const currentPhase = (current as { phaseRef?: PhaseDef }).phaseRef ?? D.phases[0]
  const currentSpiral = currentPhase.spiral
  const completedSpirals = D.phases.filter(p => p.spiral < currentSpiral).map(p => p.spiral)

  const [showDoc, setShowDoc] = useState(false)

  const handlePrint = () => {
    setShowDoc(false)
    setTimeout(async () => {
      const printDiv = document.createElement('div')
      printDiv.id = '__print_root'
      printDiv.style.cssText = 'position:fixed;inset:0;background:white;z-index:9999;overflow:auto;padding:32px 48px;font-family:sans-serif;color:#0a0a0a;'
      document.body.appendChild(printDiv)
      const { createRoot } = await import('react-dom/client')
      const root = createRoot(printDiv)
      root.render(<DocBody values={values} />)
      setTimeout(() => {
        window.print()
        setTimeout(() => { root.unmount(); printDiv.remove() }, 500)
      }, 300)
    }, 100)
  }

  const [showImport, setShowImport] = useState(false)
  const [importScope, setImportScope] = useState<ImportScope | undefined>(undefined)

  const openImport = (step?: StepDef, section?: string) => {
    setImportScope(step ? { step, section } : undefined)
    setShowImport(true)
  }
  const openCirclesImport = () => { setImportScope({ circles: true }); setShowImport(true) }
  const clearFoundCircles = () => setValues(v => { const next = { ...v }; delete next[FOUND_CIRCLES_KEY]; return next })

  const [mobileTab, setMobileTab] = useState<'nav' | 'content' | 'stats'>('content')
  const TABS = ['nav', 'content', 'stats'] as const
  const swipeRef = useRef({ x: 0, y: 0, t: 0, active: false })

  const onTouchStart = (e: React.TouchEvent) => {
    const el = e.target as Element
    if (el.closest && (el.closest('input[type="range"]') || el.closest('.guide-pop') || el.closest('.fs-help-pop'))) {
      swipeRef.current.active = false; return
    }
    const t = e.touches[0]
    // From the very edge it's the phone's own way back
    if (t.clientX < 24 || t.clientX > window.innerWidth - 24) { swipeRef.current.active = false; return }
    swipeRef.current = { x: t.clientX, y: t.clientY, t: Date.now(), active: true }
  }
  const onTouchEnd = (e: React.TouchEvent) => {
    if (!swipeRef.current.active) return
    const t = e.changedTouches[0]
    const dx = t.clientX - swipeRef.current.x
    const dy = t.clientY - swipeRef.current.y
    const dt = Date.now() - swipeRef.current.t
    swipeRef.current.active = false
    if (Math.abs(dx) < 60 || Math.abs(dx) < Math.abs(dy) * 1.4 || dt > 700) return
    const i = TABS.indexOf(mobileTab)
    if (dx < 0 && i < TABS.length - 1) setMobileTab(TABS[i + 1])
    if (dx > 0 && i > 0) setMobileTab(TABS[i - 1])
  }

  return (
    <div className="wizard-root" data-theme={theme} onTouchStart={onTouchStart} onTouchEnd={onTouchEnd}>
      <nav className="mobile-tabs">
        {(['nav', 'content', 'stats'] as const).map(tab => (
          <button key={tab} className={`mobile-tab${mobileTab === tab ? ' active' : ''}`}
            onClick={() => setMobileTab(tab)}>
            <span className="mobile-tab-icon"><Icon name={tab === 'nav' ? 'menu' : tab === 'content' ? 'pencil' : 'target'} size={18} /></span>
            <span>{tab === 'nav' ? 'Steps' : tab === 'content' ? 'Content' : 'Radar'}</span>
          </button>
        ))}
        <Link href="/" className="mobile-tab" style={{ textDecoration: 'none' }}>
          <span className="mobile-tab-icon"><Icon name="home" size={18} /></span>
          <span>Home</span>
        </Link>
      </nav>

      <div className="app">
        {/* Sidebar */}
        <aside className={`sidebar${mobileTab === 'nav' ? ' mobile-open' : ''}`}>
          <div className="brand">
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 4 }}>
                <span style={{ fontFamily: 'var(--mono)', fontSize: 9, fontWeight: 700, letterSpacing: '0.12em', textTransform: 'uppercase', color: 'var(--ink-4)' }}>MyCoNet</span>
                <span className="mod-num" style={{ fontSize: 9, fontWeight: 700, color: 'var(--rv-neutral, #fff)', background: 'var(--rv-neutral-bg, #92640a)', padding: '1px 7px', borderRadius: 20, letterSpacing: '0.06em' }}>M04</span>
              </div>
              <div className="brand-name">Blueprint</div>
              <div className="brand-sub">Regen Neighborhood Framework</div>
            </div>
            <div className="theme-toggle">
              <button className={theme === 'light' ? 'on' : ''} onClick={() => setTheme('light')} aria-label="Light"><Icon name="sun" size={14} /></button>
              <button className={theme === 'dark' ? 'on' : ''} onClick={() => setTheme('dark')} aria-label="Dark"><Icon name="moon" size={14} /></button>
            </div>
          </div>

          <Link href="/" className="home-link">← Home</Link>

          <ul className="phase-list">
            <li className={`step${currentId === 'welcome' ? ' active' : ''}`}
              data-step-id="welcome"
              style={{ paddingLeft: 0, marginBottom: 12 }}
              onClick={() => jumpTo('welcome')}>
              <div className="step-dot"></div>
              <div>Welcome</div>
            </li>

            {D.phases.map(phase => (
              <li key={phase.id} className={`phase${phase.steps.some(s => s.id === currentId) ? ' has-active' : ''}`}>
                <div className="phase-header">
                  <span className="phase-num">{phase.num}</span>
                  <span className="phase-title">{phase.name}</span>
                  <span className="phase-time">{phase.time.split(' ').slice(-1)[0]}</span>
                </div>
                <ul className="step-list">
                  {phase.steps.map(s => {
                    const isActive = s.id === currentId
                    const isComplete = stepComplete(s, values)
                    const isGate = s.kind === 'gate'
                    const gs = isGate ? gateStatus(s, values) : null
                    let cls = 'step'
                    if (isActive) cls += ' active'
                    if (isComplete) cls += ' complete'
                    if (isGate) {
                      cls += ' gate'
                      if (gs === 'ready') cls += ' passed'
                      else if (gs === 'warning') cls += ' gate-warning'
                    }
                    return (
                      <li key={s.id} className={cls} data-step-id={s.id} onClick={() => jumpTo(s.id)}>
                        <div className="step-dot"></div>
                        <div>{isGate ? `Gate ${s.gateNum === 34 ? '3·4' : s.gateNum}` : `${s.num} ${s.title}`}</div>
                      </li>
                    )
                  })}
                </ul>
              </li>
            ))}

            <li className={`step${currentId === 'branding' ? ' active' : ''}${branding.logo_url && branding.banner_url ? ' complete' : ''}`}
              data-step-id="branding"
              style={{ paddingLeft: 0, marginTop: 16, paddingTop: 12, borderTop: '1px solid var(--rule-soft)' }}
              onClick={() => jumpTo('branding')}>
              <div className="step-dot"></div>
              <div><InlineIcon name="image" />Look &amp; feel</div>
            </li>

            <li className={`step${currentId === 'documents' ? ' active' : ''}`}
              data-step-id="documents"
              style={{ paddingLeft: 0, marginTop: 8 }}
              onClick={() => jumpTo('documents')}>
              <div className="step-dot"></div>
              <div><InlineIcon name="file" />Documents</div>
            </li>

            <li className={`step${currentId === 'circles' ? ' active' : ''}${circles.list.length ? ' complete' : ''}`}
              data-step-id="circles"
              style={{ paddingLeft: 0, marginTop: 8 }}
              onClick={() => jumpTo('circles')}>
              <div className="step-dot"></div>
              <div><InlineIcon name="circles" />Circles</div>
            </li>

            <li className={`step${currentId === 'dashboard' ? ' active' : ''}`}
              data-step-id="dashboard"
              style={{ paddingLeft: 0, marginTop: 8 }}
              onClick={() => jumpTo('dashboard')}>
              <div className="step-dot"></div>
              <div><InlineIcon name="grid" />Dashboard</div>
            </li>
          </ul>

          <div className="legend">
            <div className="legend-title">Frameworks</div>
            {Object.entries(D.frameworks).map(([k, fw]) => (
              <div key={k} className="legend-item">
                <div className="legend-swatch" style={{ background: fw.color }}></div>
                <div>
                  <div className="legend-name">{fw.name}</div>
                  <div style={{ fontSize: 10.5, color: 'var(--ink-3)' }}>{fw.tag}</div>
                </div>
              </div>
            ))}
          </div>
        </aside>

        {/* Main content */}
        <main className={`main${mobileTab !== 'content' ? ' mobile-hidden' : ''}`}>
          {applied && (
            <div role="status" style={{ position: 'fixed', left: '50%', bottom: 96, transform: 'translateX(-50%)', zIndex: 300, maxWidth: 'calc(100vw - 32px)',
              display: 'flex', alignItems: 'center', gap: 10, padding: '12px 16px', borderRadius: 10, fontSize: 14, fontWeight: 600, boxShadow: '0 6px 24px rgba(0,0,0,.18)',
              background: applied.status === 'failed' ? '#b91c1c' : applied.status === 'saved' ? '#15803d' : 'var(--ink)', color: '#fff' }}>
              <span>
                {applied.status === 'saving' ? `Saving ${plural(applied.count, 'answer')}…`
                  : applied.status === 'failed' ? 'The answers couldn’t be saved. Only admins and circle leads can change the Blueprint.'
                  : `✓ Blueprint updated: ${plural(applied.count, 'answer')} saved${applied.circles ? ', and the circles found are waiting in the Circles step' : ''}.`}
              </span>
              <button onClick={() => setApplied(null)} aria-label="Dismiss" style={{ background: 'none', border: 'none', color: '#fff', fontSize: 16, cursor: 'pointer', padding: 0 }}>×</button>
            </div>
          )}
          {saveFailed && (
            <div role="alert" style={{ margin: '0 0 16px', padding: '10px 14px', borderRadius: 8, fontSize: 13,
              background: 'rgba(220,38,38,0.08)', border: '1px solid rgba(220,38,38,0.35)', color: '#b91c1c' }}>
              Your changes aren&rsquo;t being saved. Only admins and circle leads can change the blueprint.
            </div>
          )}
          {current.kind === 'welcome' && (
            <WelcomeView onStart={() => jumpTo(D.phases[0].steps[0].id)}
              hasProgress={hasProgress} onJumpToDashboard={() => jumpTo('dashboard')}
              onImport={() => openImport()} readOnly={readOnly} />
          )}
          {current.kind === 'dashboard' && (
            <DashboardView values={values} onJump={jumpTo} onPrint={() => setShowDoc(true)} setupTodo={[
              ...(circles.list.length === 0 ? [{ id: 'circles', label: 'Set up your circles', required: true }] : []),
              ...(!branding.logo_url ? [{ id: 'branding', label: 'Add your logo' }] : []),
              ...(!branding.banner_url ? [{ id: 'branding', label: 'Add a banner image' }] : []),
            ]} />
          )}
          {current.kind === 'documents' && (
            <DocumentsStep canEdit={!readOnly} onPrev={goPrev} onNext={goNext} />
          )}
          {current.kind === 'branding' && (
            <BrandingStep canEdit={isAdmin && !readOnly} onPrev={goPrev} onNext={goNext} />
          )}
          {current.kind === 'circles' && (
            <CirclesStep values={values} canEdit={isAdmin && !readOnly}
              onImport={openCirclesImport} onClearFound={clearFoundCircles}
              onPrev={goPrev} onNext={goNext} />
          )}
          {(current as { phaseRef?: PhaseDef }).phaseRef && (
            <StepView
              step={current as StepDef}
              phase={(current as { phaseRef: PhaseDef }).phaseRef}
              values={values}
              onField={handleField}
              onSlider={handleSlider}
              onCheck={handleCheck}
              onNext={goNext}
              onPrev={goPrev}
              onImport={openImport}
              extra={current.id === 's1.4' ? <CommunityValuesEditor canEdit={!readOnly} /> : undefined}
            />
          )}
        </main>

        {/* Right rail */}
        <aside className={`rail${mobileTab === 'stats' ? ' mobile-open' : ''}`}>
          <div className="rail-section">
            <div className="rail-title">Live Diagnostic</div>
            <PillarRadar scores={pillarScores} size={260} />
          </div>
          <div className="rail-section">
            <div className="rail-title">RNF Pillars</div>
            <PillarBars scores={pillarScores} onJump={jumpTo} />
          </div>
          <div className="rail-section">
            <div className="rail-title">5-Spiral Timeline</div>
            <SpiralMini currentSpiral={currentSpiral} completedSpirals={completedSpirals} />
            <div style={{ fontFamily: 'var(--mono)', fontSize: 9.5, color: 'var(--ink-3)', letterSpacing: '0.1em', marginTop: 6 }}>
              CURRENT: SPIRAL {currentSpiral}
            </div>
          </div>
          {readOnly ? (
            <div className="rail-section" style={{ fontSize: 12, color: 'var(--ink-3)', lineHeight: 1.5, background: 'var(--bg-2)', borderRadius: 6, padding: '10px 12px' }}>
              <InlineIcon name="book" />Viewing the community blueprint. Only admins can edit.
            </div>
          ) : (
            <div className="rail-section">
              <button className="btn" style={{ width: '100%', justifyContent: 'center' }}
                onClick={() => setShowImport(true)}>
                <InlineIcon name="spark" />Import from document
              </button>
              <button className="btn btn-ghost" style={{ width: '100%', justifyContent: 'center', marginTop: 8, fontSize: 11 }}
                onClick={() => {
                  if (confirm('Reset all wizard data? This cannot be undone.')) {
                    setValues({})
                    setCurrentId('welcome')
                    createClient().from('blueprints').update({ answers: {}, flags: {} }).eq('id', blueprintId)
                  }
                }}>
                Reset progress
              </button>
            </div>
          )}
        </aside>
      </div>

      {showDoc && (
        <ProjectDocumentModal
          values={values}
          onClose={() => setShowDoc(false)}
          onPrint={handlePrint}
        />
      )}

      {showImport && (
        <ImportModal
          onClose={() => { setShowImport(false); setImportScope(undefined) }}
          currentValues={values}
          scope={importScope}
          canSetBranding={isAdmin && !readOnly}
          onApply={applyImport}
        />
      )}
    </div>
  )
}
