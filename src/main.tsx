import '@astryxdesign/core/reset.css'
import '@astryxdesign/core/astryx.css'
// theme LAST so its tokens win over astryx.css's built-in default theme
import '@astryxdesign/theme-matcha/theme.css'
import './index.css'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { HashRouter } from 'react-router-dom'
import App from './App.tsx'

// PWA 서비스 워커 (채팅방 홈 화면 설치/오프라인 셸). 프로덕션에서만 등록.
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  // 새 버전이 활성화되면 한 번만 다시 불러와 PWA 캐시에 옛 화면이 남지 않게 한다.
  // 첫 설치 때는 controller가 없으므로 새로고침하지 않는다.
  const hadController = Boolean(navigator.serviceWorker.controller)
  let reloading = false
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!hadController || reloading) return
    reloading = true
    window.location.reload()
  })
  window.addEventListener('load', () => {
    navigator.serviceWorker
      .register('/pika/sw.js', { scope: '/pika/', updateViaCache: 'none' })
      .then((registration) => {
        const checkForUpdate = () => { void registration.update().catch(() => {}) }
        checkForUpdate()
        document.addEventListener('visibilitychange', () => {
          if (document.visibilityState === 'visible') checkForUpdate()
        })
      })
      .catch(() => {})
  })
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <HashRouter>
      <App />
    </HashRouter>
  </StrictMode>,
)
