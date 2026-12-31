'use client'
import { useSearchParams } from 'next/navigation'
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { Button, Icon, type IconName } from '@/core/components/v4'
import { ModalShell } from '@/core/components/ModalShell'
import { fmtDate } from '@/core/lib/format'
import { COMMUNITY_NAME } from '@/core/lib/instance'
import { chatDb, onPing, refreshHome, useHome, useLive, useTyping } from './live'
import { audienceOf, follows, filesLine, gifLink, groupsOf, inShort, KINDS, mayWrite, mentionAt, mentioned, merge, pieces, REACTIONS, typingWords, whoIn, type ChatHome, type Gif, type Message, type NotifyLevel, type Person, type Topic } from './lib'
import BackLayer from '@/core/components/BackLayer'
import { inApp } from '@/core/lib/native'
import { keepPushMine, pushState, turnPushOff, turnPushOn, type PushState } from './push-client'
import TopicDialog from './TopicDialog'
import GroupDialog from './GroupDialog'
import StartDialog from './StartDialog'
import AiRoom from './AiRoom'
import GifPicker, { measureGif } from './GifPicker'
import FileView from './FileView'
import { clock, MAX_SECONDS } from './files'
import { outgoing, shrink, useVoice, type Outgoing } from './media'
import { Dots, Face, Tile, useGrow } from './bits'
import './chat.css'

/**
 * The community chat: topics on the left, the open topic's messages on the right (one at a time on a phone). Messages arrive
 * live (./live.ts); a topic you've opened stays in memory, so going back to it is instant. First in the list is one's own chat
 * with the assistant (./AiRoom.tsx), at /chat?ask or /chat?ask=<conversation>.
 */
export default function ChatPage({ first, opened, ask: firstAsk, messages: firstMessages }: {
  first: ChatHome; opened: string | null; ask: string | null; messages: Message[] | null
}) {
  const home = useHome(first)!
  const live = useLive()
  const [slug, setSlug] = useState(opened)
  // The assistant's conversation that's open: '' a new one, null when a topic or the list is on screen
  const [ask, setAsk] = useState(firstAsk)
  // The portal's own ‹ goes to /chat when a chat was the first page opened (a notification): then the list shows
  const at = useSearchParams().toString()
  const [was, setWas] = useState(at)
  if (at !== was) {
    setWas(at)
    if (!at && !window.matchMedia('(min-width: 961px)').matches) { setSlug(null); setAsk(null) }
  }
  const topic = ask === null ? home.topics.find(t => t.slug === slug) ?? null : null
  const [byTopic, setByTopic] = useState<Record<string, Message[]>>(() => {
    const t = first.topics.find(x => x.slug === opened)
    return t && firstMessages ? { [t.id]: firstMessages } : {}
  })
  const [error, setError] = useState('')
  const [editing, setEditing] = useState<Topic | 'new' | null>(null)
  // Something new: what kind is chosen in the window
  const [starting, setStarting] = useState(false)
  // A group's id: the window follows the live list, and goes when you're no longer in it
  const [group, setGroup] = useState<string | null>(null)
  const [reported, setReported] = useState<Message[] | null>(null)

  const put = useCallback((id: string, got: Message[]) => setByTopic(all => ({ ...all, [id]: merge(all[id] ?? [], got) })), [])
  const drop = useCallback((id: string, m: number) => setByTopic(all => ({ ...all, [id]: (all[id] ?? []).filter(x => x.id !== m) })), [])
  const load = useCallback(async (id: string, only?: number) => {
    const { data, error: e } = await chatDb().rpc('chat_history', only ? { p_topic: id, p_only: only } : { p_topic: id })
    if (e) { if (!only) setError(e.message); return }
    setError('')
    put(id, data as Message[])
  }, [put])

  // Blocked or not any more: every message is read again, since the database hides them
  const block = async (person: string, on: boolean) => {
    const { error: e } = await chatDb().rpc('chat_block', { p_person: person, p_on: on })
    if (e) return e.message
    setByTopic({})
    if (topic) await load(topic.id)
    await refreshHome()
    return null
  }

  // The server's copy may be a few minutes old (pages stay ready in the browser): show it, then read again
  useEffect(() => { void refreshHome(); void keepPushMine().catch(() => {}) }, [])
  const id = topic?.id
  useEffect(() => { if (id) void load(id) }, [id, load])
  useEffect(() => onPing(p => {
    if (!id) return
    if (p === 'back') void load(id)
    else if (p.topic === id && p.message) void load(id, p.message)
  }), [id, load])

  const open = useCallback((next: string | null) => {
    setSlug(next); setAsk(null)
    window.history.pushState({ fromList: !!next }, '', next ? `/chat?t=${next}` : '/chat')
  }, [])
  // Back to the list: the step that led here, or else in its place, so that going back never opens the chat just left
  const toList = useCallback(() => {
    if ((window.history.state as { fromList?: boolean } | null)?.fromList) { window.history.back(); return }
    setSlug(null); setAsk(null)
    window.history.replaceState(null, '', '/chat')
  }, [])
  const openAsk = useCallback((next: string, replace = false) => {
    setAsk(next)
    window.history[replace ? 'replaceState' : 'pushState']({ fromList: !replace || !!(window.history.state as { fromList?: boolean } | null)?.fromList }, '', next ? `/chat?ask=${next}` : '/chat?ask')
  }, [])
  // Back and forward, a notification tapped while the chat is open, and on a computer the first topic opens by itself
  useEffect(() => {
    const read = () => { const q = new URLSearchParams(window.location.search); setSlug(q.get('t')); setAsk(q.get('ask')) }
    const tapped = (e: MessageEvent) => { if (typeof e.data?.chat === 'string') open(e.data.chat) }
    window.addEventListener('popstate', read)
    navigator.serviceWorker?.addEventListener('message', tapped)
    return () => { window.removeEventListener('popstate', read); navigator.serviceWorker?.removeEventListener('message', tapped) }
  }, [open])
  useEffect(() => {
    const wanted = new URLSearchParams(window.location.search)
    if (!wanted.get('t') && !wanted.has('ask') && window.matchMedia('(min-width: 961px)').matches && first.topics[0]) {
      window.history.replaceState(null, '', `/chat?t=${first.topics[0].slug}`)
      setSlug(first.topics[0].slug) // eslint-disable-line react-hooks/set-state-in-effect -- only the browser knows its width
    }
    if (first.admin && wanted.get('reported')) void chatDb().rpc('chat_reported').then(({ data }) => setReported((data ?? []) as Message[]))
  }, [first])

  const groups = groupsOf(home.topics)
  const full = filesLine(home.filesFull)
  const inGroup = groups.find(t => t.id === group)
  // Someone from outside has only the groups they were let into
  const community = home.access.length > 0
  return (
    <div className={`chat${topic || ask !== null ? ' chat--open' : ''}`}>
      <aside className="chat-topics" aria-label="Topics">
        <div className="chat-topics__head">
          <b>Chats</b>
          {!live && <span className="chat-off" role="status">Reconnecting…</span>}
          {home.admin && <button type="button" className="chat-ic" onClick={() => setEditing('new')} aria-label="Add a topic" title="Add a topic"><Icon name="plus" size={16} /></button>}
        </div>
        {full && <p className="chat-full" role="status"><Icon name="alert" size={16} /><span><b>{full.title}</b> <span>{full.line}</span></span></p>}
        {community && <button type="button" className={`chat-topic${ask !== null ? ' on' : ''}`} aria-current={ask !== null ? 'true' : undefined} onClick={() => openAsk('')}>
          <Tile icon="spark" ai />
          <span className="chat-topic__name"><b>Ask {COMMUNITY_NAME}</b></span>
          <span className="chat-topic__last">Answers from the assistant</span>
        </button>}
        {home.topics.map(t => t.audience !== 'group' && <TopicRow key={t.id} t={t} on={t.id === id} onOpen={() => open(t.slug)} />)}
        <div className="chat-topics__part"><b>Groups and people</b>
          {community && groups.length > 0 && <button type="button" className="chat-ic" onClick={() => setStarting(true)} aria-label="Start a chat" title="Start a chat"><Icon name="plus" size={16} /></button>}</div>
        {groups.map(t => <TopicRow key={t.id} t={t} on={t.id === id} onOpen={() => open(t.slug)} />)}
        {community && (!groups.length || !!home.openGroups) && <button type="button" className="chat-topic" onClick={() => setStarting(true)}>
          <Tile icon={groups.length ? 'users' : 'plus'} />
          <span className="chat-topic__name"><b>{groups.length ? 'Find a group' : 'Start a chat'}</b></span>
          <span className="chat-topic__last">{home.openGroups ? `${home.openGroups} open to you` : 'With one person or a group'}</span>
        </button>}
      </aside>

      {ask !== null ? <AiRoom chat={ask} onOpen={openAsk} onBack={toList} /> : topic ? (
        <Room key={topic.id} home={home} topic={topic} messages={byTopic[topic.id]} error={error} onBack={toList}
          put={put} drop={drop} onBlock={block} onEditTopic={() => (topic.audience === 'group' ? setGroup(topic.id) : setEditing(topic))} />
      ) : (
        <section className="chat-room chat-room--none"><p>{slug ? 'This topic isn’t open to you, or it’s gone.' : 'Choose a topic.'}</p></section>
      )}

      {editing && <TopicDialog topic={editing === 'new' ? null : editing} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); void refreshHome() }} />}
      {starting && <StartDialog me={home.me} open={home.openGroups ?? 0} onUnblock={p => block(p, false)} onClose={() => setStarting(false)}
        onDone={async next => { setStarting(false); await refreshHome(); if (next !== undefined) open(next) }} />}
      {inGroup && <GroupDialog key={group} group={inGroup} kind={inGroup.kind ?? 'private'} community={community} blocked={!!inGroup.face && !!home.blocked?.includes(inGroup.face.id)} onBlock={block} me={home.me} onClose={() => setGroup(null)}
        onDone={async next => { setGroup(null); await refreshHome(); if (next !== undefined) open(next) }} />}
      {reported && <Reported list={reported} topics={home.topics} onClose={() => setReported(null)} onChange={setReported} />}
    </div>
  )
}

function TopicRow({ t, on, onOpen }: { t: Topic; on: boolean; onOpen: () => void }) {
  const quiet = t.notify !== 'all'
  const zone = useZone()
  return (
    <button type="button" className={`chat-topic${on ? ' on' : ''}${t.unread ? ' new' : ''}`} aria-current={on ? 'true' : undefined} onClick={onOpen}>
      <Mark t={t} />
      <span className="chat-topic__name"><b translate={t.audience === 'group' ? 'no' : undefined}>{t.name}</b>{t.audience !== 'community' && t.kind !== 'direct' && t.kind !== 'open' && <Icon name={t.kind === 'outside' ? 'globe' : 'lock'} size={13} label={t.kind === 'outside' ? OUTSIDE : audienceOf(t.audience).line} />}</span>
      <span className="chat-topic__last">{t.last ? `${t.last.mine ? 'You: ' : t.kind === 'direct' ? '' : `${t.last.name.split(' ')[0]}: `}${t.last.body}` : t.about}</span>
      {t.last && <span className="chat-topic__at">{whenShort(t.last.at, zone)}</span>}
      {t.mentions > 0 ? <span className="chat-n">@{t.mentions}</span> : t.unread > 0 && !on && <span className={`chat-n${quiet ? ' chat-n--quiet' : ''}`}>{t.unread > 99 ? '99+' : t.unread}</span>}
    </button>
  )
}

/** The first topics have a mark of their own; the rest say who is in them */
const MARKS: Record<string, IconName> = { general: 'chat', arriving: 'briefcase', house: 'home', ideas: 'sun', team: 'shield' }
const topicIcon = (t: Topic): IconName => t.audience === 'group' ? (t.leadsWrite ? 'megaphone' : 'users') : MARKS[t.slug] ?? (t.audience === 'team' ? 'shield' : t.audience === 'community' ? 'chat' : 'home')
const OUTSIDE = KINDS.find(k => k.key === 'outside')!.line
/** The mark of a chat: a topic's icon, or the face of who you write with */
const Mark = ({ t }: { t: Topic }) => (t.face ? <Face id={t.face.id} name={t.name} avatar={t.face.avatar} /> : <Tile icon={topicIcon(t)} />)
/** The time today, the day before that */
const whenShort = (at: string, zone: string | undefined) => {
  const o = { timeZone: zone }
  return fmtDate(at, 'year', o) === fmtDate(new Date(), 'year', o) ? fmtDate(at, 'time', o) : fmtDate(at, 'day', o)
}

const noop = () => () => {}
/** The server writes times in UTC; the browser then writes them where the reader is */
const useZone = () => useSyncExternalStore(noop, () => undefined, () => 'UTC')

function Room({ home, topic, messages, error, onBack, put, drop, onBlock, onEditTopic }: {
  home: ChatHome; topic: Topic; messages: Message[] | undefined; error: string; onBack: () => void
  put: (id: string, got: Message[]) => void; drop: (id: string, m: number) => void; onBlock: (person: string, on: boolean) => Promise<string | null>; onEditTopic: () => void
}) {
  const zone = useZone()
  const [reply, setReply] = useState<Message | null>(null)
  const [changing, setChanging] = useState<Message | null>(null)
  const [note, setNote] = useState('')
  const [older, setOlder] = useState<'maybe' | 'loading' | 'none'>('maybe')
  // Where "New" goes: what was unread when the topic opened, not what arrives while you look
  const [newFrom] = useState(() => (topic.unread ? topic.seen : null))
  const scroller = useRef<HTMLDivElement>(null)
  const [away, setAway] = useState(false)
  const typing = useTyping(topic.id, home.me)
  const [people, setPeople] = useState<Person[] | null>(null)
  const list = useMemo(() => messages ?? [], [messages])
  const lastId = list.reduce((n, m) => Math.max(n, m.id), 0)

  const asked = useRef(false)
  const wantPeople = useCallback(() => {
    if (asked.current) return
    asked.current = true
    void chatDb().rpc('chat_people', { p_topic: topic.id }).then(({ data }) => { if (data) setPeople(data as Person[]); else asked.current = false })
  }, [topic.id])
  // Someone who hasn't written here yet: their name comes from the topic's people
  const known = (x: string) => list.find(m => m.author === x)?.name ?? people?.find(p => p.id === x)?.name
  const stranger = typing.ids.some(x => !known(x))
  useEffect(() => { if (stranger) wantPeople() }, [stranger, wantPeople])
  const typers = typing.ids.filter(x => !home.blocked?.includes(x)).map(x => known(x) ?? 'Someone')

  // Seen: on the screen, in a tab someone is looking at
  const seen = useRef(topic.seen)
  useEffect(() => {
    const mark = () => {
      if (document.visibilityState !== 'visible' || !document.hasFocus() || away || lastId <= seen.current) return
      seen.current = lastId
      void chatDb().rpc('chat_mark_seen', { p_topic: topic.id, p_id: lastId }).then(() => refreshHome())
    }
    mark()
    window.addEventListener('focus', mark)
    document.addEventListener('visibilitychange', mark)
    return () => { window.removeEventListener('focus', mark); document.removeEventListener('visibilitychange', mark) }
  }, [lastId, away, topic.id])

  const loadOlder = async () => {
    const from = list.find(m => m.id > 0)?.id
    if (!from || older !== 'maybe') return
    setOlder('loading')
    const { data, error: e } = await chatDb().rpc('chat_history', { p_topic: topic.id, p_before: from })
    if (e) { setNote(e.message); setOlder('maybe'); return }
    const got = data as Message[]
    put(topic.id, got)
    setOlder(got.length < 50 ? 'none' : 'maybe')
  }

  const send = async (body: string, chosen: string[], { gif = null, file }: { gif?: Gif | null; file?: Outgoing } = {}, again?: Message) => {
    const ref = again?.ref ?? crypto.randomUUID()
    if (file) outgoing.set(ref, file)
    const answering = again ? again.reply : reply && { id: reply.id, name: reply.name, body: inShort(reply), removed: false }
    const mentions = again?.mentions ?? chosen.map(x => ({ id: x, name: '' }))
    const mine: Message = {
      id: again?.id ?? -Date.now(), topic: topic.id, author: home.me, name: 'You', avatar: null, body, at: again?.at ?? new Date().toISOString(),
      edited: false, removed: false, ref, reply: answering || null, mentions, gif, file: file?.about ?? null, reactions: [], reports: 0, state: 'sending',
    }
    put(topic.id, [mine])
    setReply(null); setNote(''); typing.done()
    if (scroller.current) scroller.current.scrollTop = 0
    try {
      const words = JSON.stringify({ topic: topic.id, body, ref, reply: answering ? answering.id : null, mentions: mentions.map(m => m.id), ...(gif ? { gif } : {}),
        ...(file?.about.kind === 'voice' ? { secs: file.about.secs, wave: file.about.wave } : {}) })
      const form = new FormData()
      if (file) { form.set('message', words); form.set('file', file.blob, file.about.kind) }
      const res = await fetch('/api/chat/send', { method: 'POST', ...(file ? { body: form } : { headers: { 'Content-Type': 'application/json' }, body: words }) })
      const got = await res.json() as { message?: Message; error?: string }
      if (!res.ok || !got.message) throw new Error(got.error ?? 'Not sent.')
      put(topic.id, [got.message])
      void refreshHome()
    } catch (e) {
      put(topic.id, [{ ...mine, state: 'failed' }])
      setNote(e instanceof Error && !/fetch|JSON|load failed/i.test(e.message) ? e.message : 'Not sent: the portal can’t be reached.')
    }
  }

  const act = async (fn: string, args: Record<string, unknown>) => {
    const { data, error: e } = await chatDb().rpc(fn, args)
    if (e) { setNote(e.message); return false }
    setNote('')
    if (data && typeof data === 'object') put(topic.id, [data as Message])
    return true
  }

  return (
    <section className="chat-room" aria-label={topic.name}>
      <header className="chat-head">
        <button type="button" className="chat-ic chat-back" onClick={onBack} aria-label="All chats"><Icon name="left" size={20} /></button>
        <Mark t={topic} />
        <div className="chat-head__txt">
          <h2 translate={topic.audience === 'group' ? 'no' : undefined}>{topic.name}</h2>
          <p>{whoIn(topic)}{topic.about && ` · ${topic.about}`}</p>
        </div>
        <Loudness topic={topic} onError={setNote} />
        {topic.audience === 'group' ? <button type="button" className="chat-ic" onClick={onEditTopic} aria-label={topic.kind === 'direct' ? 'About this chat' : 'People in this group'} title={topic.kind === 'direct' ? 'About this chat' : 'People in this group'}><Icon name={topic.kind === 'direct' ? 'settings' : 'users'} size={20} /></button>
          : home.admin && <button type="button" className="chat-ic" onClick={onEditTopic} aria-label="Change this topic" title="Change this topic"><Icon name="settings" size={20} /></button>}
      </header>
      {topic.portalReads && <p className="chat-reads"><Icon name="eye" size={16} />The portal reads this topic. Ideas are kept without names; a message that needs someone also shows in the team’s inbox, with your name.</p>}

      {topic.kind === 'outside' && <p className="chat-reads"><Icon name="globe" size={16} />People from outside can be in this group.</p>}

      {/* Upside down, so the newest message stays in place at the foot while older ones load above it */}
      <div className="chat-scroll" ref={scroller} onScroll={e => {
        const el = e.currentTarget
        setAway(el.scrollTop < -120)
        if (el.scrollHeight - el.clientHeight + el.scrollTop < 200 && list.length >= 50) void loadOlder()
      }}>
        <div className="chat-list" role="log" aria-label="Messages">
          {older === 'loading' && <p className="chat-quiet">Loading earlier messages…</p>}
          {!messages && !error && <p className="chat-quiet">Loading…</p>}
          {error && !messages && <p className="chat-quiet" role="alert">{error}</p>}
          {messages && !list.length && <div className="chat-empty"><Icon name="chat" size={24} /><b>Nobody has written here yet</b><p>{topic.about || 'Say hello.'}</p></div>}
          {list.map((m, i) => {
            const prev = list[i - 1]
            const day = fmtDate(m.at, 'year', { timeZone: zone })
            const newDay = !prev || fmtDate(prev.at, 'year', { timeZone: zone }) !== day
            const next = list[i + 1]
            const last = !next || !follows(m, next) || fmtDate(next.at, 'year', { timeZone: zone }) !== day
            const newHere = newFrom !== null && m.id > newFrom && m.author !== home.me && !list.slice(0, i).some(x => x.id > newFrom && x.author !== home.me)
            return (
              <div key={m.ref}>
                {newDay && <div className="chat-day"><span>{fmtDate(m.at, 'weekday', { timeZone: zone, yearIfOther: true })}</span></div>}
                {newHere && <div className="chat-new"><span>New</span></div>}
                <Bubble m={m} me={home.me} admin={home.admin} write={mayWrite(topic)} zone={zone} joined={!newDay && !newHere && follows(prev, m)} last={last}
                  onReply={() => { setChanging(null); setReply(m) }} onEdit={() => { setReply(null); setChanging(m) }}
                  onReact={e => act('chat_react', { p_id: m.id, p_emoji: e })} onRemove={async () => { if (await act('chat_remove', { p_id: m.id }) && m.file) dropFile() }}
                  onReport={async () => { if (await act('chat_report', { p_id: m.id })) setNote('Thanks. The admins will look at it.') }}
                  onBlock={async on => { const no = await onBlock(m.author, on); setNote(no ?? (on ? `You no longer see what ${m.name} writes. They aren’t told.` : '')) }}
                  onAgain={() => void send(m.body, [], { gif: m.gif, file: outgoing.get(m.ref) }, m)} onDrop={() => drop(topic.id, m.id)} />
              </div>
            )
          })}
          {typers.length > 0 && <div className="chat-typing" role="status"><Dots /><span>{typingWords(typers)}</span></div>}
        </div>
      </div>
      {away && <button type="button" className="chat-down" aria-label="To the newest message" title="To the newest message" onClick={() => { if (scroller.current) scroller.current.scrollTop = 0 }}><Icon name="down" size={20} /></button>}
      {note && <p className="chat-note" role="status">{note}<button type="button" className="chat-ic" onClick={() => setNote('')} aria-label="Close"><Icon name="x" size={16} /></button></p>}
      {!mayWrite(topic) && !changing ? <p className="chat-readonly"><Icon name="megaphone" size={16} />Only the people who look after this group write here.</p>
        : <Composer key={changing?.id ?? 'new'} topic={topic} reply={reply} changing={changing} people={people} admin={home.admin} wantPeople={wantPeople} onTyped={typing.typed} onCancel={() => { setReply(null); setChanging(null) }}
        onGif={g => void send('', [], { gif: g })} onVoice={file => void send('', [], { file })} onTrouble={setNote}
        onPhotos={async (body, ids, photos) => { for (const [i, file] of photos.entries()) await send(i ? '' : body, i ? [] : ids, { file }) }}
        onSend={async (body, ids) => {
          if (!changing) {
            // A link to a GIF, on its own, is sent as the GIF
            const link = gifLink(body), gif = link ? await measureGif(link) : null
            void send(gif ? '' : body, ids, { gif })
            return true
          }
          const ok = await act('chat_edit', { p_id: changing.id, p_body: body })
          if (ok) setChanging(null)
          return ok
        }} />}
    </section>
  )
}

/** The file of a removed message is deleted at once; if this doesn't arrive, within the hour */
const dropFile = () => { void fetch('/api/chat/file/clean', { method: 'POST' }).catch(() => {}) }

function Bubble({ m, me, admin, write, zone, joined, last, onReply, onEdit, onReact, onRemove, onReport, onBlock, onAgain, onDrop }: {
  m: Message; me: string; admin: boolean; write: boolean; zone: string | undefined; joined: boolean; last: boolean
  onReply: () => void; onEdit: () => void; onReact: (e: string) => void; onRemove: () => void; onReport: () => void; onBlock: (on: boolean) => void; onAgain: () => void; onDrop: () => void
}) {
  const mine = m.author === me
  const [menu, setMenu] = useState<false | 'up' | 'down'>(false)
  const [sure, setSure] = useState<false | 'remove' | 'block'>(false)
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!menu) return
    const out = (e: Event) => { if (!box.current?.contains(e.target as Node)) setMenu(false) }
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setMenu(false) }
    document.addEventListener('pointerdown', out)
    document.addEventListener('keydown', esc)
    return () => { document.removeEventListener('pointerdown', out); document.removeEventListener('keydown', esc) }
  }, [menu])
  // Towards the middle of the messages, where there's room for it
  const openMenu = () => {
    const el = box.current
    if (!el) return
    const room = el.closest('.chat-scroll')!.getBoundingClientRect(), at = el.getBoundingClientRect()
    const way = at.top + at.height / 2 > room.top + room.height / 2 ? 'up' : 'down'
    setMenu(o => (o ? false : way)); setSure(false)
  }
  const does = (f: () => void) => () => { setMenu(false); setSure(false); f() }
  const time = fmtDate(m.at, 'time', { timeZone: zone })
  const toMe = m.mentions.some(x => x.id === me)
  return (
    <div ref={box} className={`chat-msg${mine ? ' mine' : ''}${joined ? ' joined' : ''}${last ? ' last' : ''}${m.state ? ` ${m.state}` : ''}${toMe ? ' tome' : ''}${m.file && !m.removed ? ' chat-msg--file' : ''}`}>
      {!mine && (joined ? <span className="chat-av chat-av--gap" /> : <Face id={m.author} name={m.name} avatar={m.avatar} />)}
      <div className="chat-msg__col">
        {!joined && !mine && <div className="chat-msg__who"><b>{m.name}</b></div>}
        <div className={`chat-bubble${(m.gif || (m.file?.kind === 'photo' && !m.file.gone)) && !m.body && !m.reply && !m.removed ? ' chat-bubble--gif' : ''}`} title={fmtDate(m.at, 'weekdayTime', { timeZone: zone })} onClick={e => {
          // On a phone a tap on the message opens what you can do with it
          if (!m.state && !m.removed && window.matchMedia('(hover: none)').matches && !(e.target as HTMLElement).closest('a, button, .chat-voice')) openMenu()
        }}>
          {m.removed ? <i className="chat-gone">Message removed</i> : m.blocked ? <i className="chat-gone">From someone you blocked</i> : <>
            {m.reply && <div className="chat-quote"><b>{m.reply.name}</b><span>{m.reply.removed ? 'Message removed' : m.reply.body || '…'}</span></div>}
            {m.gif && <img className="chat-gif" src={m.gif.url} width={m.gif.w} height={m.gif.h} alt={m.gif.alt || 'GIF'} loading="lazy" decoding="async" referrerPolicy="no-referrer" />}
            <FileView m={m} />
            {m.body && <p>{pieces(m.body, m.mentions.map(x => x.name)).map((p, i) => p.kind === 'link' ? <a key={i} href={p.text} target="_blank" rel="noopener noreferrer nofollow">{p.text}</a>
              : p.kind === 'mention' ? <b key={i} className="chat-at">{p.text}</b> : p.text)}</p>}
          </>}
          {(last || m.edited || m.state || m.reports > 0) && <small>{m.edited && !m.removed && 'edited · '}{m.state === 'sending' ? <Dots label="Sending" /> : time}{m.reports > 0 && ` · reported by ${m.reports}`}</small>}
        </div>
        {m.reactions.length > 0 && <div className="chat-reacts">
          {m.reactions.map(r => <button key={r.emoji} type="button" className={r.mine ? 'on' : undefined} aria-pressed={r.mine} title={r.names.join(', ')}
            aria-label={`${r.emoji} ${r.n}: ${r.names.join(', ')}`} onClick={() => onReact(r.emoji)}>{r.emoji}<span>{r.n}</span></button>)}
        </div>}
        {m.state === 'failed' && <div className="chat-failed">Not sent. <button type="button" onClick={onAgain}>Try again</button> <button type="button" onClick={onDrop}>Delete</button></div>}
      </div>
      {!m.state && !m.removed && <div className="chat-tools" data-open={menu ? '' : undefined}>
        {write && <button type="button" className="chat-ic chat-quick" aria-label={`Reply to ${m.name}, ${time}`} title="Reply" onClick={onReply}><Icon name="undo" size={16} /></button>}
        <button type="button" className="chat-ic chat-more" aria-label={`React, reply and more: ${m.name}, ${time}`} title="React and more" aria-expanded={!!menu} onClick={openMenu}><Icon name="down" size={16} /></button>
      </div>}
      {menu && <div className={`chat-menu chat-menu--${menu}`} role="group" aria-label="Message">
        <BackLayer onBack={() => setMenu(false)} />
        <div className="chat-menu__reacts">{REACTIONS.map(e => <button key={e} type="button" onClick={does(() => onReact(e))} aria-label={`React ${e}`}>{e}</button>)}</div>
        {write && <button type="button" onClick={does(onReply)}><Icon name="undo" size={16} />Reply</button>}
        {mine && m.body && <button type="button" onClick={does(onEdit)}><Icon name="pencil" size={16} />Edit</button>}
        {!mine && !admin && <button type="button" onClick={does(onReport)}><Icon name="flag" size={16} />Report to the admins</button>}
        {!mine && (m.blocked ? <button type="button" onClick={does(() => onBlock(false))}><Icon name="eye" size={16} />Unblock</button>
          : sure === 'block' ? <button type="button" className="danger" onClick={does(() => onBlock(true))}><Icon name="lock" size={16} />Yes, block</button>
          : <button type="button" onClick={() => setSure('block')}><Icon name="lock" size={16} /><span>Block <span translate="no">{m.name.split(' ')[0]}</span></span></button>)}
        {(mine || admin) && (sure === 'remove'
          ? <button type="button" className="danger" onClick={does(onRemove)}><Icon name="trash" size={16} />Yes, remove it for everyone</button>
          : <button type="button" className="danger" onClick={() => setSure('remove')}><Icon name="trash" size={16} />Remove</button>)}
      </div>}
    </div>
  )
}

const MOST_PHOTOS = 6
const drafts = new Map<string, string>()
/** The same through a reload, in this tab only */
const kept = {
  get: (id: string) => { try { return sessionStorage.getItem(`chat-draft:${id}`) ?? '' } catch { return '' } },
  set: (id: string, text: string) => { try { if (text) sessionStorage.setItem(`chat-draft:${id}`, text); else sessionStorage.removeItem(`chat-draft:${id}`) } catch { /* only for as long as the page is open */ } },
}

function Composer({ topic, reply, changing, people, admin, wantPeople, onTyped, onCancel, onGif, onVoice, onPhotos, onTrouble, onSend }: {
  topic: Topic; reply: Message | null; changing: Message | null; people: Person[] | null; admin: boolean; wantPeople: () => void; onTyped: () => void
  onCancel: () => void; onGif: (g: Gif) => void; onVoice: (v: Outgoing) => void; onPhotos: (body: string, mentions: string[], photos: Outgoing[]) => Promise<void>; onTrouble: (words: string) => void; onSend: (body: string, mentions: string[]) => Promise<boolean>
}) {
  const [text, setText] = useState(changing ? changing.body : drafts.get(topic.id) ?? '')
  const [gifs, setGifs] = useState(false)
  const [chosen, setChosen] = useState<Person[]>([])
  const [at, setAt] = useState<{ from: number; query: string } | null>(null)
  const [pick, setPick] = useState(0)
  // Chosen, made smaller, not sent yet
  const [photos, setPhotos] = useState<Outgoing[]>([])
  const [making, setMaking] = useState(false)
  const files = useRef<HTMLInputElement>(null)
  const voice = useVoice(onVoice, onTrouble)
  const box = useRef<HTMLTextAreaElement>(null)
  const caret = useRef<number | null>(null)

  // After the first paint, which has to match the server's
  const first = useRef(true)
  useEffect(() => {
    if (changing) return
    if (first.current) { first.current = false; const before = text ? '' : kept.get(topic.id); if (before) { setText(before); return } }
    drafts.set(topic.id, text); kept.set(topic.id, text)
  }, [text, topic.id, changing])
  useLayoutEffect(() => {
    const el = box.current
    if (el && caret.current !== null) { el.setSelectionRange(caret.current, caret.current); caret.current = null }
  }, [text])
  useGrow(box, text)
  useEffect(() => { if (reply || changing) box.current?.focus() }, [reply, changing])

  const type = (value: string, cursor: number) => {
    setText(value)
    if (value.trim() && !changing) onTyped()
    // Someone's name isn't changed when a message is edited: who was told stays as it was
    const next = changing ? null : mentionAt(value, cursor)
    setAt(next); setPick(0)
    if (next) wantPeople()
  }
  const found = at && people ? people.filter(p => p.name.toLowerCase().split(' ').some((_, i, w) => w.slice(i).join(' ').startsWith(at.query))).slice(0, 6) : []
  const choose = (p: Person) => {
    if (!at) return
    const before = `${text.slice(0, at.from)}@${p.name} `
    caret.current = before.length
    setText(before + text.slice(at.from + 1 + at.query.length).replace(/^ /, ''))
    setChosen(c => [...c, p]); setAt(null)
    box.current?.focus()
  }
  const add = async (got: File[]) => {
    const room = MOST_PHOTOS - photos.length
    if (!got.length || changing || making) return
    if (got.length > room) onTrouble(`${MOST_PHOTOS} photos at a time.`)
    setMaking(true)
    let bad = false
    // One after the other: a phone's photos are big
    for (const f of got.slice(0, Math.max(0, room))) {
      const made = await shrink(f)
      if (made) setPhotos(all => [...all, made]); else bad = true
    }
    if (bad) onTrouble('A picture couldn’t be opened here. Try a JPG or PNG.')
    setMaking(false)
    box.current?.focus()
  }
  const go = async () => {
    const body = text.trim()
    if ((!body && !photos.length) || body.length > 4000 || making) return
    const ids = mentioned(body, chosen)
    if (photos.length && !changing) {
      setText(''); setChosen([]); setAt(null); setPhotos([])
      await onPhotos(body, ids, photos)
      return
    }
    // The box is free again at once; an edit stays until it's saved
    if (!changing) { setText(''); setChosen([]); setAt(null) }
    if (await onSend(body, ids) && changing) setText('')
  }

  return (
    <div className="chat-compose">
      {gifs && <BackLayer onBack={() => setGifs(false)} />}
      {gifs && <GifPicker admin={admin} onClose={() => setGifs(false)} onPick={g => { setGifs(false); onGif(g) }} />}
      {found.length > 0 && <div className="chat-people" role="listbox" aria-label="Mention someone">
        {found.map((p, i) => <button key={p.id} type="button" role="option" aria-selected={i === pick} className={i === pick ? 'on' : undefined}
          onPointerDown={e => { e.preventDefault(); choose(p) }}><Face {...p} />{p.name}</button>)}
      </div>}
      {(reply || changing) && <div className="chat-replying">
        <span><b>{changing ? 'Editing your message' : `Replying to ${reply!.name}`}</b>{!changing && ` ${inShort(reply!).slice(0, 120)}`}</span>
        <button type="button" className="chat-ic" onClick={onCancel} aria-label="Cancel"><Icon name="x" size={16} /></button>
      </div>}
      {(photos.length > 0 || making) && <div className="chat-ready">
        {photos.map((p, i) => ({ p, n: i + 1 })).map(({ p, n }) => <span key={p.url}><img src={p.url} alt={`Photo ${n}`} /><button type="button" aria-label={`Take out photo ${n}`} onClick={() => { URL.revokeObjectURL(p.url); setPhotos(all => all.filter(x => x !== p)) }}><Icon name="x" size={14} /></button></span>)}
        {making && <span className="chat-ready__wait" role="status" aria-label="Getting the photo ready"><Dots /></span>}
      </div>}
      {voice.now ? <div className="chat-rec" role="group" aria-label="Recording a voice note">
        <button type="button" className="chat-ic" onClick={voice.cancel} aria-label="Throw it away" title="Throw it away"><Icon name="trash" size={20} /></button>
        <i aria-hidden /><time role="timer">{clock(voice.now.secs)}</time>
        <span className="chat-wave" aria-hidden>{voice.now.levels.map((l, i) => <i key={i} style={{ height: `${Math.min(100, 12 + l * 420)}%` }} />)}</span>
        {voice.now.secs > MAX_SECONDS - 30 && <small role="status">{clock(MAX_SECONDS - voice.now.secs)} left</small>}
        <button type="button" className="chat-send" onClick={voice.send} aria-label="Send the voice note"><Icon name="right" size={20} /></button>
      </div> : <form onSubmit={e => { e.preventDefault(); void go() }}>
        {!changing && <button type="button" className="chat-gifb chat-gifb--ic" aria-label="Send photos" title="Send photos" disabled={making} onClick={() => files.current?.click()}><Icon name="camera" size={20} /></button>}
        {!changing && <input ref={files} type="file" accept="image/*" multiple hidden aria-label="Choose photos" onChange={e => { const got = [...(e.target.files ?? [])]; e.target.value = ''; void add(got) }} />}
        {!changing && <button type="button" className="chat-gifb" aria-label="Send a GIF" title="Send a GIF" aria-expanded={gifs} onPointerDown={e => e.stopPropagation()} onClick={() => setGifs(o => !o)}>GIF</button>}
        <textarea ref={box} rows={1} value={text} placeholder={`Write in ${topic.name}`} aria-label={`Write in ${topic.name}`} maxLength={4000} enterKeyHint="send"
          onChange={e => type(e.target.value, e.target.selectionStart)}
          onBlur={() => setAt(null)}
          onPaste={e => { const got = [...e.clipboardData.files].filter(f => f.type.startsWith('image/')); if (got.length && !changing) { e.preventDefault(); void add(got) } }}
          onKeyDown={e => {
            if (e.nativeEvent.isComposing) return
            if (found.length) {
              if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); setPick(n => (n + (e.key === 'ArrowDown' ? 1 : found.length - 1)) % found.length); return }
              if (e.key === 'Enter' || e.key === 'Tab') { e.preventDefault(); choose(found[pick]); return }
              if (e.key === 'Escape') { setAt(null); return }
            }
            if (e.key === 'Escape') onCancel()
            // Enter sends, on phones too (Roux, 29 Dec); Shift and Enter makes a new line
            if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); void go() }
          }} />
        {!changing && !text.trim() && !photos.length && !making
          ? <button type="button" className="chat-send" aria-label="Record a voice note" title="Record a voice note" onClick={() => { setGifs(false); void voice.start() }}><Icon name="mic" size={20} /></button>
          : <button type="submit" className="chat-send" disabled={(!text.trim() && !photos.length) || making} aria-label={changing ? 'Save' : 'Send'}><Icon name={changing ? 'check' : 'right'} size={20} /></button>}
      </form>}
      <p className="chat-rule">Speak freely. Nothing racist or illegal.</p>
    </div>
  )
}

const LEVELS: { key: NotifyLevel; label: string }[] = [
  { key: 'all', label: 'Every message' }, { key: 'mentions', label: 'Only when I’m mentioned' }, { key: 'off', label: 'Nothing' },
]

/** How loud this topic is for you, and notifications on this device */
function Loudness({ topic, onError }: { topic: Topic; onError: (s: string) => void }) {
  const [open, setOpen] = useState(false)
  const [device, setDevice] = useState<PushState | null>(null)
  const [busy, setBusy] = useState(false)
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => { void pushState().then(setDevice).catch(() => setDevice('unsupported')) }, [])
  useEffect(() => {
    if (!open) return
    const out = (e: Event) => { if (!box.current?.contains(e.target as Node)) setOpen(false) }
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false) }
    document.addEventListener('pointerdown', out)
    document.addEventListener('keydown', esc)
    return () => { document.removeEventListener('pointerdown', out); document.removeEventListener('keydown', esc) }
  }, [open])
  const level = async (l: NotifyLevel) => {
    const { error } = await chatDb().rpc('chat_notify', { p_topic: topic.id, p_level: l })
    if (error) onError(error.message)
    await refreshHome()
  }
  const flip = async () => {
    setBusy(true)
    try { setDevice(device === 'on' ? await turnPushOff() : await turnPushOn()) } catch (e) { onError(e instanceof Error ? e.message : 'Notifications couldn’t be changed.') }
    setBusy(false)
  }
  return (
    <div className="chat-loud" ref={box}>
      {device === 'off' || device === 'install'
        ? <button type="button" className="chat-notify" aria-label="Notify me" onClick={() => setOpen(o => !o)} aria-expanded={open}><Icon name="bell" size={16} /><span>Notify me</span></button>
        : <button type="button" className="chat-ic" aria-label="Notifications" title="Notifications" aria-expanded={open} onClick={() => setOpen(o => !o)}><Icon name="bell" size={20} /></button>}
      {open && <div className="chat-pop" role="dialog" aria-label="Notifications">
        <fieldset>
          <legend>Tell me about {topic.name}</legend>
          {LEVELS.map(l => <label key={l.key}><input type="radio" name="loud" checked={topic.notify === l.key} onChange={() => void level(l.key)} />{l.label}</label>)}
        </fieldset>
        <div className="chat-device">
          <b>On this device</b>
          {device === 'install' ? <p>On an iPhone, add the portal to your Home Screen first: Share, then Add to Home Screen. Open it from there and come back here.</p>
            : device === 'blocked' ? inApp() ? <p>Your phone blocks notifications from this app. Allow them in the phone’s settings, under Notifications.</p> : <p>This browser blocks notifications from the portal. Allow them in the browser’s settings for this site.</p>
            : device === 'unsupported' ? <p>This browser can’t show notifications.</p>
            : <><p>{device === 'on' ? 'On, for every topic, also with the portal closed.' : 'Get a notification when someone writes, also with the portal closed.'}</p>
              <Button size="sm" variant={device === 'on' ? 'secondary' : 'primary'} onClick={() => void flip()} disabled={busy || !device}>{busy ? 'One moment…' : device === 'on' ? 'Turn off' : 'Turn on'}</Button></>}
        </div>
      </div>}
    </div>
  )
}

/** Admins: the messages people reported */
function Reported({ list, topics, onClose, onChange }: { list: Message[]; topics: Topic[]; onClose: () => void; onChange: (l: Message[]) => void }) {
  const [error, setError] = useState('')
  const act = async (fn: string, id: number) => {
    const { error: e } = await chatDb().rpc(fn, { p_id: id })
    if (e) { setError(e.message); return }
    if (fn === 'chat_remove' && list.find(m => m.id === id)?.file) dropFile()
    onChange(list.filter(m => m.id !== id))
  }
  return (
    <ModalShell title="Reported messages" onClose={onClose}>
      {error && <p role="alert">{error}</p>}
      {!list.length && <p>Nothing is waiting.</p>}
      {list.map(m => <div key={m.id} className="chat-flagged">
        <small>{m.name} · {topics.find(t => t.id === m.topic)?.name ?? m.topicName} · reported by {m.reports}</small>
        <FileView m={m} />
        {(m.body || m.gif) && <p>{m.body || 'GIF'}</p>}
        <Button size="sm" variant="danger" onClick={() => void act('chat_remove', m.id)}>Remove</Button>{' '}
        <Button size="sm" variant="secondary" onClick={() => void act('chat_report_clear', m.id)}>It’s fine</Button>
      </div>)}
    </ModalShell>
  )
}
