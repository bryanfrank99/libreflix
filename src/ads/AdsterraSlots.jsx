import { useEffect, useRef } from 'react'
import { ADSTERRA } from './adsterra'

export function AdsterraBanner({ size, className = '' }) {
  const ref = useRef(null)

  useEffect(() => {
    const conf = ADSTERRA.banners[size]
    const host = ref.current
    if (!conf || !host) return

    host.innerHTML = ''

    // Iframe con srcdoc SIN sandbox:
    // - Cada banner tiene su propio documento => atOptions aislado (sin carreras
    //   entre banners simultáneos que comparten el global).
    // - Hereda el origen del padre => localStorage/cookies funcionan. Con sandbox
    //   sin allow-same-origin el origen es opaco y los scripts de Adsterra fallan
    //   antes de insertar el creativo (banners vacíos).
    // - Sin atributo sandbox => no aparece el warning de Firefox.
    // - <!DOCTYPE html> como primer carácter => Standards Mode (sin Quirks).
    const iframe = document.createElement('iframe')
    iframe.width = String(conf.width)
    iframe.height = String(conf.height)
    iframe.style.border = '0'
    iframe.style.overflow = 'hidden'
    iframe.style.display = 'block'
    iframe.scrolling = 'no'
    iframe.loading = 'lazy'
    iframe.title = 'Publicidad'

    const atOptions = {
      key: conf.key,
      format: conf.format,
      height: conf.height,
      width: conf.width,
      params: conf.params || {},
    }
    iframe.srcdoc = `<!DOCTYPE html><html><head><meta charset="utf-8"></head><body style="margin:0;padding:0;overflow:hidden;background:transparent"><script>atOptions = ${JSON.stringify(atOptions)};<\/script><script data-cfasync="false" src="${conf.src}"><\/script></body></html>`

    host.appendChild(iframe)

    return () => { host.innerHTML = '' }
  }, [size])

  return <div ref={ref} className={`adsterra-banner adsterra-${size} ${className}`.trim()} style={{ width: ADSTERRA.banners[size]?.width, height: ADSTERRA.banners[size]?.height, maxWidth: '100%', margin: '0 auto' }} />
}

export function AdsterraNative() {
  const ref = useRef(null)
  useEffect(() => {
    const { src, containerId } = ADSTERRA.native
    if (!src || !containerId) return
    const host = ref.current
    if (!host) return
    host.innerHTML = `<div id="${containerId}"></div>`
    if (document.querySelector(`script[data-adsterra-native="${containerId}"]`)) return
    const s = document.createElement('script')
    s.async = true
    s.dataset.cfasync = 'false'
    s.src = src
    s.dataset.adsterraNative = containerId
    host.appendChild(s)
  }, [])
  return <div ref={ref} className="adsterra-native" />
}