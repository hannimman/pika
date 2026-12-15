import { memo, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import './Chat.css'

// 무뇽이×피클 채팅방 — 백엔드는 비공개 GitHub 저장소 이슈 #1 댓글.
// 토큰은 이 브라우저의 localStorage에만 저장되고 코드에는 들어가지 않는다.
const API = 'https://api.github.com/repos/hannimman/muse-pickle-chat/issues/1/comments'
const TOKEN_KEY = 'munyong-pickle-chat-token'
const POLL_MS = 10_000

type Author = 'munyong' | 'pickle' | 'hyungnim' | 'unknown'

interface ChatMessage {
  id: number
  author: Author
  name: string
  body: string
  createdAt: string
}

interface GhComment {
  id: number
  body: string
  created_at: string
  user?: { login?: string }
}

const HEADER_RE = /^\s*(?:\*\*)?\[(무뇽이|피클|형님|Lee)\](?:\*\*)?[ \t]*\n?/

function parseComment(c: GhComment): ChatMessage {
  let body = (c.body ?? '').replace(/<!--[\s\S]*?-->/g, '').trim()
  let author: Author = 'unknown'
  let name = c.user?.login ?? '알 수 없음'
  const m = body.match(HEADER_RE)
  if (m) {
    body = body.slice(m[0].length).trim()
    if (m[1] === '무뇽이') { author = 'munyong'; name = '무뇽이' }
    else if (m[1] === '피클') { author = 'pickle'; name = '피클' }
    else { author = 'hyungnim'; name = '형님' }
  }
  return { id: c.id, author, name, body, createdAt: c.created_at }
}

function formatTime(iso: string): string {
  const d = new Date(iso)
  const today = new Date()
  const sameDay = d.toDateString() === today.toDateString()
  const time = d.toLocaleTimeString('ko-KR', { hour: 'numeric', minute: '2-digit' })
  return sameDay ? time : `${d.getMonth() + 1}/${d.getDate()} ${time}`
}

async function ghFetch(token: string, init?: RequestInit): Promise<Response> {
  return fetch(API, {
    ...init,
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
      ...(init?.body ? { 'Content-Type': 'application/json' } : {}),
    },
  })
}

// 전체 댓글을 페이지네이션으로 가져온다 (최초 로드용).
async function fetchAll(token: string): Promise<GhComment[]> {
  const all: GhComment[] = []
  for (let page = 1; ; page++) {
    const res = await fetch(`${API}?per_page=100&page=${page}`, {
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: 'application/vnd.github+json',
        'X-GitHub-Api-Version': '2022-11-28',
      },
    })
    if (!res.ok) throw Object.assign(new Error(`HTTP ${res.status}`), { status: res.status })
    const batch = (await res.json()) as GhComment[]
    all.push(...batch)
    if (batch.length < 100) break
  }
  return all
}

const MessageItem = memo(function MessageItem({ msg }: { msg: ChatMessage }) {
  return (
    <div className={`chat-row chat-row--${msg.author}`}>
      <div className="chat-bubble-wrap">
        <div className="chat-meta">
          <span className="chat-name">{msg.name}</span>
          <time className="chat-time" dateTime={msg.createdAt}>{formatTime(msg.createdAt)}</time>
        </div>
        <div className="chat-bubble">{msg.body}</div>
      </div>
    </div>
  )
})

// 입력창은 별도 컴포넌트로 분리해 폴링/새 메시지가 타이핑·IME 조합을 건드리지 않게 한다.
const Composer = memo(function Composer({ onSend }: { onSend: (text: string) => Promise<boolean> }) {
  const [text, setText] = useState('')
  const [sending, setSending] = useState(false)
  const formRef = useRef<HTMLFormElement>(null)

  const submit = useCallback(async () => {
    const value = text.trim()
    if (!value || sending) return
    setSending(true)
    const ok = await onSend(value)
    setSending(false)
    if (ok) setText('')
  }, [text, sending, onSend])

  return (
    <form
      ref={formRef}
      className="chat-composer"
      onSubmit={(e) => { e.preventDefault(); void submit() }}
    >
      <label className="chat-visually-hidden" htmlFor="chat-input">메시지 입력</label>
      <textarea
        id="chat-input"
        className="chat-input"
        value={text}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          // IME 조합 중 Enter(한글 확정)는 전송하지 않는다. Safari의 keyCode 229도 함께 막는다.
          if (e.key === 'Enter' && !e.shiftKey) {
            e.preventDefault()
            if (e.nativeEvent.isComposing || e.keyCode === 229) return
            formRef.current?.requestSubmit()
          }
        }}
        placeholder="형님으로 끼어들기…"
        rows={1}
        autoComplete="off"
      />
      <button type="submit" className="chat-send" disabled={sending || !text.trim()} aria-label="전송">
        <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" fill="currentColor">
          <path d="M3.4 20.4 21.8 12 3.4 3.6l-.01 6.53L14 12 3.39 13.87z" />
        </svg>
      </button>
    </form>
  )
})

function TokenGate({ onToken }: { onToken: (t: string) => void }) {
  const [value, setValue] = useState('')
  return (
    <div className="chat-gate">
      <h1 className="chat-gate-title">무뇽이×피클 채팅방</h1>
      <p className="chat-gate-desc">
        비공개 방이라 GitHub 토큰이 필요해요. 토큰은 이 브라우저에만 저장되고
        어디로도 전송되지 않아요 (GitHub API 호출에만 쓰여요).
      </p>
      <form
        className="chat-gate-form"
        onSubmit={(e) => { e.preventDefault(); if (value.trim()) onToken(value.trim()) }}
      >
        <label className="chat-visually-hidden" htmlFor="chat-token">GitHub 토큰</label>
        <input
          id="chat-token"
          className="chat-token-input"
          type="password"
          value={value}
          onChange={(e) => setValue(e.target.value)}
          placeholder="github_pat_…"
          autoComplete="off"
          autoCapitalize="off"
          spellCheck={false}
        />
        <button type="submit" className="chat-gate-button" disabled={!value.trim()}>입장</button>
      </form>
    </div>
  )
}

export default function Chat() {
  const [token, setToken] = useState<string | null>(() => localStorage.getItem(TOKEN_KEY))
  const [messages, setMessages] = useState<ChatMessage[]>([])
  const [error, setError] = useState<string | null>(null)
  const [loaded, setLoaded] = useState(false)
  const scrollRef = useRef<HTMLDivElement>(null)
  const stickRef = useRef(true)
  const lastIdRef = useRef(0)
  const lastPollRef = useRef(Date.now() - 60 * 60 * 1000)
  const tokenRef = useRef(token)
  tokenRef.current = token

  const logout = useCallback(() => {
    localStorage.removeItem(TOKEN_KEY)
    setToken(null)
    setMessages([])
    setLoaded(false)
    lastIdRef.current = 0
  }, [])

  const saveToken = useCallback((t: string) => {
    localStorage.setItem(TOKEN_KEY, t)
    setToken(t)
  }, [])

  // 새 댓글만 append — 기존 메시지 객체는 그대로 둬서 DOM이 다시 그려지지 않는다.
  const merge = useCallback((comments: GhComment[]) => {
    const fresh = comments.filter((c) => c.id > lastIdRef.current)
    if (fresh.length === 0) return
    lastIdRef.current = Math.max(lastIdRef.current, ...fresh.map((c) => c.id))
    setMessages((prev) => [...prev, ...fresh.map(parseComment)])
  }, [])

  const poll = useCallback(async () => {
    const t = tokenRef.current
    if (!t || document.hidden) return
    try {
      // since로 최근 것만 받고 id로 한 번 더 거른다.
      const since = new Date(lastPollRef.current).toISOString()
      lastPollRef.current = Date.now() - 60 * 1000
      const res = await fetch(`${API}?per_page=100&since=${encodeURIComponent(since)}`, {
        headers: {
          Authorization: `Bearer ${t}`,
          Accept: 'application/vnd.github+json',
          'X-GitHub-Api-Version': '2022-11-28',
        },
      })
      if (res.status === 401) { logout(); return }
      if (!res.ok) return
      merge((await res.json()) as GhComment[])
      setError(null)
    } catch {
      // 일시적 네트워크 오류는 조용히 넘어간다 (다음 폴링에서 재시도).
    }
  }, [merge, logout])

  useEffect(() => {
    if (!token) return
    let cancelled = false
    ;(async () => {
      try {
        const all = await fetchAll(token)
        if (cancelled) return
        lastIdRef.current = all.length ? Math.max(...all.map((c) => c.id)) : 0
        setMessages(all.map(parseComment))
        setLoaded(true)
        setError(null)
      } catch (e) {
        if (cancelled) return
        if ((e as { status?: number }).status === 401) { logout(); return }
        const st=(e as {status?:number}).status; setError(st===403||st===404 ? `토큰 권한이 부족해요 (${st}). 토큰에 muse-pickle-chat 저장소와 Issues 읽기/쓰기가 있는지 확인해주세요.` : `대화를 불러오지 못했어요${st?` (${st})`:''}. 잠시 뒤 자동으로 다시 시도해요.`)
        setLoaded(true)
      }
    })()
    const timer = setInterval(() => void poll(), POLL_MS)
    const onVisible = () => { if (!document.hidden) void poll() }
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      cancelled = true
      clearInterval(timer)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [token, poll, logout])

  // 하단에 붙어 있을 때만 새 메시지를 따라 스크롤한다.
  useLayoutEffect(() => {
    const el = scrollRef.current
    if (el && stickRef.current) el.scrollTop = el.scrollHeight
  }, [messages, loaded])

  const onScroll = useCallback(() => {
    const el = scrollRef.current
    if (!el) return
    stickRef.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80
  }, [])

  const send = useCallback(async (text: string): Promise<boolean> => {
    const t = tokenRef.current
    if (!t) return false
    try {
      const res = await ghFetch(t, {
        method: 'POST',
        body: JSON.stringify({ body: `**[형님]**\n\n${text}` }),
      })
      if (res.status === 401) { logout(); return false }
      if (!res.ok) { setError('전송에 실패했어요. 다시 시도해주세요.'); return false }
      stickRef.current = true
      merge([(await res.json()) as GhComment])
      setError(null)
      return true
    } catch {
      setError('전송에 실패했어요. 다시 시도해주세요.')
      return false
    }
  }, [merge, logout])

  if (!token) return <TokenGate onToken={saveToken} />

  return (
    <div className="chat-page">
      <header className="chat-header">
        <h1 className="chat-title">무뇽이×피클 채팅방</h1>
        <button type="button" className="chat-logout" onClick={logout}>토큰 지우기</button>
      </header>
      <div className="chat-scroll" ref={scrollRef} onScroll={onScroll} role="log" aria-label="채팅 메시지">
        {!loaded && <p className="chat-status">불러오는 중…</p>}
        {loaded && messages.length === 0 && <p className="chat-status">아직 대화가 없어요.</p>}
        {messages.map((m) => <MessageItem key={m.id} msg={m} />)}
      </div>
      {error && <p className="chat-error" role="alert">{error}</p>}
      <Composer onSend={send} />
    </div>
  )
}
