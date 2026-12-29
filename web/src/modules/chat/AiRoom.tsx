'use client'
import { useCallback, useEffect, useRef, useState } from 'react'
import { Button, Icon } from '@/core/components/v4'
import { COMMUNITY_NAME } from '@/core/lib/instance'
import { fmtDate } from '@/core/lib/format'
import { Formatted } from '@/modules/assistant/AssistantChat'
import { chatDb } from './live'
import { Dots, Tile, useGrow } from './bits'
import type { AiChat, AiMessage } from './lib'

const TRY = ['What’s happening this week?', 'When are meals, and who cooks today?', 'How does laundry work?', `What is ${COMMUNITY_NAME} about?`]

/**
 * One's own chat with the assistant, with its history. It answers from what this person may see (/api/assistant reads every
 * source with their own session); only they can open the conversations (chat_ai in the database); admins read the questions and answers in Admin › Questions.
 */
export default function AiRoom({ chat, onOpen, onBack }: { chat: string; onOpen: (id: string, replace?: boolean) => void; onBack: () => void }) {
  const [list, setList] = useState<AiChat[] | null>(null)
  const [messages, setMessages] = useState<AiMessage[] | null>(chat ? null : [])
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [past, setPast] = useState(false)
  const box = useRef<HTMLTextAreaElement>(null)
  const scroller = useRef<HTMLDivElement>(null)
  useGrow(box, text)

  const readList = useCallback(async () => {
    const { data } = await chatDb().rpc('chat_ai_list')
    if (data) setList(data as AiChat[])
  }, [])
  useEffect(() => { void readList() }, [readList])

  // The conversation on screen: `mine` is the one these messages belong to, so an answer coming in stays where it was asked
  const mine = useRef(chat)
  const asking = useRef<AbortController | null>(null)
  useEffect(() => {
    if (mine.current === chat && (messages !== null || !chat)) return
    mine.current = chat
    asking.current?.abort()
    asking.current = null
    setBusy(false); setError(''); setMessages(chat ? null : [])
  }, [chat, messages])
  useEffect(() => {
    if (!chat || messages !== null) return
    let gone = false
    void chatDb().rpc('chat_ai_open', { p_chat: chat }).then(({ data, error: e }) => {
      if (gone) return
      setMessages((data ?? []) as AiMessage[])
      if (e || !data) setError(e?.message ?? 'That conversation is gone.')
    })
    return () => { gone = true }
  }, [chat, messages])
  useEffect(() => () => asking.current?.abort(), [])

  const ask = async (said: string, again = false) => {
    const q = said.trim().slice(0, 2000)
    if (!q || busy || messages === null) return
    const before = again && messages.at(-1)?.role === 'user' ? messages.slice(0, -1) : messages
    const asked: AiMessage[] = [...before, { id: -1 - before.length, role: 'user', body: q }]
    const stop = new AbortController()
    asking.current = stop
    setText(''); setError(''); setBusy(true); setMessages(asked)
    if (scroller.current) scroller.current.scrollTop = 0
    try {
      const res = await fetch('/api/assistant', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: stop.signal,
        body: JSON.stringify({ question: q, conversation: mine.current || null }),
      })
      const id = res.headers.get('X-Conversation')
      if (id && !mine.current) { mine.current = id; onOpen(id, true) }
      if (!res.ok || !res.body) throw new Error(((await res.json().catch(() => ({}))) as { error?: string }).error ?? 'The assistant isn’t available right now.')
      const reader = res.body.getReader(), words = new TextDecoder()
      let answer = ''
      for (;;) {
        const { done, value } = await reader.read()
        if (done) break
        answer += words.decode(value, { stream: true })
        if (!stop.signal.aborted) setMessages([...asked, { id: -2 - before.length, role: 'assistant', body: answer }])
      }
      if (!answer.trim()) throw new Error('The assistant didn’t answer.')
    } catch (e) {
      if (stop.signal.aborted) return
      setMessages(asked)
      setError(e instanceof Error && !/fetch|network|load failed/i.test(e.message) ? e.message : 'The assistant can’t be reached.')
    }
    if (asking.current === stop) { asking.current = null; setBusy(false); void readList() }
  }

  const last = messages?.at(-1)
  return (
    <section className="chat-room" aria-label={`Ask ${COMMUNITY_NAME}`}>
      <header className="chat-head">
        <button type="button" className="chat-ic chat-back" onClick={onBack} aria-label="All chats"><Icon name="left" size={20} /></button>
        <Tile icon="spark" ai />
        <div className="chat-head__txt"><h2>Ask {COMMUNITY_NAME}</h2><p>Other members can’t see this</p></div>
        {!!list?.length && <Past list={list} chat={chat} open={past} setOpen={setPast} onOpen={onOpen}
          onDelete={async id => {
            const { error: e } = await chatDb().rpc('chat_ai_delete', { p_chat: id })
            if (e) { setError(e.message); return }
            setList(l => (l ?? []).filter(c => c.id !== id))
            if (id === chat) onOpen('', true)
          }} />}
        {chat && <button type="button" className="chat-ic" onClick={() => { onOpen(''); box.current?.focus() }} aria-label="New chat" title="New chat"><Icon name="plus" size={20} /></button>}
      </header>

      <div className="chat-scroll" ref={scroller}>
        <div className="chat-list" role="log" aria-label="Conversation">
          {messages === null && <p className="chat-quiet">Loading…</p>}
          {messages && !messages.length && !error && <div className="chat-empty">
            <Tile icon="spark" ai /><b>What would you like to know?</b><p>Meals, laundry, the week ahead, how things work here.</p>
            <div className="chat-try">{TRY.map(t => <button key={t} type="button" onClick={() => void ask(t)}>{t}</button>)}</div>
          </div>}
          {messages?.map(m => (
            <div key={m.id} className={`chat-msg last${m.role === 'user' ? ' mine' : ' chat-msg--ai'}`}>
              <div className="chat-msg__col"><div className="chat-bubble">{m.role === 'user' ? <p>{m.body}</p> : <Formatted text={m.body} />}</div></div>
            </div>
          ))}
          {busy && last?.role === 'user' && <div className="chat-typing" role="status"><Dots /><span>Thinking</span></div>}
          {!busy && last?.role === 'user' && !error && <div className="chat-failed">No answer came. <button type="button" onClick={() => void ask(last.body, true)}>Ask again</button></div>}
          {error && <div className="chat-failed" role="alert">{error} {last?.role === 'user' && <button type="button" onClick={() => void ask(last.body, true)}>Try again</button>}</div>}
        </div>
      </div>

      <div className="chat-compose">
        <form onSubmit={e => { e.preventDefault(); void ask(text) }}>
          <textarea ref={box} rows={1} value={text} placeholder={`Ask about ${COMMUNITY_NAME}`} aria-label={`Ask about ${COMMUNITY_NAME}`} maxLength={2000} enterKeyHint="send"
            onChange={e => setText(e.target.value)}
            onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); void ask(text) } }} />
          <button type="submit" className="chat-send" disabled={!text.trim() || busy || messages === null} aria-label="Send"><Icon name="right" size={20} /></button>
        </form>
        <p className="chat-rule">It can be wrong. Admins can read the questions and answers, to fill in what’s missing.</p>
      </div>
    </section>
  )
}

/** Earlier conversations: open one, or delete it */
function Past({ list, chat, open, setOpen, onOpen, onDelete }: {
  list: AiChat[]; chat: string; open: boolean; setOpen: (o: boolean) => void; onOpen: (id: string) => void; onDelete: (id: string) => Promise<void>
}) {
  const box = useRef<HTMLDivElement>(null)
  const [sure, setSure] = useState<string | null>(null)
  useEffect(() => {
    if (!open) return
    const out = (e: Event) => { if (!box.current?.contains(e.target as Node)) setOpen(false) }
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false) }
    document.addEventListener('pointerdown', out)
    document.addEventListener('keydown', esc)
    return () => { document.removeEventListener('pointerdown', out); document.removeEventListener('keydown', esc) }
  }, [open, setOpen])
  return (
    <div className="chat-loud" ref={box}>
      <button type="button" className="chat-ic" aria-label="Earlier chats" title="Earlier chats" aria-expanded={open} onClick={() => { setOpen(!open); setSure(null) }}><Icon name="clock" size={20} /></button>
      {open && <div className="chat-pop chat-past" role="dialog" aria-label="Earlier chats">
        <b>Earlier chats</b>
        <ul>{list.map(c => <li key={c.id} className={c.id === chat ? 'on' : undefined}>
          {sure === c.id
            ? <><span>Delete this chat?</span><Button size="sm" variant="danger" onClick={() => { setSure(null); void onDelete(c.id) }}>Delete</Button><Button size="sm" variant="secondary" onClick={() => setSure(null)}>Keep</Button></>
            : <><button type="button" onClick={() => { onOpen(c.id); setOpen(false) }}><span>{c.title}</span><small>{fmtDate(c.at, 'day', { yearIfOther: true })}</small></button>
              <button type="button" className="chat-ic" onClick={() => setSure(c.id)} aria-label={`Delete “${c.title}”`}><Icon name="trash" size={16} /></button></>}
        </li>)}</ul>
      </div>}
    </div>
  )
}
