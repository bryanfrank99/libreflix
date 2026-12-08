import { useEffect, useRef } from 'react'
import { ADSTERRA } from './adsterra'

export function AdsterraBanner({ size, className = '' }) {
  const ref = useRef(null)

  useEffect(() => {
    const conf = ADSTERRA.banners[size]
    const host = ref.current
    if (!conf || !host) return

    host.innerHTML = ''
    const iframe = document.createElement('iframe')
    iframe.width = String(conf.width)
    iframe.height = String(conf.height)
    iframe.style.border = '0'
    iframe.style.overflow = 'hidden'
    iframe.scrolling = 'no'
    iframe.loading = 'lazy'
    iframe.setAttribute('sandbox', 'allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox')

    const html = `<!doctype html><html><head><meta charset="utf-8"></head><body style="margin:0;padding:0;overflow:hidden;background:transparent">
<script>
  atOptions = ${JSON.stringify(conf)};
<\/script>
<script data-cfasync="false" src="${conf.src}"><\/script>
</body></html>`

    host.appendChild(iframe)
    const doc = iframe.contentWindow?.document
    if (doc) {
      doc.open()
      doc.write(html)
      doc.close()
    }

    return () => { host.innerHTML = '' }
  }, [size])

  return <div ref={ref} className={`adsterra-banner adsterra-${size} ${className}`.trim()} style={{ width: ADSTERRA.banners[size]?.width, height: ADSTERRA.banners[size]?.height, maxWidth: '100%' }} />
}

export function AdsterraNative() {
  const ref = useRef(null)
  useEffect(() => {
    const { src, containerId } = ADSTERRA.native
    const host = ref.current
    if (!src || !containerId || !host) return

    // El script de Adsterra busca este ID exacto; solo debe existir una vez.
    const existing = document.getElementById(containerId)
    if (existing && existing !== host.querySelector(`#${containerId}`)) {
      host.style.display = 'none'
      return
    }

    host.innerHTML = `<div id="${containerId}"></div>`
    if (document.querySelector(`script[data-adsterra-native="${containerId}"]`)) return
    const s = document.createElement('script')
    s.async = true
    s.setAttribute('data-cfasync', 'false')
    s.src = src
    s.dataset.adsterraNative = containerId
    host.appendChild(s)
  }, [])
  return <div ref={ref} className="adsterra-native" />
}
