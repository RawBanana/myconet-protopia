'use client'

import { useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { ModalShell } from '@/core/components/ModalShell'
import { Button, Icon, Result } from '@/core/components/v4'
import { createClient } from '@/core/lib/supabase/client'
import { fmtDate } from '@/core/lib/format'
import { finds, kindOf, STATUS_WORDS, type Asset } from '../assets'
import { posting } from '../PostingPlan'
import { platformLabel, UNSURE } from '../postiz'
import { ACCEPT, addFile, addRows, tileIcon, useSigned } from '../files'
import { api, WhyLine, type Person, type Viewer } from './PlanView'
import { Places } from './SlotsDialog'
import { canPost, fit, goesTo, PLATFORM_NAMES, STAND, takes, topicFields, topics, type Ctx, type Item, type Stand, type Topic } from './lib'

const FOLDER = 'From people here'
type Change = Record<string, unknown>

/** One post of one day: what it's about, its picture or clip and words, its hour and places, and the yes */
export default function PostDialog({ item: i, at, ctx, people, now, team, admin, userId, postiz, saving, failed, onYes, onHand, onClose }: {
  item: Item; at: Stand; ctx: Ctx; people: Person[]; now: string; saving: boolean; failed: string
  onYes: () => Promise<boolean>; onHand: () => Promise<void>; onClose: () => void
} & Viewer) {
  const router = useRouter()
  const [picking, setPicking] = useState(false)
  const [note, setNote] = useState(i.row?.note ?? '')
  const [own, setOwn] = useState<string | null>(null)
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const a = i.asset, src = useSigned(a ? [a.path] : [])(a?.path ?? null)
  const over = `${i.day}T${i.at}` < now, locked = i.posts.some(p => p.state !== 'error')
  const maker = people.find(p => p.id === i.slot.maker_id)?.name ?? null
  const mayPlan = team && !over && !locked
  const mayWrite = !over && !locked && !!a && at !== 'skipped' && (team || (a.created_by === userId && i.row?.state !== 'yes'))
  // Who makes it, or anyone when nobody does, puts their own in
  const mayAdd = !over && !locked && i.slot.id !== 'auto' && i.row?.state !== 'skipped' && (team || (i.row?.state !== 'yes' && (!i.slot.maker_id || i.slot.maker_id === userId) && (!a || a.created_by === userId)))
  const kept = i.suggested && i.topic ? topicFields(i.topic) : {}
  const working = !!busy || saving
  const cant = a ? [...new Set(i.platforms.flatMap(p => { const no = takes(p, a); return no ? [no] : [] }))] : []

  async function save(p: Change, word = 'Saving…') {
    setBusy(word); setError('')
    const { error: e } = await api().rpc('marketing_plan_set', { p_day: i.day, p_slot: i.slot.id, p })
    setBusy('')
    if (e) { setError(e.message); return false }
    router.refresh()
    return true
  }
  // A suggestion becomes the plan with the first thing someone changes in it; who isn't on the team only adds the file
  const change = (p: Change) => save(team ? { ...kept, ...(i.suggested && a ? { asset_id: a.id } : {}), ...p } : p)
  /** The words are the file's own, so they are the same on the assets page */
  async function write(text: string) {
    const caption = text.trim() ? text : null
    if (!a || caption === (a.caption ?? null)) return
    setBusy('Saving…'); setError('')
    const { data, error: e } = await createClient().from('marketing_assets').update({ caption }).eq('id', a.id).select('id')
    setBusy(''); setError(e?.message ?? (data?.length ? '' : 'That can’t be changed.'))
    router.refresh()
  }
  const about = (t: Topic | null) => save(t ? { ...topicFields(t), asset_id: a && !i.suggested ? a.id : '' } : { topic: '', topic_kind: '', topic_id: '', topic_mark: '' })

  async function upload(file: File) {
    setBusy('Adding it…'); setError('')
    const db = createClient()
    let folder = ctx.folders.find(f => f.name.toLowerCase() === FOLDER.toLowerCase() && !f.parent_id)?.id
    if (!folder) {
      const { data } = await db.from('marketing_folders').insert({ name: FOLDER }).select('id').single()
      folder = data?.id
    }
    const row = folder ? await addFile(file, folder, userId, { reason: 'Show the place', uses: [file.type.startsWith('video/') ? 'reel' : 'post'] }).catch(() => 'The connection dropped. Try again.') : 'The connection dropped. Try again.'
    const why = typeof row === 'string' ? row : await addRows([row])
    const { data: made } = typeof row === 'string' || why ? { data: null } : await db.from('marketing_assets').select('id').eq('path', row.path).maybeSingle()
    setBusy('')
    if (!made) { setError(why || 'The connection dropped. Try again.'); return }
    await change({ asset_id: made.id, people_ok: false })
  }
  async function takeOff(id: string, channel: string) {
    if (!window.confirm(`Take it off the schedule for ${channel}?`)) return
    setBusy('Saving…'); setError(await posting({ action: 'cancel', id }) ?? ''); setBusy('')
    router.refresh()
  }

  return (
    <ModalShell title={<>{fmtDate(i.day, 'weekday')}, {i.at} · {i.slot.name}</>} onClose={onClose} maxWidth={640}>
      {at === 'changed' && <p className="v4-error-box" role="alert">{i.changed === 'gone' ? `“${i.topic?.title}” isn’t on any more.` : `“${i.topic?.title}” was moved since this was planned.`} {locked ? 'Take it off the schedule if it no longer fits.' : 'Choose what it’s about again, then say yes once more.'}</p>}
      {a && at !== 'skipped' && (
        <div className="mkt-show">{kindOf(a.path) === 'video' ? <video src={src ?? undefined} controls playsInline preload="metadata" /> : src && <img src={src} alt={a.name} />}</div>
      )}
      <p className="mkt-hint pln-line"><Result tone={STAND[at].tone} icon={null}>{STAND[at].label}</Result>{goesTo(i).map(p => PLATFORM_NAMES[p]).join(', ')}{maker && <span>{maker} makes it</span>}</p>
      {at === 'yes' && !postiz && <p className="mkt-hint">It goes into the schedule once our channels are connected.</p>}
      {mayWrite ? <label className="v4-field pln-write"><span>Words that go with it{at === 'yes' && <small>changing them asks for a new yes</small>}</span>
        <textarea key={a!.id} className="v4-input" rows={a!.caption ? 5 : 3} maxLength={3000} defaultValue={a!.caption ?? ''} onBlur={e => void write(e.target.value)} /></label>
        : a && at !== 'skipped' && a.caption && <p className="mkt-words pln-caption" translate="no">{a.caption}</p>}
      {a && at !== 'skipped' && <p className="mkt-hint"><Link className="pln-link" href={`/marketing?asset=${a.id}`} prefetch={false}>Open the file</Link></p>}
      {cant.map(c => <p key={c} className="mkt-hint">{c}</p>)}
      {at !== 'skipped' && !a && i.topic?.from && i.slot.id !== 'auto' && <p className="pln-brief"><b>{i.topic.title}, {i.topic.from}</b>One real moment, as it is. Ten to thirty seconds, or a photo. Ask everyone who can be recognised.</p>}

      {i.posts.length > 0 && <div className="mkt-plan"><ul>{i.posts.map(p => (
        <li key={p.id}><span><b>{platformLabel(p.platform)}</b> {p.channel_name}{p.error && <small>{p.error}</small>}</span>
          <Result tone={p.state === 'error' ? (p.error === UNSURE ? 'attention' : 'bad') : p.state === 'published' ? 'neutral' : 'good'} icon={null}>{p.state === 'error' ? (p.error === UNSURE ? 'Not sure' : 'Didn’t go') : p.state === 'published' ? 'Posted' : p.state === 'sending' ? 'On its way' : 'Scheduled'}</Result>
          {p.url && <a href={p.url} target="_blank" rel="noopener noreferrer">See it</a>}
          {team && (p.state === 'scheduled' || p.state === 'held') && <Button size="sm" variant="quiet" disabled={working} onClick={() => takeOff(p.id, p.channel_name)}>Take off</Button>}</li>
      ))}</ul></div>}

      <div className="mkt-do">
        {admin && at === 'ask' && <Button icon="check" disabled={working} onClick={() => void onYes()}>{saving ? 'Saving…' : 'Say yes to it'}</Button>}
        {team && at === 'yes' && postiz && <Button icon="calendar" disabled={working} onClick={() => void onHand()}>{saving ? 'Sending to Postiz…' : 'Put it in the schedule'}</Button>}
        {mayAdd && <label className={`v4-btn v4-btn--${a ? 'secondary' : 'primary'} pln-up`}><Icon name="upload" size={16} /><span>{a ? 'Another photo or clip' : 'Add a photo or clip'}</span><input type="file" accept={ACCEPT} disabled={working} onChange={e => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void upload(f) }} /></label>}
        {mayPlan && at !== 'skipped' && <Button variant="secondary" icon="image" disabled={working} onClick={() => setPicking(!picking)}>Choose from our assets</Button>}
        {mayPlan && at !== 'skipped' && a && !i.suggested && <Button variant="quiet" disabled={working} onClick={() => save({ asset_id: '' })}>Take the picture out</Button>}
      </div>
      {mayAdd && a && at !== 'skipped' && <label className="mkt-check"><input type="checkbox" disabled={working} checked={i.row?.people_ok ?? false} onChange={e => void change({ people_ok: e.target.checked })} /><span>Everyone who can be recognised said yes<small>Tick it too when nobody is in it.</small></span></label>}
      {at === 'ask' && !admin && <p className="mkt-hint">An admin says yes before it goes out.</p>}
      {busy && <p className="mkt-hint" role="status">{busy}</p>}
      {(error || failed) && <p className="v4-error-box" role="alert">{error || failed}</p>}
      {picking && <Pick ctx={ctx} item={i} disabled={working} onPick={async x => { if (await change({ asset_id: x.id })) setPicking(false) }} />}

      {mayPlan && (
        <div className="v4-form v4-modal pln-edit">
          {at !== 'skipped' && <>
            <label className="v4-field"><span>What it’s about</span>
              <select className="v4-input" disabled={working} value={own !== null ? 'own' : i.topic ? `${i.topic.kind}:${i.topic.id}` : ''}
                onChange={e => { const v = e.target.value; if (v === 'own') setOwn(''); else { setOwn(null); void about(offers(ctx, i).find(t => `${t.kind}:${t.id}` === v) ?? null) } }}>
                <option value="">Let the plan suggest</option>
                {offers(ctx, i).map(t => <option key={`${t.kind}:${t.id}`} value={`${t.kind}:${t.id}`}>{t.title}</option>)}
                <option value="own">Something else…</option>
              </select>
              {i.suggested && i.topic && <small><WhyLine why={i.topic.why} /></small>}</label>
            {own !== null && <div className="pln-own"><input className="v4-input" aria-label="What it’s about" maxLength={120} value={own} onChange={e => setOwn(e.target.value)} /><Button variant="secondary" disabled={working || !own.trim()} onClick={async () => { if (await save({ topic_kind: 'own', topic_id: '', topic: own, topic_mark: '', ...(i.suggested ? { asset_id: '' } : {}) })) setOwn(null) }}>Save</Button></div>}
            <label className="v4-field"><span>What time</span><input className="v4-input" type="time" disabled={working} defaultValue={i.at} onBlur={e => { if (e.target.value && e.target.value !== i.at) void change({ at: e.target.value }) }} /></label>
            <div className="v4-field"><span>Where</span><Places value={i.platforms} disabled={working} onChange={platforms => void change({ platforms })} /></div>
            <label className="v4-field"><span>Note <small>for who makes it</small></span><textarea className="v4-input" rows={2} maxLength={500} disabled={working} value={note} onChange={e => setNote(e.target.value)} onBlur={() => { if (note.trim() !== (i.row?.note ?? '')) void change({ note }) }} /></label>
          </>}
          <div className="v4-modal__foot">
            {at === 'skipped' ? <Button variant="secondary" disabled={working} onClick={() => save({})}>Post that day after all</Button>
              : <Button variant="quiet" className="v4-modal__left" disabled={working} onClick={() => change({ skipped: true })}>No post this time</Button>}
          </div>
        </div>
      )}
      {!mayPlan && i.row?.note && <p className="mkt-words">{i.row.note}</p>}
    </ModalShell>
  )
}

/** What that day could be about, with what it's about now on top when it's none of those any more */
function offers(ctx: Ctx, i: Item): Topic[] {
  const list: Topic[] = topics(ctx.program, i.day)
  return i.topic && !list.some(t => t.kind === i.topic!.kind && t.id === i.topic!.id) ? [i.topic, ...list] : list
}

function Pick({ ctx, item, disabled, onPick }: { ctx: Ctx; item: Item; disabled: boolean; onPick: (a: Asset) => void }) {
  const [typed, setTyped] = useState('')
  const about = item.topic ? { title: item.topic.title, reason: item.topic.kind === 'step' ? item.topic.title : undefined } : null
  const score = (a: Asset) => (about ? fit(a, about, ctx.folders) * 10 : 0) + (a.status === 'approved' ? 2 : 0) + (a.caption ? 1 : 0)
  const list = ctx.assets.filter(a => canPost(a) && finds(a, ctx.folders, typed)).sort((a, b) => score(b) - score(a) || b.created_at.localeCompare(a.created_at)).slice(0, 24)
  const url = useSigned(list.flatMap(a => a.small_path ?? []))
  return (
    <div className="pln-pick">
      <input className="v4-input" type="search" aria-label="Find a file" placeholder="Find a file" value={typed} onChange={e => setTyped(e.target.value)} />
      {list.length ? <ul className="mkt-grid">{list.map(a => { const s = url(a.small_path); return (
        <li key={a.id}><button type="button" className="mkt-tile" disabled={disabled} onClick={() => onPick(a)}><span className="mkt-pic">{s ? <img src={s} alt="" loading="lazy" /> : <Icon name={tileIcon(a.path)} size={24} />}</span><b>{a.name}</b><small><Result tone={STATUS_WORDS[a.status].tone} icon={null}>{STATUS_WORDS[a.status].label}</Result></small></button></li>
      ) })}</ul> : <p className="mkt-hint">Nothing found.</p>}
    </div>
  )
}
