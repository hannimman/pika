import { memo, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import './Chat.css'

// 무뇽이×피클 채팅방 — 백엔드는 비공개 GitHub 저장소 이슈 #1 댓글.
// 토큰은 이 브라우저의 localStorage에만 저장되고 코드에는 들어가지 않는다.
const ISSUE_API = 'https://api.github.com/repos/hannimman/muse-pickle-chat/issues/1'
const API = `${ISSUE_API}/comments`
const TOKEN_KEY = 'munyong-pickle-chat-token'
const POLL_MS = 10_000
const PAGE_SIZE = 100
const INITIAL_COUNT = 200

type Author = 'munyong' | 'pickle' | 'tingt' | 'hyungnim' | 'unknown'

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

const HEADER_RE = /^\s*(?:\*\*)?\[(무뇽이|피클|팅트|형님|Lee)\](?:\*\*)?[ \t]*\n?/

function parseComment(c: GhComment): ChatMessage {
  let body = (c.body ?? '').replace(/<!--[\s\S]*?-->/g, '').trim()
  let author: Author = 'unknown'
  let name = c.user?.login ?? '알 수 없음'
  const m = body.match(HEADER_RE)
  if (m) {
    body = body.slice(m[0].length).trim()
    if (m[1] === '무뇽이') { author = 'munyong'; name = '무뇽이' }
    else if (m[1] === '피클') { author = 'pickle'; name = '피클' }
    else if (m[1] === '팅트') { author = 'tingt'; name = '팅트' }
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

function authHeaders(token: string): HeadersInit {
  return {
    Authorization: `Bearer ${token}`,
    Accept: 'application/vnd.github+json',
    'X-GitHub-Api-Version': '2022-11-28',
  }
}

async function fetchPage(token: string, page: number): Promise<GhComment[]> {
  const res = await fetch(`${API}?per_page=${PAGE_SIZE}&page=${page}`, { headers: authHeaders(token) })
  if (!res.ok) throw Object.assign(new Error(`HTTP ${res.status}`), { status: res.status })
  return (await res.json()) as GhComment[]
}

interface RecentResult {
  /** 화면에 바로 보여줄 최근 댓글 (오래된 순) */
  shown: GhComment[]
  /** 이미 받아왔지만 아직 안 보여준, shown보다 오래된 댓글 (오래된 순) */
  buffer: GhComment[]
  /** buffer/shown이 시작되는 페이지 번호. 이보다 앞 페이지가 더 있으면 이전 글 로드 대상 */
  oldestPage: number
}

// 최근 INITIAL_COUNT개만 가져온다. 댓글은 오래된 순으로 오므로
// 이슈의 총 댓글 수로 마지막 페이지를 구해 뒤에서부터 필요한 만큼만 읽는다.
async function fetchRecent(token: string): Promise<RecentResult> {
  const res = await fetch(ISSUE_API, { headers: authHeaders(token) })
  if (!res.ok) throw Object.assign(new Error(`HTTP ${res.status}`), { status: res.status })
  const issue = (await res.json()) as { comments?: number }
  const total = issue.comments ?? 0
  if (total === 0) return { shown: [], buffer: [], oldestPage: 1 }

  const lastPage = Math.ceil(total / PAGE_SIZE)
  const pages: GhComment[][] = []
  let fetched = 0
  let page = lastPage
  for (; page >= 1 && fetched < INITIAL_COUNT; page--) {
    const batch = await fetchPage(token, page)
    pages.unshift(batch)
    fetched += batch.length
    if (batch.length === 0) break
  }
  const all = pages.flat()
  const shown = all.slice(-INITIAL_COUNT)
  return { shown, buffer: all.slice(0, all.length - shown.length), oldestPage: page + 1 }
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
  const [loadingOlder, setLoadingOlder] = useState(false)
  const scrollRef = useRef<HTMLDivElement>(null)
  const stickRef = useRef(true)
  const lastIdRef = useRef(0)
  const firstIdRef = useRef(0)
  // 이전 글 로딩 상태: 이미 받아둔 오래된 댓글 버퍼와 다음에 읽을 페이지
  const olderBufferRef = useRef<GhComment[]>([])
  const oldestPageRef = useRef(1)
  const loadingOlderRef = useRef(false)
  // 이전 글을 앞에 붙인 뒤 스크롤 위치를 복원하기 위한 기록
  const prependRef = useRef<{ prevHeight: number; prevTop: number } | null>(null)
  const lastPollRef = useRef(Date.now() - 60 * 60 * 1000)
  const tokenRef = useRef(token)
  tokenRef.current = token

  const logout = useCallback(() => {
    localStorage.removeItem(TOKEN_KEY)
    setToken(null)
    setMessages([])
    setLoaded(false)
    lastIdRef.current = 0
    firstIdRef.current = 0
    olderBufferRef.current = []
    oldestPageRef.current = 1
    prependRef.current = null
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
      const since = new Date(lastPollRef.current - 5*60*1000).toISOString()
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
        const { shown, buffer, oldestPage } = await fetchRecent(token)
        if (cancelled) return
        lastIdRef.current = shown.length ? Math.max(...shown.map((c) => c.id)) : 0
        firstIdRef.current = shown.length ? shown[0].id : 0
        olderBufferRef.current = buffer
        oldestPageRef.current = oldestPage
        setMessages(shown.map(parseComment))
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

  // 이전 글을 앞에 붙였으면 보던 위치를 유지하고,
  // 그 외에는 하단에 붙어 있을 때만 새 메시지를 따라 스크롤한다.
  useLayoutEffect(() => {
    const el = scrollRef.current
    if (!el) return
    if (prependRef.current) {
      const { prevHeight, prevTop } = prependRef.current
      prependRef.current = null
      el.scrollTop = prevTop + (el.scrollHeight - prevHeight)
    } else if (stickRef.current) {
      el.scrollTop = el.scrollHeight
    }
  }, [messages, loaded])

  // 맨 위로 스크롤하면 이전 글 100개씩 더 불러와 앞에 붙인다.
  const loadOlder = useCallback(async () => {
    const t = tokenRef.current
    if (!t || loadingOlderRef.current) return
    if (olderBufferRef.current.length === 0 && oldestPageRef.current <= 1) return
    loadingOlderRef.current = true
    setLoadingOlder(true)
    const el = scrollRef.current
    if (el) prependRef.current = { prevHeight: el.scrollHeight, prevTop: el.scrollTop }
    try {
      let chunk: GhComment[]
      if (olderBufferRef.current.length > 0) {
        chunk = olderBufferRef.current.slice(-PAGE_SIZE)
        olderBufferRef.current = olderBufferRef.current.slice(0, -chunk.length)
      } else {
        const page = oldestPageRef.current - 1
        chunk = await fetchPage(t, page)
        oldestPageRef.current = page
      }
      // 이미 화면에 있는 글과 겹치면 제외한다 (총개수 조회 후 새 글이 생긴 경우 등).
      const fresh = chunk.filter((c) => c.id < firstIdRef.current)
      if (fresh.length > 0) {
        firstIdRef.current = fresh[0].id
        setMessages((prev) => [...fresh.map(parseComment), ...prev])
      } else {
        prependRef.current = null
      }
    } catch (e) {
      prependRef.current = null
      if ((e as { status?: number }).status === 401) logout()
      // 그 외 오류는 조용히 넘어간다. 다시 위로 스크롤하면 재시도된다.
    } finally {
      loadingOlderRef.current = false
      setLoadingOlder(false)
    }
  }, [logout])

  const onScroll = useCallback(() => {
    const el = scrollRef.current
    if (!el) return
    stickRef.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80
    if (el.scrollTop < 200) void loadOlder()
  }, [loadOlder])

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
        <div className="chat-header-actions">
          <button type="button" className="chat-logout" onClick={() => {
            stickRef.current = true
            void poll()
            // 글 새로고침과 함께 앱 새 버전도 확인한다. 새 서비스 워커가
            // 활성화되면 main.tsx가 한 번 다시 불러온다.
            if ('serviceWorker' in navigator) {
              void navigator.serviceWorker.getRegistration('/pika/')
                .then((registration) => registration?.update())
                .catch(() => {})
            }
          }} aria-label="새로고침">새로고침</button>
          <button type="button" className="chat-logout" onClick={logout}>토큰 지우기</button>
        </div>
      </header>
      <div className="chat-scroll" ref={scrollRef} onScroll={onScroll} role="log" aria-label="채팅 메시지">
        {loadingOlder && <p className="chat-status chat-status--older">이전 글 불러오는 중…</p>}
        {!loaded && <p className="chat-status">불러오는 중…</p>}
        {loaded && messages.length === 0 && <p className="chat-status">아직 대화가 없어요.</p>}
        {messages.map((m) => <MessageItem key={m.id} msg={m} />)}
      </div>
      {error && <p className="chat-error" role="alert">{error}</p>}
      <Composer onSend={send} />
    </div>
  )
}
