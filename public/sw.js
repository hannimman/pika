/* 무뇽이×피클 채팅방 PWA 서비스 워커.
   앱 셸만 캐시한다. GitHub API 등 외부 요청은 캐시하지 않는다. */
const CACHE = 'pika-chat-shell-v6'
const SHELL = [
  '/pika/',
  '/pika/manifest.webmanifest',
  '/pika/icons/icon-192.png',
  '/pika/icons/icon-512.png',
  '/pika/icons/apple-touch-icon.png',
]

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE).then((cache) => cache.addAll(SHELL)).then(() => self.skipWaiting()),
  )
})

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  )
})

self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url)
  // 같은 출처 GET만 처리. api.github.com 등 외부/API 요청은 네트워크로 그대로.
  if (event.request.method !== 'GET' || url.origin !== self.location.origin) return

  // 페이지 이동: 네트워크 우선, 오프라인이면 캐시된 셸.
  if (event.request.mode === 'navigate') {
    event.respondWith(
      fetch(event.request, { cache: 'no-store' })
        .then((res) => {
          const copy = res.clone()
          caches.open(CACHE).then((cache) => cache.put('/pika/', copy))
          return res
        })
        .catch(() => caches.match('/pika/')),
    )
    return
  }

  // 정적 자산: stale-while-revalidate
  event.respondWith(
    caches.match(event.request).then((cached) => {
      const network = fetch(event.request, { cache: 'no-store' })
        .then((res) => {
          if (res.ok) {
            const copy = res.clone()
            caches.open(CACHE).then((cache) => cache.put(event.request, copy))
          }
          return res
        })
        .catch(() => cached)
      return cached || network
    }),
  )
})

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') self.skipWaiting()
})
