'use client'
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { Button, Icon } from '@/core/components/v4'
import { ModalShell } from '@/core/components/ModalShell'
import { colorForId, fmtDate, initialForName } from '@/core/lib/format'
import { chatDb, onPing, refreshHome, useHome, useLive } from './live'
import { audienceOf, follows, mentionAt, mentioned, merge, pieces, REACTIONS, type ChatHome, type Message, type NotifyLevel, type Person, type Topic } from './lib'
import { keepPushMine, pushState, turnPushOff, turnPushOn, type PushState } from './push-client'
import TopicDialog from './TopicDialog'
import './chat.css'

/**
 * The community chat: topics on the left, the open topic's messages on the right (one at a time on a phone). Messages arrive
 * live (./live.ts); a topic you've opened stays in memory, so going back to it is instant.
 */
export default function ChatPage({ first, opened, messages: firstMessages }: { first: ChatHome; opened: string | null; messages: Message[] | null }) {
  const home = useHome(first)!
  const live = useLive()
  const [slug, setSlug] = useState(opened)
  const topic = home.topics.find(t => t.slug === slug) ?? null
  const [byTopic, setByTopic] = useState<Record<string, Message[]>>(() => {
    const t = first.topics.find(x => x.slug === opened)
    return t && firstMessages ? { [t.id]: firstMessages } : {}
  })
  const [error, setError] = useState('')
  const [editing, setEditing] = useState<Topic | 'new' | null>(null)
  const [reported, setReported] = useState<Message[] | null>(null)

  const put = useCallback((id: string, got: Message[]) => setByTopic(all => ({ ...all, [id]: merge(all[id] ?? [], got) })), [])
  const drop = useCallback((id: string, m: number) => setByTopic(all => ({ ...all, [id]: (all[id] ?? []).filter(x => x.id !== m) })), [])
  const load = useCallback(async (id: string, only?: number) => {
    const { data, error: e } = await chatDb().rpc('chat_history', only ? { p_topic: id, p_only: only } : { p_topic: id })
    if (e) { if (!only) setError(e.message); return }
    setError('')
    put(id, data as Message[])
  }, [put])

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
    setSlug(next)
    window.history.pushState(null, '', next ? `/chat?t=${next}` : '/chat')
  }, [])
  // Back and forward, a notification tapped while the chat is open, and on a computer the first topic opens by itself
  useEffect(() => {
    const read = () => setSlug(new URLSearchParams(window.location.search).get('t'))
    const tapped = (e: MessageEvent) => { if (typeof e.data?.chat === 'string') open(e.data.chat) }
    window.addEventListener('popstate', read)
    navigator.serviceWorker?.addEventListener('message', tapped)
    return () => { window.removeEventListener('popstate', read); navigator.serviceWorker?.removeEventListener('message', tapped) }
  }, [open])
  useEffect(() => {
    const wanted = new URLSearchParams(window.location.search)
    if (!wanted.get('t') && window.matchMedia('(min-width: 961px)').matches && first.topics[0]) {
      window.history.replaceState(null, '', `/chat?t=${first.topics[0].slug}`)
      setSlug(first.topics[0].slug) // eslint-disable-line react-hooks/set-state-in-effect -- only the browser knows its width
    }
    if (first.admin && wanted.get('reported')) void chatDb().rpc('chat_reported').then(({ data }) => setReported((data ?? []) as Message[]))
  }, [first])

  return (
    <div className={`chat${topic ? ' chat--open' : ''}`}>
      <aside className="chat-topics" aria-label="Topics">
        <div className="chat-topics__head">
          <b>Topics</b>
          {!live && <span className="chat-off" role="status">Reconnecting…</span>}
          {home.admin && <button type="button" className="chat-ic" onClick={() => setEditing('new')} aria-label="Add a topic" title="Add a topic"><Icon name="plus" size={16} /></button>}
        </div>
        {home.topics.map(t => <TopicRow key={t.id} t={t} on={t.id === id} onOpen={() => open(t.slug)} />)}
      </aside>

      {topic ? (
        <Room key={topic.id} home={home} topic={topic} messages={byTopic[topic.id]} error={error} onBack={() => open(null)}
          put={put} drop={drop} onEditTopic={() => setEditing(topic)} />
      ) : (
        <section className="chat-room chat-room--none"><p>{slug ? 'This topic isn’t open to you, or it’s gone.' : 'Choose a topic.'}</p></section>
      )}

      {editing && <TopicDialog topic={editing === 'new' ? null : editing} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); void refreshHome() }} />}
      {reported && <Reported list={reported} topics={home.topics} onClose={() => setReported(null)} onChange={setReported} />}
    </div>
  )
}

function TopicRow({ t, on, onOpen }: { t: Topic; on: boolean; onOpen: () => void }) {
  const quiet = t.notify !== 'all'
  return (
    <button type="button" className={`chat-topic${on ? ' on' : ''}${t.unread ? ' new' : ''}`} aria-current={on ? 'true' : undefined} onClick={onOpen}>
      <span className="chat-topic__name"><b>{t.name}</b>{t.audience !== 'community' && <Icon name="lock" size={13} label={`Only ${audienceOf(t.audience).label.toLowerCase()}`} />}</span>
      <span className="chat-topic__last">{t.last ? `${t.last.mine ? 'You' : t.last.name.split(' ')[0]}: ${t.last.body}` : t.about}</span>
      {t.mentions > 0 ? <span className="chat-n">@{t.mentions}</span> : t.unread > 0 && !on && <span className={`chat-n${quiet ? ' chat-n--quiet' : ''}`}>{t.unread > 99 ? '99+' : t.unread}</span>}
    </button>
  )
}

const noop = () => () => {}
/** The server writes times in UTC; the browser then writes them where the reader is */
const useZone = () => useSyncExternalStore(noop, () => undefined, () => 'UTC')

function Room({ home, topic, messages, error, onBack, put, drop, onEditTopic }: {
  home: ChatHome; topic: Topic; messages: Message[] | undefined; error: string; onBack: () => void
  put: (id: string, got: Message[]) => void; drop: (id: string, m: number) => void; onEditTopic: () => void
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
  const list = useMemo(() => messages ?? [], [messages])
  const lastId = list.reduce((n, m) => Math.max(n, m.id), 0)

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

  const send = async (body: string, chosen: string[], again?: Message) => {
    const ref = again?.ref ?? crypto.randomUUID()
    const answering = again ? again.reply : reply && { id: reply.id, name: reply.name, body: reply.body.slice(0, 160), removed: false }
    const mentions = again?.mentions ?? chosen.map(x => ({ id: x, name: '' }))
    const mine: Message = {
      id: again?.id ?? -Date.now(), topic: topic.id, author: home.me, name: 'You', avatar: null, body, at: again?.at ?? new Date().toISOString(),
      edited: false, removed: false, ref, reply: answering || null, mentions, reactions: [], reports: 0, state: 'sending',
    }
    put(topic.id, [mine])
    setReply(null); setNote('')
    if (scroller.current) scroller.current.scrollTop = 0
    try {
      const res = await fetch('/api/chat/send', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ topic: topic.id, body, ref, reply: answering ? answering.id : null, mentions: mentions.map(m => m.id) }),
      })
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
        <button type="button" className="chat-ic chat-back" onClick={onBack} aria-label="All topics"><Icon name="left" size={20} /></button>
        <div className="chat-head__txt">
          <h2>{topic.name}</h2>
          <p>{audienceOf(topic.audience).label}{topic.about && ` · ${topic.about}`}</p>
        </div>
        <Loudness topic={topic} onError={setNote} />
        {home.admin && <button type="button" className="chat-ic" onClick={onEditTopic} aria-label="Change this topic" title="Change this topic"><Icon name="settings" size={20} /></button>}
      </header>
      {topic.portalReads && <p className="chat-reads"><Icon name="eye" size={16} />The portal reads this topic to find ideas, without names.</p>}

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
            const newHere = newFrom !== null && m.id > newFrom && m.author !== home.me && !list.slice(0, i).some(x => x.id > newFrom && x.author !== home.me)
            return (
              <div key={m.ref}>
                {newDay && <div className="chat-day"><span>{fmtDate(m.at, 'weekday', { timeZone: zone, yearIfOther: true })}</span></div>}
                {newHere && <div className="chat-new"><span>New</span></div>}
                <Bubble m={m} me={home.me} admin={home.admin} zone={zone} joined={!newDay && !newHere && follows(prev, m)}
                  onReply={() => { setChanging(null); setReply(m) }} onEdit={() => { setReply(null); setChanging(m) }}
                  onReact={e => act('chat_react', { p_id: m.id, p_emoji: e })} onRemove={() => act('chat_remove', { p_id: m.id })}
                  onReport={async () => { if (await act('chat_report', { p_id: m.id })) setNote('Thanks. The admins will look at it.') }}
                  onAgain={() => void send(m.body, [], m)} onDrop={() => drop(topic.id, m.id)} />
              </div>
            )
          })}
        </div>
      </div>
      {away && <button type="button" className="chat-down" onClick={() => { if (scroller.current) scroller.current.scrollTop = 0 }}><Icon name="down" size={16} />Newest</button>}
      {note && <p className="chat-note" role="status">{note}<button type="button" className="chat-ic" onClick={() => setNote('')} aria-label="Close"><Icon name="x" size={16} /></button></p>}
      <Composer key={changing?.id ?? 'new'} topic={topic} reply={reply} changing={changing} onCancel={() => { setReply(null); setChanging(null) }}
        onSend={async (body, ids) => {
          if (!changing) { void send(body, ids); return true }
          const ok = await act('chat_edit', { p_id: changing.id, p_body: body })
          if (ok) setChanging(null)
          return ok
        }} />
    </section>
  )
}

function Face({ id, name, avatar }: Person) {
  return avatar ? <img className="chat-av" src={avatar} alt="" loading="lazy" decoding="async" />
    : <span className="chat-av" style={{ background: colorForId(id) }} aria-hidden="true">{initialForName(name)}</span>
}

function Bubble({ m, me, admin, zone, joined, onReply, onEdit, onReact, onRemove, onReport, onAgain, onDrop }: {
  m: Message; me: string; admin: boolean; zone: string | undefined; joined: boolean
  onReply: () => void; onEdit: () => void; onReact: (e: string) => void; onRemove: () => void; onReport: () => void; onAgain: () => void; onDrop: () => void
}) {
  const mine = m.author === me
  const [menu, setMenu] = useState<false | 'up' | 'down'>(false)
  const [sure, setSure] = useState(false)
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!menu) return
    const out = (e: Event) => { if (!box.current?.contains(e.target as Node)) setMenu(false) }
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setMenu(false) }
    document.addEventListener('pointerdown', out)
    document.addEventListener('keydown', esc)
    return () => { document.removeEventListener('pointerdown', out); document.removeEventListener('keydown', esc) }
  }, [menu])
  const does = (f: () => void) => () => { setMenu(false); setSure(false); f() }
  const time = fmtDate(m.at, 'time', { timeZone: zone })
  const toMe = m.mentions.some(x => x.id === me)
  return (
    <div ref={box} className={`chat-msg${mine ? ' mine' : ''}${joined ? ' joined' : ''}${m.state ? ` ${m.state}` : ''}${toMe ? ' tome' : ''}`}>
      {!mine && (joined ? <span className="chat-av chat-av--gap" /> : <Face id={m.author} name={m.name} avatar={m.avatar} />)}
      <div className="chat-msg__col">
        {!joined && !mine && <div className="chat-msg__who"><b>{m.name}</b></div>}
        <div className="chat-bubble">
          {m.removed ? <i className="chat-gone">Message removed</i> : <>
            {m.reply && <div className="chat-quote"><b>{m.reply.name}</b><span>{m.reply.removed ? 'Message removed' : m.reply.body}</span></div>}
            <p>{pieces(m.body, m.mentions.map(x => x.name)).map((p, i) => p.kind === 'link' ? <a key={i} href={p.text} target="_blank" rel="noopener noreferrer nofollow">{p.text}</a>
              : p.kind === 'mention' ? <b key={i} className="chat-at">{p.text}</b> : p.text)}</p>
          </>}
          <small>{m.edited && !m.removed && 'edited · '}{m.state === 'sending' ? 'Sending…' : time}{m.reports > 0 && ` · reported by ${m.reports}`}</small>
        </div>
        {m.reactions.length > 0 && <div className="chat-reacts">
          {m.reactions.map(r => <button key={r.emoji} type="button" className={r.mine ? 'on' : undefined} aria-pressed={r.mine} title={r.names.join(', ')}
            aria-label={`${r.emoji} ${r.n}: ${r.names.join(', ')}`} onClick={() => onReact(r.emoji)}>{r.emoji}<span>{r.n}</span></button>)}
        </div>}
        {m.state === 'failed' && <div className="chat-failed">Not sent. <button type="button" onClick={onAgain}>Try again</button> <button type="button" onClick={onDrop}>Delete</button></div>}
      </div>
      {!m.state && !m.removed && <button type="button" className="chat-ic chat-more" aria-label={`React, reply and more: ${m.name}, ${time}`} aria-expanded={!!menu} onClick={e => {
        // Towards the middle of the messages, where there's room for it
        const room = e.currentTarget.closest('.chat-scroll')!.getBoundingClientRect(), at = e.currentTarget.getBoundingClientRect()
        const way = at.top + at.height / 2 > room.top + room.height / 2 ? 'up' : 'down'
        setMenu(o => (o ? false : way)); setSure(false)
      }}><Icon name="down" size={16} /></button>}
      {menu && <div className={`chat-menu chat-menu--${menu}`} role="group" aria-label="Message">
        <div className="chat-menu__reacts">{REACTIONS.map(e => <button key={e} type="button" onClick={does(() => onReact(e))} aria-label={`React ${e}`}>{e}</button>)}</div>
        <button type="button" onClick={does(onReply)}><Icon name="undo" size={16} />Reply</button>
        {mine && <button type="button" onClick={does(onEdit)}><Icon name="pencil" size={16} />Edit</button>}
        {!mine && !admin && <button type="button" onClick={does(onReport)}><Icon name="flag" size={16} />Report to the admins</button>}
        {(mine || admin) && (sure
          ? <button type="button" className="danger" onClick={does(onRemove)}><Icon name="trash" size={16} />Yes, remove it for everyone</button>
          : <button type="button" className="danger" onClick={() => setSure(true)}><Icon name="trash" size={16} />Remove</button>)}
      </div>}
    </div>
  )
}

const drafts = new Map<string, string>()

function Composer({ topic, reply, changing, onCancel, onSend }: {
  topic: Topic; reply: Message | null; changing: Message | null; onCancel: () => void; onSend: (body: string, mentions: string[]) => Promise<boolean>
}) {
  const [text, setText] = useState(changing ? changing.body : drafts.get(topic.id) ?? '')
  const [people, setPeople] = useState<Person[] | null>(null)
  const [chosen, setChosen] = useState<Person[]>([])
  const [at, setAt] = useState<{ from: number; query: string } | null>(null)
  const [pick, setPick] = useState(0)
  const box = useRef<HTMLTextAreaElement>(null)
  const caret = useRef<number | null>(null)

  useEffect(() => { if (!changing) drafts.set(topic.id, text) }, [text, topic.id, changing])
  useLayoutEffect(() => {
    const el = box.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = `${Math.min(el.scrollHeight, 160)}px`
    if (caret.current !== null) { el.setSelectionRange(caret.current, caret.current); caret.current = null }
  }, [text])
  useEffect(() => { if (reply || changing) box.current?.focus() }, [reply, changing])

  const asked = useRef(false)
  const type = (value: string, cursor: number) => {
    setText(value)
    // Someone's name isn't changed when a message is edited: who was told stays as it was
    const next = changing ? null : mentionAt(value, cursor)
    setAt(next); setPick(0)
    if (next && !asked.current) {
      asked.current = true
      void chatDb().rpc('chat_people', { p_topic: topic.id }).then(({ data }) => { if (data) setPeople(data as Person[]); else asked.current = false })
    }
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
  const go = async () => {
    const body = text.trim()
    if (!body || body.length > 4000) return
    if (await onSend(body, mentioned(body, chosen))) { setText(''); setChosen([]); setAt(null) }
  }

  return (
    <div className="chat-compose">
      {found.length > 0 && <div className="chat-people" role="listbox" aria-label="Mention someone">
        {found.map((p, i) => <button key={p.id} type="button" role="option" aria-selected={i === pick} className={i === pick ? 'on' : undefined}
          onPointerDown={e => { e.preventDefault(); choose(p) }}><Face {...p} />{p.name}</button>)}
      </div>}
      {(reply || changing) && <div className="chat-replying">
        <span><b>{changing ? 'Editing your message' : `Replying to ${reply!.name}`}</b>{!changing && ` ${reply!.body.slice(0, 120)}`}</span>
        <button type="button" className="chat-ic" onClick={onCancel} aria-label="Cancel"><Icon name="x" size={16} /></button>
      </div>}
      <form onSubmit={e => { e.preventDefault(); void go() }}>
        <textarea ref={box} rows={1} value={text} placeholder={`Write in ${topic.name}`} aria-label={`Write in ${topic.name}`} maxLength={4000} enterKeyHint="send"
          onChange={e => type(e.target.value, e.target.selectionStart)}
          onBlur={() => setAt(null)}
          onKeyDown={e => {
            if (e.nativeEvent.isComposing) return
            if (found.length) {
              if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); setPick(n => (n + (e.key === 'ArrowDown' ? 1 : found.length - 1)) % found.length); return }
              if (e.key === 'Enter' || e.key === 'Tab') { e.preventDefault(); choose(found[pick]); return }
              if (e.key === 'Escape') { setAt(null); return }
            }
            if (e.key === 'Escape') onCancel()
            // On a phone Enter is a new line; the button sends
            if (e.key === 'Enter' && !e.shiftKey && !window.matchMedia('(pointer: coarse)').matches) { e.preventDefault(); void go() }
          }} />
        <button type="submit" className="chat-send" disabled={!text.trim()} aria-label={changing ? 'Save' : 'Send'}><Icon name={changing ? 'check' : 'plane'} size={20} /></button>
      </form>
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
        ? <Button variant="secondary" size="sm" icon="bell" onClick={() => setOpen(o => !o)} aria-expanded={open}>Notify me</Button>
        : <button type="button" className="chat-ic" aria-label="Notifications" title="Notifications" aria-expanded={open} onClick={() => setOpen(o => !o)}><Icon name="bell" size={20} /></button>}
      {open && <div className="chat-pop" role="dialog" aria-label="Notifications">
        <fieldset>
          <legend>Tell me about {topic.name}</legend>
          {LEVELS.map(l => <label key={l.key}><input type="radio" name="loud" checked={topic.notify === l.key} onChange={() => void level(l.key)} />{l.label}</label>)}
        </fieldset>
        <div className="chat-device">
          <b>On this device</b>
          {device === 'install' ? <p>On an iPhone, add the portal to your Home Screen first: Share, then Add to Home Screen. Open it from there and come back here.</p>
            : device === 'blocked' ? <p>This browser blocks notifications from the portal. Allow them in the browser’s settings for this site.</p>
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
    onChange(list.filter(m => m.id !== id))
  }
  return (
    <ModalShell title="Reported messages" onClose={onClose}>
      {error && <p role="alert">{error}</p>}
      {!list.length && <p>Nothing is waiting.</p>}
      {list.map(m => <div key={m.id} className="chat-flagged">
        <small>{m.name} · {topics.find(t => t.id === m.topic)?.name} · reported by {m.reports}</small>
        <p>{m.body}</p>
        <Button size="sm" variant="danger" onClick={() => void act('chat_remove', m.id)}>Remove</Button>{' '}
        <Button size="sm" variant="secondary" onClick={() => void act('chat_report_clear', m.id)}>It’s fine</Button>
      </div>)}
    </ModalShell>
  )
}
