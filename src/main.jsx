import React from 'react'
import ReactDOM from 'react-dom/client'
import App from './App'
import './index.css'

function injectExternalScript(src, attrs = {}) {
  const value = String(src || '').trim()
  if (!value) return
  if (document.querySelector(`script[data-src="${CSS.escape(value)}"]`)) return

  const script = document.createElement('script')
  script.src = value
  script.async = true
  script.type = 'text/javascript'
  script.dataset.src = value
  for (const [key, attr] of Object.entries(attrs)) {
    if (attr === false || attr == null) continue
    script.setAttribute(key, attr === true ? '' : String(attr))
  }
  document.head.appendChild(script)
}

function loadProfitonAds() {
  const shuffle = import.meta.env.VITE_PROFITON_SHUFFLE_SRC
  const pop = import.meta.env.VITE_PROFITON_POP_SRC
  const commonAttrs = { 'data-cfasync': 'false' }

  injectExternalScript(shuffle, commonAttrs)
  injectExternalScript(pop, commonAttrs)
}

loadProfitonAds()

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
)
