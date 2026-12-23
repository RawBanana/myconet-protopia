'use client'
import { useServerState } from '@/core/lib/use-server-state'
import { Button, Icon, InlineIcon, PageHeader, StatusPill as V4Pill } from '@/core/components/v4'
import { useState } from 'react'
import { createClient } from '@/core/lib/supabase/client'
import { formatDeadline, fmtDate } from '@/core/lib/format'
import { moduleOn } from '@/core/lib/modules'
import NewProjectModal from './NewProjectModal'
import { FormField, FocusInput, FocusTextarea } from './AgreementFormFields'

// ─── Types ────────────────────────────────────────────────────────────────────

interface Project {
  id: string
  title: string
  description: string | null
  status: string
  open_for_collaborators: boolean
  needs: string[] | null
  deadline: string | null
  lead_user_id: string | null
  created_by: string | null
  lead_name: string | null
  lead_initial: string
  lead_color: string
}

interface Agreement {
  id: string
  project_id: string
  work_description: string
  expected_reward: string
  status: string
  created_at: string
}

interface Props {
  projects: Project[]
  myAgreements: Agreement[]
  userRole: string
  userId: string | null
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

// ─── Sub-components ───────────────────────────────────────────────────────────

function FilterChip({
  label,
  active,
  dashed,
  onClick,
}: {
  label: string
  active?: boolean
  dashed?: boolean
  onClick?: () => void
}) {
  return (
    <button
      onClick={onClick}
      style={{
        fontSize: 12,
        fontWeight: active ? 700 : 500,
        padding: '5px 13px',
        borderRadius: 20,
        border: dashed
          ? '1.5px dashed var(--rule)'
          : active
          ? '1px solid transparent'
          : '1px solid var(--rule)',
        background: active ? 'var(--ink)' : 'transparent',
        color: active ? 'var(--bg)' : 'var(--ink-3)',
        cursor: 'pointer',
        whiteSpace: 'nowrap' as const,
        transition: 'all 120ms',
      }}
    >
      {label}
    </button>
  )
}

function ProjectCard({
  project,
  selected,
  onClick,
}: {
  project: Project
  selected: boolean
  onClick: () => void
}) {
  const needs = project.needs ?? []
  return (
    <button
      onClick={onClick}
      style={{
        width: '100%',
        textAlign: 'left',
        background: 'var(--surface)',
        border: `1px solid ${selected ? 'var(--m6)' : 'var(--rule)'}`,
        borderRadius: 10,
        padding: '14px 16px',
        cursor: 'pointer',
        transition: 'border-color 120ms, box-shadow 120ms',
        boxShadow: selected
          ? '0 0 0 3px color-mix(in srgb, var(--m6) 12%, transparent)'
          : 'var(--shadow-sm)',
        display: 'block',
      }}
    >
      {/* Top row: avatar + name + status pill */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 9, marginBottom: 6 }}>
        <div
          style={{
            width: 28,
            height: 28,
            borderRadius: '50%',
            background: project.lead_color,
            display: 'grid',
            placeItems: 'center',
            flexShrink: 0,
          }}
        >
          <span style={{ fontSize: 11, fontWeight: 700, color: '#fff' }}>
            {project.lead_initial}
          </span>
        </div>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontSize: 13.5, fontWeight: 700, color: 'var(--ink)', lineHeight: 1.2, marginBottom: 1 }}>
            {project.title}
          </div>
          <div style={{ fontFamily: 'var(--mono)', fontSize: 10.5, color: 'var(--ink-4)', letterSpacing: '0.02em' }}>
            by {project.lead_name ?? 'Unknown'} · deadline {formatDeadline(project.deadline)}
          </div>
        </div>
        <span
          style={{
            fontSize: 10,
            fontWeight: 700,
            letterSpacing: '0.06em',
            textTransform: 'uppercase' as const,
            color: 'var(--rv-good, #15803d)',
            background: 'var(--rv-good-bg, #15803d12)',
            padding: '2px 8px',
            borderRadius: 20,
            flexShrink: 0,
            whiteSpace: 'nowrap' as const,
          }}
        >
          ● OPEN
        </span>
      </div>

      {/* Description */}
      {project.description && (
        <p style={{ fontSize: 12, color: 'var(--ink-2)', lineHeight: 1.5, margin: '0 0 8px', paddingLeft: 37 }}>
          {project.description}
        </p>
      )}

      {/* Needs chips */}
      {needs.length > 0 && (
        <div style={{ display: 'flex', flexWrap: 'wrap' as const, gap: 5, paddingLeft: 37, alignItems: 'center' }}>
          <span style={{ fontFamily: 'var(--mono)', fontSize: 9.5, fontWeight: 700, letterSpacing: '0.08em', textTransform: 'uppercase' as const, color: 'var(--ink-4)', marginRight: 2 }}>
            NEEDS
          </span>
          {needs.map((tag, i) => (
            <span
              key={i}
              style={{
                fontSize: 11,
                fontWeight: 500,
                color: 'color-mix(in srgb, var(--m6) 80%, var(--ink))',
                background: 'color-mix(in srgb, var(--m6) 9%, var(--surface))',
                border: '1px solid color-mix(in srgb, var(--m6) 18%, transparent)',
                padding: '2px 8px',
                borderRadius: 12,
              }}
            >
              {tag}
            </span>
          ))}
        </div>
      )}
    </button>
  )
}


// ─── Main component ───────────────────────────────────────────────────────────

export default function AgreementsClient({
  projects,
  myAgreements: initialAgreements,
  userRole,
  userId,
}: Props) {
  const supabase = createClient()

  const [myAgreements, setMyAgreements] = useServerState<Agreement[]>(initialAgreements)
  const [selectedId, setSelectedId] = useState<string | null>(projects[0]?.id ?? null)
  const [view, setView] = useState<'mine' | 'browse'>('mine')
  const [filter, setFilter] = useState<'open' | 'mine' | 'all'>('open')
  const [workDescription, setWorkDescription] = useState('')
  const [expectedReward, setExpectedReward] = useState('')
  const [conditions, setConditions] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [submitted, setSubmitted] = useState(false)
  const [submitError, setSubmitError] = useState<string | null>(null)
  const [showNewProject, setShowNewProject] = useState(false)

  const isExplorer = userRole === 'explorer'
  const isGuest = !userId

  // Existing proposal for the currently selected project
  const existingAgreement = myAgreements.find(a => a.project_id === selectedId) ?? null
  // Can resubmit if draft or rejected; anything else blocks a new submission
  const canResubmit = existingAgreement?.status === 'draft' || existingAgreement?.status === 'rejected'
  const hasBlockingProposal = !!existingAgreement && !canResubmit

  // Filter logic
  const myProjectIds = new Set(myAgreements.map(a => a.project_id))
  const openProjects = projects.filter(p => ['backlog', 'in_progress', 'review'].includes(p.status) && p.open_for_collaborators)
  const mineProjects = projects.filter(p => myProjectIds.has(p.id))
  const filteredProjects =
    filter === 'open'
      ? openProjects
      : filter === 'mine'
      ? mineProjects
      : projects

  const selectedProject = projects.find(p => p.id === selectedId) ?? null

  async function handleSendProposal() {
    if (!userId || !selectedId || !workDescription.trim() || !expectedReward.trim()) return
    setSubmitting(true)
    setSubmitError(null)

    const { data: inserted, error } = await supabase
      .from('collaboration_agreements')
      .upsert({
        user_id: userId,
        project_id: selectedId,
        work_description: workDescription.trim(),
        expected_reward: expectedReward.trim(),
        conditions: conditions.trim() || null,
        status: 'pending',
      }, { onConflict: 'project_id,user_id' })
      .select('id, created_at')
      .single()

    if (error) {
      setSubmitError(error.message)
      setSubmitting(false)
      return
    }

    setMyAgreements(prev => [
      {
        id: inserted.id,
        project_id: selectedId,
        work_description: workDescription.trim(),
        expected_reward: expectedReward.trim(),
        status: 'pending',
        created_at: inserted.created_at,
      },
      ...prev,
    ])
    setSubmitted(true)
    setSubmitting(false)
    setWorkDescription('')
    setExpectedReward('')
    setConditions('')
  }

  async function handleSaveDraft() {
    if (!userId || !selectedId) return
    setSubmitting(true)
    setSubmitError(null)

    const { error } = await supabase.from('collaboration_agreements').upsert({
      user_id: userId,
      project_id: selectedId,
      work_description: workDescription.trim() || '(draft)',
      expected_reward: expectedReward.trim() || '(draft)',
      conditions: conditions.trim() || null,
      status: 'draft',
    }, { onConflict: 'project_id,user_id' })

    if (error) {
      setSubmitError(error.message)
    } else {
      setSubmitted(true)
    }
    setSubmitting(false)
  }

  // ── Render ──────────────────────────────────────────────────────────────────

  return (
    <div className="v4-page v4-page--wide">
      <PageHeader eyebrow="Working together" title="Agreements"
        subtitle="An agreement is an offer to help on a task: what you give, and what you’d like back."
        actions={<>
          <Button variant="secondary" icon="plus" onClick={() => setShowNewProject(true)}>Suggest a task</Button>
          <Button variant="next" onClick={() => setView('browse')}>Find a task</Button>
        </>} />

      {/* Tab row */}
      <div className="v4-chiprow" role="tablist">
        <button type="button" role="tab" aria-selected={view === 'mine'} className={`v4-chip${view === 'mine' ? ' v4-chip--on' : ''}`} onClick={() => setView('mine')}>Yours{myAgreements.length ? <span className="v4-chip__count">{myAgreements.length}</span> : null}</button>
        <button type="button" role="tab" aria-selected={view === 'browse'} className={`v4-chip${view === 'browse' ? ' v4-chip--on' : ''}`} onClick={() => setView('browse')}>Find a project<span className="v4-chip__count">{openProjects.length}</span></button>
      </div>

      {/* ── MY AGREEMENTS VIEW ── */}
      {view === 'mine' && (
        myAgreements.length === 0 ? (
          <div className="v4-empty"><span className="v4-empty__art"><Icon name="handshake" size={30} /></span><b>No agreements yet</b>
            <p>Find a task you’d like to help on and offer what you can give.</p>
            <Button onClick={() => setView('browse')}>Find a task →</Button></div>
        ) : (
          <div className="ag6-list">
            <div className="v4-list">
              {myAgreements.map(a => {
                const proj = projects.find(p => p.id === a.project_id)
                const st = a.status === 'accepted' || a.status === 'active' ? 'done' : a.status === 'completed' ? 'idea' : a.status === 'rejected' ? 'no' : a.status === 'draft' ? 'idea' : 'review'
                const label = ({ accepted: 'Accepted', active: 'Active', completed: 'Completed', rejected: 'Declined', pending: 'Waiting for an answer', draft: 'Draft' } as Record<string, string>)[a.status] ?? a.status
                return (
                  <div key={a.id} className="v4-row ag6-row">
                    <span className="v4-row__lead"><span className="v4-tile v4-tile--yellow"><Icon name="handshake" /></span></span>
                    <span className="v4-row__main">
                      <b>{proj?.title ?? 'Task'}: {a.work_description}</b>
                      <small>You offer{a.expected_reward ? ` · in return: ${a.expected_reward}` : ''} · {fmtDate(a.created_at, 'day')}</small>
                    </span>
                    <span className="v4-row__trail"><V4Pill status={st} label={label} /></span>
                  </div>
                )
              })}
            </div>
            <p className="v4-mt"><Button variant="secondary" icon="plus" onClick={() => setView('browse')}>Offer on another task</Button></p>
          </div>
        )
      )}

      {/* ── BROWSE & PROPOSE VIEW ──────────────────────────────── */}
      {view === 'browse' && (
      <div
        className="agreements-split"
        style={{ display: 'grid', gridTemplateColumns: '1fr 1.05fr', gap: 18, alignItems: 'start' }}
      >
        {/* LEFT — project list */}
        <div>
          {/* Filter chips */}
          <div style={{ display: 'flex', gap: 6, marginBottom: 14, alignItems: 'center', flexWrap: 'wrap' as const }}>
            <FilterChip label={`Open · ${openProjects.length}`} active={filter === 'open'} onClick={() => setFilter('open')} />
            <FilterChip label="Mine" active={filter === 'mine'} onClick={() => setFilter('mine')} />
            <FilterChip label="All tasks" active={filter === 'all'} onClick={() => setFilter('all')} />
            <div style={{ flex: 1 }} />
            <FilterChip label="↕ Soonest deadline" dashed />
          </div>

          {/* Project cards */}
          <div style={{ display: 'flex', flexDirection: 'column' as const, gap: 8 }}>
            {filteredProjects.length === 0 ? (
              <div style={{ background: 'var(--bg-2)', border: '1px solid var(--rule)', borderRadius: 10, padding: '32px 20px', textAlign: 'center' as const }}>
                <p style={{ fontSize: 13, color: 'var(--ink-4)', margin: 0 }}>
                  {filter === 'mine' ? "You haven't offered help on any tasks yet." : 'No tasks open for help right now.'}
                </p>
              </div>
            ) : (
              filteredProjects.map(p => (
                <ProjectCard
                  key={p.id}
                  project={p}
                  selected={selectedId === p.id}
                  onClick={() => {
                    setSelectedId(p.id)
                    setSubmitted(false)
                    setSubmitError(null)
                    setWorkDescription('')
                    setExpectedReward('')
                    setConditions('')
                  }}
                />
              ))
            )}
          </div>
        </div>

        {/* RIGHT — agreement form */}
        <div
          style={{
            background: 'var(--surface)',
            border: '1px solid var(--rule)',
            borderRadius: 10,
            boxShadow: 'var(--shadow-sm)',
            overflow: 'hidden',
            position: 'sticky' as const,
            top: 20,
          }}
        >
          {selectedProject ? (
            <>
              {/* Form header */}
              <div
                style={{
                  background: 'color-mix(in srgb, var(--m6) 8%, var(--surface))',
                  borderBottom: '1px solid var(--rule)',
                  padding: '16px 20px',
                }}
              >
                <div
                  style={{
                    fontFamily: 'var(--mono)',
                    fontSize: 9.5,
                    fontWeight: 700,
                    letterSpacing: '0.12em',
                    textTransform: 'uppercase' as const,
                    color: 'var(--ink-4)',
                    marginBottom: 8,
                  }}
                >
                  Propose your support for
                </div>
                <h3
                  style={{
                    fontFamily: 'var(--display)',
                    fontSize: 18,
                    color: 'var(--ink)',
                    lineHeight: 1.2,
                    marginBottom: 6,
                  }}
                >
                  {selectedProject.title}
                </h3>
                <div style={{ fontFamily: 'var(--mono)', fontSize: 11, color: 'var(--ink-3)' }}>
                  Project lead · {selectedProject.lead_name ?? 'Unknown'} · Deadline {formatDeadline(selectedProject.deadline)}
                </div>
              </div>

              {/* Form body */}
              <div style={{ padding: 20, position: 'relative' as const }}>

                {/* Explorer lock overlay */}
                {(isExplorer || isGuest) && (
                  <div
                    style={{
                      position: 'absolute' as const,
                      inset: 0,
                      background: 'color-mix(in srgb, var(--bg) 80%, transparent)',
                      backdropFilter: 'blur(2px)',
                      display: 'flex',
                      flexDirection: 'column' as const,
                      alignItems: 'center',
                      justifyContent: 'center',
                      zIndex: 10,
                      borderRadius: '0 0 10px 10px',
                      gap: 10,
                      padding: '24px',
                      textAlign: 'center' as const,
                    }}
                  >
                    <span style={{ color: 'var(--ink-3)' }}><Icon name="lock" size={28} /></span>
                    <p style={{ fontSize: 14, fontWeight: 600, color: 'var(--ink-2)', margin: 0 }}>
                      {isGuest ? 'Sign in to propose' : 'Complete M05 Join to unlock'}
                    </p>
                    <p style={{ fontSize: 12.5, color: 'var(--ink-3)', lineHeight: 1.5, margin: 0, maxWidth: 260 }}>
                      {isGuest
                        ? 'Create a free account to submit collaboration proposals.'
                        : 'Once your join application is accepted you can submit proposals.'}
                    </p>
                    {isGuest ? (
                      <a
                        href="/auth/signup"
                        style={{
                          fontSize: 13,
                          fontWeight: 700,
                          color: '#fff',
                          background: 'var(--m6)',
                          padding: '8px 20px',
                          borderRadius: 8,
                          textDecoration: 'none',
                          marginTop: 4,
                        }}
                      >
                        Create account
                      </a>
                    ) : (
                      <a
                        href="/join"
                        style={{
                          fontSize: 13,
                          fontWeight: 700,
                          color: '#fff',
                          background: 'var(--m6)',
                          padding: '8px 20px',
                          borderRadius: 8,
                          textDecoration: 'none',
                          marginTop: 4,
                        }}
                      >
                        Go to M05 Join →
                      </a>
                    )}
                  </div>
                )}

                {/* Success state */}
                {submitted ? (
                  <div style={{ textAlign: 'center' as const, padding: '24px 0' }}>
                    <div style={{ marginBottom: 12, color: 'var(--ink-3)' }}><Icon name="party" size={36} /></div>
                    <p style={{ fontSize: 15, fontWeight: 600, color: 'var(--ink)', marginBottom: 6 }}>
                      Proposal sent!
                    </p>
                    <p style={{ fontSize: 13, color: 'var(--ink-3)', lineHeight: 1.5 }}>
                      The project lead will review your proposal within 48 hours.
                    </p>
                    <button
                      onClick={() => {
                        setSubmitted(false)
                        setSelectedId(
                          filteredProjects.find(p => p.id !== selectedId)?.id ?? filteredProjects[0]?.id ?? null
                        )
                      }}
                      style={{
                        marginTop: 16,
                        fontSize: 13,
                        fontWeight: 600,
                        color: 'var(--m6)',
                        background: 'transparent',
                        border: '1px solid var(--m6)',
                        padding: '7px 18px',
                        borderRadius: 8,
                        cursor: 'pointer',
                      }}
                    >
                      View another project
                    </button>
                  </div>
                ) : hasBlockingProposal ? (
                  /* Existing proposal — prevent duplicate submission */
                  (() => {
                    const STATUS_INFO: Record<string, { label: string; color: string; desc: string }> = {
                      pending:   { label: 'Proposed',      color: '#f59e0b', desc: 'Your proposal is waiting for the task lead to review it.' },
                      accepted:  { label: 'Accepted',      color: '#22c55e', desc: 'Your proposal was accepted. Keep an eye on Operations for next steps.' },
                      active:    { label: 'Active',        color: '#3b82f6', desc: 'This collaboration is active. Deliver what you promised!' },
                      completed: { label: 'Completed',     color: '#94a3b8', desc: 'This collaboration is marked complete. Well done.' },
                    }
                    const info = STATUS_INFO[existingAgreement!.status] ?? STATUS_INFO.pending
                    return (
                      <div style={{ padding: '8px 0' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 16 }}>
                          <div style={{ width: 8, height: 8, borderRadius: '50%', background: info.color, flexShrink: 0 }} />
                          <span style={{ fontSize: 13, fontWeight: 700, color: 'var(--ink)' }}>{info.label}</span>
                        </div>
                        <p style={{ fontSize: 13, color: 'var(--ink-3)', lineHeight: 1.55, marginBottom: 16 }}>{info.desc}</p>
                        <div style={{ background: 'var(--bg-2)', border: '1px solid var(--rule)', borderRadius: 8, padding: '12px 14px', fontSize: 12, color: 'var(--ink-3)', lineHeight: 1.55 }}>
                          <div style={{ marginBottom: 6 }}>
                            <strong style={{ color: 'var(--ink-2)' }}>Will do:</strong> {existingAgreement!.work_description}
                          </div>
                          <div>
                            <strong style={{ color: 'var(--ink-2)' }}>Expects:</strong> {existingAgreement!.expected_reward}
                          </div>
                        </div>
                      </div>
                    )
                  })()
                ) : (
                  <>
                    <FormField
                      label="What I'll contribute"
                      hint="Be specific — time, skill, materials, money"
                    >
                      <FocusTextarea
                        value={workDescription}
                        onChange={setWorkDescription}
                        placeholder="e.g. I'll design the landing page wireframes over 2 weeks…"
                      />
                    </FormField>

                    <FormField label="What I expect in return">
                      <FocusTextarea
                        value={expectedReward}
                        onChange={setExpectedReward}
                        placeholder={moduleOn('points') ? 'e.g. 200 contribution points and public credit…' : 'e.g. public credit and a meal on work days…'}
                      />
                    </FormField>

                    <FormField label="Conditions / fine print">
                      <FocusInput
                        value={conditions}
                        onChange={setConditions}
                        placeholder="Anything that would change your mind…"
                      />
                    </FormField>

                    {/* Info box */}
                    <div
                      style={{
                        background: 'var(--bg-2)',
                        border: '1px solid var(--rule-soft, var(--rule))',
                        borderRadius: 8,
                        padding: '12px 14px',
                        marginBottom: 20,
                        fontSize: 12,
                        color: 'var(--ink-3)',
                        lineHeight: 1.55,
                      }}
                    >
                      <InlineIcon name="info" />
                      The project lead reviews proposals within 48 hours. If accepted, your agreement is logged and feeds Operations (tasks) and Contributions (points) automatically.
                    </div>

                    {submitError && (
                      <p style={{ fontSize: 12, color: '#ef4444', marginBottom: 12 }}>
                        {submitError}
                      </p>
                    )}

                    {/* Action buttons */}
                    <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10 }}>
                      <button
                        onClick={handleSaveDraft}
                        disabled={submitting}
                        style={{
                          fontSize: 13,
                          fontWeight: 600,
                          padding: '9px 18px',
                          borderRadius: 8,
                          border: '1px solid var(--rule)',
                          background: 'var(--surface)',
                          color: 'var(--ink-2)',
                          cursor: submitting ? 'not-allowed' : 'pointer',
                          opacity: submitting ? 0.6 : 1,
                          transition: 'opacity 120ms',
                        }}
                      >
                        Save as draft
                      </button>
                      <button
                        onClick={handleSendProposal}
                        disabled={submitting || !workDescription.trim() || !expectedReward.trim()}
                        style={{
                          fontSize: 13,
                          fontWeight: 700,
                          padding: '9px 20px',
                          borderRadius: 8,
                          border: 'none',
                          background: 'var(--m6)',
                          color: '#fff',
                          cursor:
                            submitting || !workDescription.trim() || !expectedReward.trim()
                              ? 'not-allowed'
                              : 'pointer',
                          opacity:
                            submitting || !workDescription.trim() || !expectedReward.trim()
                              ? 0.5
                              : 1,
                          transition: 'opacity 120ms',
                        }}
                      >
                        {submitting ? 'Sending…' : 'Send proposal →'}
                      </button>
                    </div>
                  </>
                )}
              </div>
            </>
          ) : (
            <div style={{ padding: '48px 24px', textAlign: 'center' as const }}>
              <p style={{ fontSize: 13, color: 'var(--ink-4)' }}>
                Select a project to propose your support.
              </p>
            </div>
          )}
        </div>
      </div>
      )}

      {showNewProject && userId && (
        <NewProjectModal userId={userId} onClose={() => setShowNewProject(false)} />
      )}
    </div>
  )
}
