'use client'
import { useServerState } from '@/core/lib/use-server-state'
import { Button, Chip, Count, Icon, InlineIcon, PageHeader, Result, Tag, type Tone } from '@/core/components/v4'
import { ModalShell } from '@/core/components/ModalShell'
import { COMMUNITY_NAME } from '@/core/lib/instance'
import './governance-review.css'
import { useState, useEffect, useSyncExternalStore } from 'react'
import { useRouter } from 'next/navigation'
import { isJoiningOrAbove } from '@/core/lib/roles'
import Link from 'next/link'
import { createClient } from '@/core/lib/supabase/client'
import { layerVotes, evalLayers, RULE, PEOPLE_CHECKS, APPROVE_AT, type Vote } from '@/core/lib/proposal-checks'
import { fmtDate, plural } from '@/core/lib/format'

type Proposal = {
  id: string
  title: string
  description: string | null
  decision_mode: string
  status: string
  closes_at: string | null
  created_at: string
  proposer: { username: string; first_name: string | null; last_name: string | null } | null
  votes: Vote[]
}

type Comment = {
  id: string
  content: string
  created_at: string
  user: { username: string; first_name: string | null; last_name: string | null } | null
}

// myVotes[proposalId][layer] = vote value
type MyVotes = Record<string, Record<string, string>>

interface Props {
  proposals: Proposal[]
  memberCount: number
  currentUserId: string
  myVotes: MyVotes
  isFullMember: boolean
  isLoggedIn: boolean
  role?: string
  isCircleLead?: boolean
  isAdvisorOrAdmin?: boolean
  /** ?p=<id>: open this proposal (links from the bell) */
  openId?: string | null
}

/** Design review: the Governance list's tab, kept for this visit (sessionStorage; Voting when it can't be read) */
const noSubscribe = () => () => {}
function readSavedTab(): 'voting' | 'decided' {
  try { return sessionStorage.getItem('gov-tab') === 'decided' ? 'decided' : 'voting' } catch { return 'voting' }
}

/** Design review: one part of a proposal's page. On a phone the parts are reordered (the vote and the 4 checks
 *  before the long description); on a computer the two columns stay. Without the review it adds nothing. */
function Part({ a, children }: { a: 'head' | 'live' | 'desc' | 'vote' | 'talk' | 'checks'; children: React.ReactNode }) {
  return <div className={`gv4r-a gv4r-a--${a}`}>{children}</div>
}

/** Design review: "Voting · 3 days left" for the yellow (waiting) Result. */
function votingLabel(closes_at: string | null): string {
  if (!closes_at) return 'Voting'
  const days = Math.floor((new Date(closes_at).getTime() - Date.now()) / 86400000)
  if (days <= 0) return 'Voting · last day'
  return `Voting · ${plural(days, 'day')} left`
}

/**
 * Design review: a proposal is decided once it's approved (2 of 3 people checks), when its voting time is over,
 * or when an admin closed it. Decided proposals sit under Decided, never under Voting.
 */
type Outcome = 'approved' | 'not-approved' | 'voting'
function outcomeOf(p: { status: string; closes_at: string | null }, isLive: boolean): Outcome {
  if (p.status === 'passed' || isLive) return 'approved'
  if (p.status === 'rejected') return 'not-approved'
  if (p.closes_at && new Date(p.closes_at).getTime() < Date.now()) return 'not-approved'
  return 'voting'
}

function ago(ts: string): string {
  const diff = Date.now() - new Date(ts).getTime()
  const mins = Math.floor(diff / 60000)
  if (mins < 60) return `${mins}m ago`
  const hrs = Math.floor(mins / 60)
  if (hrs < 24) return `${hrs}h ago`
  return `${Math.floor(hrs / 24)}d ago`
}

function displayName(u: { first_name: string | null; last_name: string | null; username: string } | null): string {
  if (!u) return 'Unknown'
  return [u.first_name, u.last_name].filter(Boolean).join(' ') || u.username
}

export default function GovernanceClient({
  proposals: initial, memberCount, currentUserId, myVotes: init, isFullMember, isLoggedIn,
  role = 'explorer', isCircleLead = false, isAdvisorOrAdmin = false, openId = null,
}: Props) {
  const supabase = createClient()

  const [proposals, setProposals] = useServerState<Proposal[]>(initial)
  // The v4 look starts on the proposal cards; the classic look opens the first proposal
  const [selectedId, setSelectedId] = useState<string | null>(openId ?? null)
  const [myVotes, setMyVotes] = useServerState<MyVotes>(init)
  const [comments, setComments] = useState<Record<string, Comment[]>>({})
  const [loadingComments, setLoadingComments] = useState(false)
  const [voting, setVoting] = useState(false)
  const [newComment, setNewComment] = useState('')
  const [postingComment, setPostingComment] = useState(false)
  const [showNew, setShowNew] = useState(false)
  const router = useRouter()
  // Design review: a proposal opens at /governance?p=<id>, so the top bar's ‹ Back and the browser's back return
  // to the list. The list remembers its tab for this visit (it opens again after the page reloads).
  const savedTab = useSyncExternalStore(noSubscribe, readSavedTab, () => 'voting' as const)
  const [pickedTab, setPickedTab] = useState<'voting' | 'decided' | null>(null)
  const tab = pickedTab ?? savedTab
  const setTab = (t: 'voting' | 'decided') => { setPickedTab(t); try { sessionStorage.setItem('gov-tab', t) } catch { /* private window */ } }
  const [newTitle, setNewTitle] = useState('')
  const [newDesc, setNewDesc] = useState('')
  const [newDays, setNewDays] = useState('7')
  const [submitting, setSubmitting] = useState(false)
  const [aiChecks, setAiChecks] = useState<Record<string, { confidence: number | null; reasoning: string; loading: boolean }>>({})

  useEffect(() => {
    if (!selectedId || comments[selectedId]) return
    setLoadingComments(true)
    supabase
      .from('proposal_comments')
      .select('id, content, created_at, user:user_profiles!proposal_comments_user_id_fkey(username, first_name, last_name)')
      .eq('proposal_id', selectedId)
      .order('created_at', { ascending: true })
      .then(({ data }) => {
        setComments(prev => ({ ...prev, [selectedId]: (data ?? []) }))
        setLoadingComments(false)
      })
  }, [selectedId])

  // Run AI check when a proposal is selected
  useEffect(() => {
    if (!selectedId) return
    const p = proposals.find(x => x.id === selectedId)
    if (!p || aiChecks[selectedId]) return
    setAiChecks(prev => ({ ...prev, [selectedId]: { confidence: 0, reasoning: '', loading: true } }))
    fetch('/api/governance/ai-check', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title: p.title, description: p.description }),
    })
      .then(r => r.json())
      .then(data => {
        setAiChecks(prev => ({ ...prev, [selectedId]: { confidence: typeof data.confidence === 'number' ? data.confidence : null, reasoning: data.reasoning ?? '', loading: false } }))
      })
      .catch(() => {
        setAiChecks(prev => ({ ...prev, [selectedId]: { confidence: null, reasoning: 'Couldn’t check right now.', loading: false } }))
      })
  }, [selectedId])

  const selected = proposals.find(p => p.id === selectedId) ?? null

  async function castVote(proposalId: string, vote: string, layer: string) {
    if (!currentUserId || voting) return
    setVoting(true)
    const prevVote = myVotes[proposalId]?.[layer]
    if (prevVote === vote) {
      await supabase.from('proposal_votes').delete()
        .eq('proposal_id', proposalId).eq('user_id', currentUserId).eq('layer', layer)
      setMyVotes(v => {
        const n = { ...v }
        if (n[proposalId]) { const l = { ...n[proposalId] }; delete l[layer]; n[proposalId] = l }
        return n
      })
      setProposals(ps => ps.map(p => p.id !== proposalId ? p : {
        ...p, votes: p.votes.filter(v => !(v.user_id === currentUserId && v.layer === layer))
      }))
    } else {
      await supabase.from('proposal_votes').upsert(
        { proposal_id: proposalId, user_id: currentUserId, vote, layer },
        { onConflict: 'proposal_id,user_id,layer' }
      )
      setMyVotes(v => ({ ...v, [proposalId]: { ...(v[proposalId] ?? {}), [layer]: vote } }))
      setProposals(ps => ps.map(p => {
        if (p.id !== proposalId) return p
        const rest = p.votes.filter(v => !(v.user_id === currentUserId && v.layer === layer))
        return { ...p, votes: [...rest, { vote, user_id: currentUserId, layer, voter: { role } }] }
      }))
    }
    setVoting(false)
  }

  async function postComment() {
    if (!currentUserId || !newComment.trim() || postingComment || !selectedId) return
    setPostingComment(true)
    const { data } = await supabase
      .from('proposal_comments')
      .insert({ proposal_id: selectedId, user_id: currentUserId, content: newComment.trim() })
      .select('id, content, created_at, user:user_profiles!proposal_comments_user_id_fkey(username, first_name, last_name)')
      .single()
    if (data) {
      setComments(prev => ({ ...prev, [selectedId]: [...(prev[selectedId] ?? []), data] }))
      setNewComment('')
    }
    setPostingComment(false)
  }

  async function submitProposal() {
    if (!currentUserId || !newTitle.trim() || submitting) return
    setSubmitting(true)
    const closes = new Date()
    closes.setDate(closes.getDate() + Math.max(1, parseInt(newDays || '7', 10)))
    const { data } = await supabase
      .from('proposals')
      .insert({
        title: newTitle.trim(),
        description: newDesc.trim() || null,
        proposer_id: currentUserId,
        decision_mode: 'consent',
        closes_at: closes.toISOString(),
      })
      .select(`id, title, description, decision_mode, status, closes_at, created_at,
        proposer:user_profiles!proposals_proposer_id_fkey(username, first_name, last_name),
        votes:proposal_votes(vote, user_id, layer, voter:user_profiles!proposal_votes_user_id_fkey(role))`)
      .single()
    if (data) {
      setProposals(prev => [data, ...prev])
      setSelectedId((data).id)
    }
    setShowNew(false); setNewTitle(''); setNewDesc(''); setNewDays('7')
    setSubmitting(false)
  }

  // ── The v4 look (Sonia's prototype pGovernance / pProposal): proposal cards, then a page per proposal ──
  // Design review: each check named who · how, as in LEXICON.md › Governance; `short` is the "who" for cards
  const CHECKS = [
    { key: 'sociocracy', name: 'Circle leads · consent', short: 'Circle leads', icon: 'circles' as const },
    { key: 'democracy', name: 'All members · majority vote', short: 'All members', icon: 'vote' as const },
    { key: 'merit', name: 'Admins & advisors · expert review', short: 'Admins & advisors', icon: 'shield' as const },
    { key: 'ai', name: 'AI · Blueprint check', short: 'AI', icon: 'spark' as const },
  ]
  // Design review: a check's Result is good (passed), bad (objected, declined or didn't pass in time) or
  // neutral (waiting or still voting). The AI check is advice: good at 80%+ fit, bad under 50%. Words: checkWord.
  const checkTones = (p: Proposal, aiRes?: { confidence: number | null; loading: boolean }): Tone[] => {
    const s = layerVotes(p.votes, 'sociocracy'), m = layerVotes(p.votes, 'merit')
    const e = evalLayers(p)
    const over = outcomeOf(p, e.isLive) === 'not-approved'
    const t = (passed: boolean, against: boolean): Tone => passed ? 'good' : against || over ? 'bad' : 'neutral'
    return [
      t(e.sociocracyPassed, s.clObject > 0),
      t(e.democPassed, false),
      t(e.meritPassed, m.expertReject > 0),
      !aiRes || aiRes.loading || aiRes.confidence === null ? 'neutral' : aiRes.confidence >= 80 ? 'good' : aiRes.confidence < 50 ? 'bad' : 'neutral',
    ]
  }
  // Design review (decision #49): every check says its result in words, in the words of how it decides.
  // Consent: consented / objected · majority vote: passed / not passed · expert review: approved / declined.
  // Waiting is "waiting". The AI check is advice, or its fit when it has one ("fits well").
  const checkWord = (p: Proposal, i: number, tone: Tone, aiRes?: { confidence: number | null; loading: boolean }): string => {
    if (i === 3) {
      if (!aiRes) return 'advice'
      if (aiRes.loading) return 'checking…'
      if (aiRes.confidence === null) return 'couldn’t check'
      return aiRes.confidence >= 80 ? 'fits well' : aiRes.confidence < 50 ? 'doesn’t fit' : 'fits partly'
    }
    if (tone === 'neutral') return 'waiting'
    if (i === 0) return tone === 'good' ? 'consented' : layerVotes(p.votes, 'sociocracy').clObject > 0 ? 'objected' : 'not consented'
    if (i === 1) return tone === 'good' ? 'passed' : 'not passed'
    return tone === 'good' ? 'approved' : layerVotes(p.votes, 'merit').expertReject > 0 ? 'declined' : 'not approved'
  }
  const OUTCOME: Record<Exclude<Outcome, 'voting'>, { tone: Tone; label: string }> = {
    approved: { tone: 'good', label: 'Approved' },
    'not-approved': { tone: 'bad', label: 'Not approved' },
  }
  const outcomeResult = (p: Proposal, o: Outcome) => o === 'voting'
    ? <Result tone="attention" icon="clock">{votingLabel(p.closes_at)}</Result>
    : <Result tone={OUTCOME[o].tone}>{OUTCOME[o].label}</Result>
  /** Four dots, one per check: filled green = passed, red = objected or didn't pass, hollow = waiting.
   *  The fourth (AI) is dashed: it's advice and doesn't count. */
  const dots = (tones: Tone[], passed: number) => (
    <span className="gv4r-dots" role="img" aria-label={`${passed} of ${PEOPLE_CHECKS} people checks passed`}>
      {tones.map((t, i) => <i key={i} className={`gv4r-dot gv4r-dot--${t}${i === 3 ? ' gv4r-dot--ai' : ''}`} />)}
    </span>
  )
  const voteOpts = (layer: string, opts: { vote: string; label: string }[], p: Proposal) => {
    const mine = (myVotes[p.id] ?? {})[layer]
    return (
      <div className="gv4-vote">
        {opts.map(o => (
          <Button key={o.vote} size="sm" variant="secondary" icon={mine === o.vote ? 'check' : undefined}
            onClick={() => castVote(p.id, o.vote, layer)} disabled={voting} aria-pressed={mine === o.vote}
            className={mine === o.vote ? 'gv4r-chosen' : undefined}>{o.label}</Button>
        ))}
        {mine && <span className="v4-hint">Tap your answer again to take it back.</span>}
      </div>
    )
  }
  const sel = selected
  // Design review: no banner. Where a member would vote, one line says what opens it.
  const voteGate = !isFullMember && (
    <div className="v4-card gv4-yourvote gv4r-gate">
      <b>Your vote</b>
      {!isLoggedIn ? (
        <div className="gv4-vote"><Button size="sm" variant="primary" icon="lock" href="/auth/login">Sign in to vote</Button></div>
      ) : role === 'joining' ? (
        <p className="v4-hint"><InlineIcon name="lock" /> You vote once you’re a member: your first accepted agreement makes you one. <a href="/achievements">See your contributions →</a></p>
      ) : (
        <p className="v4-hint"><InlineIcon name="lock" /> Members vote. <a href="/join">Start joining →</a></p>
      )}
    </div>
  )
  // Design review: Voting · Decided. A decided proposal (approved, or voting time over) is never under Voting.
  const withOutcome = proposals.map(p => {
    const e = evalLayers(p)
    return { p, e, o: outcomeOf(p, e.isLive) }
  })
  const votingList = withOutcome.filter(x => x.o === 'voting')
  const decidedList = withOutcome.filter(x => x.o !== 'voting')
  const shown = tab === 'voting' ? votingList : decidedList
  return (
    <div className="v4-page v4-page--wide v4-gov gv4 gv4r">
      {!sel ? (
        <>
          <PageHeader eyebrow="Working together" title="Governance"
            subtitle={<>Every proposal gets 4 checks; approved when {APPROVE_AT} of the {PEOPLE_CHECKS} people checks pass.</>}
            actions={isFullMember ? <Button variant="primary" icon="plus" onClick={() => setShowNew(true)}>New proposal</Button> : undefined} />
          <div className="v4-chiprow">
            <Chip on={tab === 'voting'} onClick={() => setTab('voting')}>Voting <Count n={votingList.length} label={`${votingList.length} voting`} /></Chip>
            <Chip on={tab === 'decided'} onClick={() => setTab('decided')}>Decided <Count n={decidedList.length} label={`${decidedList.length} decided`} /></Chip>
          </div>
          {shown.length === 0 ? (
            <div className="v4-empty"><span className="v4-empty__art"><Icon name="vote" size={30} /></span>
              {tab === 'voting'
                ? <><b>Nothing to vote on</b><p>When someone proposes something, it shows up here for everyone to check.</p></>
                : <><b>No decisions yet</b><p>Approved and not approved proposals show up here.</p></>}
            </div>
          ) : (
            <div className="gv4-cards">
              {shown.map(({ p, e, o }) => {
                const tones = checkTones(p)
                const voted = Object.keys(myVotes[p.id] ?? {}).length > 0
                return (
                  <button key={p.id} type="button" className="v4-card v4-card--link gv4-card" onClick={() => router.push(`/governance?p=${p.id}`)}>
                    <div className="v4-tags gv4-gap gv4r-head">
                      {outcomeResult(p, o)}
                      {dots(tones, e.passed)}
                      {voted && <Tag icon="check">You voted</Tag>}
                    </div>
                    <b className="gv4-title">{p.title}</b>
                    <small className="gv4-by">by {displayName(p.proposer)}</small>
                    {p.description && <p className="gv4-body">{p.description}</p>}
                    <div className="v4-tags gv4-checks">
                      {CHECKS.map((c, i) => (
                        <span key={c.key} title={c.name}>
                          <Result tone={tones[i]} icon={tones[i] === 'neutral' ? c.icon : undefined}>{c.short} · {checkWord(p, i, tones[i])}</Result>
                        </span>
                      ))}
                    </div>
                  </button>
                )
              })}
            </div>
          )}
        </>
      ) : (() => {
        const d = layerVotes(sel.votes, 'democracy'), s = layerVotes(sel.votes, 'sociocracy'), m = layerVotes(sel.votes, 'merit')
        const { passed, isLive } = evalLayers(sel)
        const pct = d.total ? Math.round((d.yes / d.total) * 100) : 0
        const ai = aiChecks[sel.id]
        const list = comments[sel.id] ?? []
        const outcome = outcomeOf(sel, isLive)
        const tones = checkTones(sel, ai)
        // Design review: each check's result in the same words as on the cards (decision #49)
        const resultWord = (i: number): string => {
          const w = checkWord(sel, i, tones[i], ai ?? { confidence: null, loading: true })
          return w.charAt(0).toUpperCase() + w.slice(1)
        }
        const small = [
          s.clTotal === 0 ? 'Waiting for the circle leads' : `${s.clConsent} consent · ${s.clConcern} concern · ${s.clObject} object`,
          `${d.total}${memberCount ? ` of ${memberCount}` : ''} voted · ${d.yes} yes · ${d.no} no${d.total ? ` (${pct}%)` : ''}`,
          m.expertTotal === 0 ? 'Waiting for a review' : `${m.expertApprove} approved · ${m.expertReject} not approved`,
          ai?.loading || !ai ? 'Checking against the Blueprint…' : ai.confidence !== null ? `Fits the Blueprint: ${ai.confidence}%` : 'Couldn’t check right now',
        ]
        return (
          <>
            {/* Design review: the top bar says ‹ Governance (decision #41), so no second back link here */}
            <div className="gv4-split">
              <div>
                <Part a="head">
                <div className="v4-tags gv4-gap gv4r-head">
                  {outcomeResult(sel, outcome)}
                  <span className="gv4r-mark">{dots(tones, passed)}<small>{passed} of {PEOPLE_CHECKS} people checks passed{outcome === 'voting' ? ` · approved at ${APPROVE_AT}` : ''}</small></span>
                </div>
                <h1 className="v4-ph__title gv4-h1">{sel.title}</h1>
                <div className="gv4-progress" aria-label={`${passed} of ${PEOPLE_CHECKS} people checks passed; approved at ${APPROVE_AT}`}>
                  <span className="gv4-track"><i style={{ width: `${(passed / PEOPLE_CHECKS) * 100}%` }} className={isLive ? 'live' : undefined} /><em style={{ left: `${(APPROVE_AT / PEOPLE_CHECKS) * 100}%` }} /></span>
                  <small>{isLive ? 'Approved' : `Approved at ${APPROVE_AT} of ${PEOPLE_CHECKS}`}</small>
                </div>
                <p className="gv4-prose">Proposed by {displayName(sel.proposer)} · {fmtDate(sel.created_at, 'day')}.</p>
                </Part>
                {sel.description && <Part a="desc"><div className="v4-sec gv4r-deshead"><h2>The proposal</h2></div><p className="gv4-prose gv4-desc">{sel.description}</p></Part>}
                {isLive && <Part a="live"><div className="v4-card v4-note gv4-live"><Icon name="check" /><span><b>Approved.</b> This proposal is now a decision. Work can begin.</span></div></Part>}
                <Part a="vote">
                {voteGate}

                {isFullMember && (
                  <div className="v4-card gv4-yourvote">
                    <b>Your vote</b>
                    {voteOpts('democracy', [{ vote: 'yes', label: 'Vote yes' }, { vote: 'no', label: 'Vote no' }], sel)}
                  </div>
                )}
                </Part>

                <Part a="talk">
                <div className="v4-sec"><h2>Discussion · {list.length}</h2></div>
                {loadingComments ? <p className="v4-hint">Loading…</p> : list.length === 0 ? <p className="v4-hint">No comments yet.</p> : (
                  <div className="v4-list">
                    {list.map(cm => (
                      <div key={cm.id} className="v4-row gv4-cm">
                        <span className="v4-row__lead"><span className="v4-avatar">{(cm.user?.first_name?.[0] ?? cm.user?.username?.[0] ?? '?').toUpperCase()}</span></span>
                        <span className="v4-row__main"><b>{displayName(cm.user)} <small className="gv4-ago">{ago(cm.created_at)}</small></b><span className="gv4-cmtext">{cm.content}</span></span>
                      </div>
                    ))}
                  </div>
                )}
                {/* Commenting opens at joining member (decision #74) */}
                {isLoggedIn && !isJoiningOrAbove(role) && (
                  <p className="v4-hint">You can comment once you’ve joined {COMMUNITY_NAME}. <Link href="/join">Start joining</Link></p>
                )}
                {isLoggedIn && isJoiningOrAbove(role) && (
                  <div className="gv4-comment">
                    <textarea className="v4-input" rows={2} value={newComment} onChange={e => setNewComment(e.target.value)} onKeyDown={e => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) postComment() }} placeholder="Add to the discussion… (⌘↵ to send)" />
                    <Button onClick={postComment} disabled={postingComment || !newComment.trim()}>{postingComment ? 'Sending…' : 'Send'}</Button>
                  </div>
                )}
                </Part>
              </div>

              <div>
                <Part a="checks">
                <div className="v4-sec"><h2>4 checks</h2></div>
                <div className="v4-list gv4-checklist">
                  {CHECKS.map((c, i) => (
                    <div key={c.key} className="gv4-check">
                      <div className="gv4-checkrow">
                        <span className="v4-tile v4-tile--grey"><Icon name={c.icon} /></span>
                        <span className="v4-row__main"><b>{c.name}</b><small>{small[i]}</small>
                          {i === 1 && <span className="gv4-bar"><i style={{ width: `${pct}%` }} /></span>}
                        </span>
                        <Result tone={tones[i]}>{resultWord(i)}</Result>
                      </div>
                      {i === 0 && isCircleLead && voteOpts('sociocracy', [{ vote: 'consent', label: 'I consent' }, { vote: 'concern', label: 'I have a concern' }, { vote: 'object', label: 'I object' }], sel)}
                      {/* The vote value stays 'reject' in the database; the button says Decline (LEXICON.md) */}
                      {i === 2 && isAdvisorOrAdmin && voteOpts('merit', [{ vote: 'approve', label: 'Approve' }, { vote: 'reject', label: 'Decline' }], sel)}
                      {i === 3 && ai && !ai.loading && ai.reasoning && <p className="v4-hint gv4-ai">{ai.reasoning}</p>}
                    </div>
                  ))}
                </div>
                <p className="v4-hint v4-mt">{RULE}</p>
                </Part>
              </div>
            </div>
          </>
        )
      })()}

      {showNew && (
        <ModalShell title="New proposal" onClose={() => setShowNew(false)} maxWidth={540}>
          <p className="v4-hint">Every proposal gets 4 checks at once. {RULE}</p>
          <div className="gv4-form">
            <label className="v4-field"><span>Title</span><input className="v4-input" value={newTitle} onChange={e => setNewTitle(e.target.value)} placeholder="e.g. Approve $4k for solar panels" autoFocus /></label>
            <label className="v4-field"><span>Description <small>optional</small></span><textarea className="v4-input" rows={4} value={newDesc} onChange={e => setNewDesc(e.target.value)} placeholder="Context, cost, who benefits…" /></label>
            <label className="v4-field gv4-days"><span>Days open</span><input className="v4-input" type="number" min="1" max="30" value={newDays} onChange={e => setNewDays(e.target.value)} /></label>
          </div>
          <div className="gv4-foot">
            <Button variant="secondary" onClick={() => setShowNew(false)}>Cancel</Button>
            <Button onClick={submitProposal} disabled={submitting || !newTitle.trim()}>{submitting ? 'Sending…' : 'Send proposal'}</Button>
          </div>
        </ModalShell>
      )}
    </div>
  )
}
