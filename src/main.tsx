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
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/pika/sw.js', { scope: '/pika/' }).catch(() => {})
  })
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <HashRouter>
      <App />
    </HashRouter>
  </StrictMode>,
)
