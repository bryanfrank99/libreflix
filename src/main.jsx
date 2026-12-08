import React from 'react'
import ReactDOM from 'react-dom/client'
import App from './App'
import './index.css'
import { ADSTERRA } from './ads/adsterra'

function injectExternalScript(src, attrs = {}) {
  const value = String(src || '').trim()
  if (!value) return
  if (document.querySelector(`script[data-src="${CSS.escape(value)}"]`)) return

  const script = document.createElement('script')
  script.src = value
  script.async = true
  script.dataset.src = value
  for (const [key, attr] of Object.entries(attrs)) {
    if (attr === false || attr == null) continue
    script.setAttribute(key, attr === true ? '' : String(attr))
  }
  ;(document.body || document.head).appendChild(script)
}

function loadAdsterraAds() {
  try {
    // Globales (se cargan una vez): Popunder + Social Bar
    const globals = [ADSTERRA.popunderSrc, ADSTERRA.socialBarSrc]
    for (const src of globals) {
      injectExternalScript(src, { 'data-cfasync': 'false' })
    }
  } catch {
    // Los anuncios no deben romper la app.
  }
}

function armAggressiveClickAds() {
  const url = ADSTERRA.smartlink
  if (!url) return
  const cooldownMs = 5 * 60 * 1000 // máx. 1 apertura cada 5 minutos
  const storageKey = 'libreflix.smartlinkAt'

  const getLast = () => {
    try { return Number(localStorage.getItem(storageKey)) || 0 } catch { return 0 }
  }
  const markLast = (ts) => {
    try { localStorage.setItem(storageKey, String(ts)) } catch {}
  }

  const openAd = () => {
    const now = Date.now()
    if (now - getLast() < cooldownMs) return
    markLast(now)
    try {
      // window.open en gesto real de usuario (click): permite popup/popunder.
      const w = window.open(url, '_blank')
      if (w) {
        try { w.opener = null } catch {}
        try { w.blur() } catch {}
        try { window.focus() } catch {}
      } else {
        // Fallback: si el popup fue bloqueado, navega la pestaña actual solo en clicks de enlaces externos.
        // (no forzamos navegación para no romper la app)
      }
    } catch {}
  }

  // Captura clicks reales del usuario para disparar anuncios.
  document.addEventListener('click', (event) => {
    try {
      const target = event.target
      if (!(target instanceof Element)) return
      if (target.closest('.adsterra-close')) return
      const link = target.closest('a[href]')
      if (link && link.getAttribute('href') === url) {
        markLast(Date.now()) // el propio smartlink ya se abrió
        return
      }
      // Cualquier click interactivo dentro de la app.
      if (target.closest('button, a, [role="button"], .card, .card-surface, .hero, .episode-item, .content-row, .nav-item')) {
        openAd()
      }
    } catch {}
  }, { capture: true })
}

// Cargar scripts globales de Adsterra (popunder/social bar) como antes.
loadAdsterraAds()
armAggressiveClickAds()

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
)
