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

// Diferir scripts globales para no bloquear el primer render (evita pantalla negra
// si un script de terceros falla o tarda en ejecutarse).
if (typeof window !== 'undefined') {
  window.addEventListener('load', () => {
    window.setTimeout(loadAdsterraAds, 600)
  }, { once: true })
}

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
)
