import { USER_AGENT } from './_lib/http.js'
import { sealStreamTarget, unsealStreamTarget } from './_lib/streamToken.js'

function toBridge(uri, base, sourceParams, isTvshow) {
  if (!uri || uri.startsWith('data:') || uri.startsWith('blob:')) return uri

  let absolute
  try {
    absolute = new URL(uri, base).toString()
  } catch {
    return uri
  }

  try {
    if (new URL(absolute).pathname === '/api/stream') return absolute
  } catch {
    /* ignore */
  }

  if (isTvshow) {
    const token = sealStreamTarget(absolute)
    return `/api/stream?source=tvshow&token=${encodeURIComponent(token)}`
  }

  const nextParams = new URLSearchParams({ url: absolute })
  const r = sourceParams.get('referer')
  const u = sourceParams.get('ua')
  const s = sourceParams.get('source')
  const f = sourceParams.get('file_code')
  if (r) nextParams.set('referer', r)
  if (u) nextParams.set('ua', u)
  if (s && f) {
    nextParams.set('source', s)
    nextParams.set('file_code', f)
  }
  return `/api/stream?${nextParams}`
}

export function createStreamHandler(getDoodSource = null) {
  return async function handler(req, res) {
    const params = new URL(req.url || '/', 'http://localhost').searchParams
    const sourceParam = params.get('source')
    const isDood = sourceParam === 'dood' || sourceParam === 'doodstream'
    const isTvshow = sourceParam === 'tvshow'
    const isPlaymogo = sourceParam === 'playmogo'

    let target = params.get('url')
    let storedHeaders = null

    if ((isTvshow || isPlaymogo) && !target) {
      const token = params.get('token') || ''
      const entry = unsealStreamTarget(token)
      if (!entry) {
        res.statusCode = 404
        return res.end('Stream no disponible')
      }
      target = entry.url
      storedHeaders = entry.headers || null
    }

    if (isDood && !target) {
      const fileCode = params.get('file_code') || ''
      if (!/^[A-Za-z0-9_-]{3,64}$/.test(fileCode)) {
        res.statusCode = 400
        return res.end('Código de archivo inválido')
      }
      try {
        const source = getDoodSource ? await getDoodSource(fileCode) : null
        if (!source) {
          res.statusCode = 404
          return res.end('Fuente local no disponible')
        }
        target = source.url
      } catch (error) {
        res.statusCode = 502
        return res.end(error.message || 'No se pudo resolver la fuente')
      }
    }

    if (!target) {
      res.statusCode = 400
      return res.end('Falta el parámetro url')
    }

    let parsed
    try {
      parsed = new URL(target)
    } catch {
      res.statusCode = 400
      return res.end('URL inválida')
    }
    if (!['http:', 'https:'].includes(parsed.protocol)) {
      res.statusCode = 400
      return res.end('Protocolo no permitido')
    }

    const headers = { ...(storedHeaders || {}) }
    const referer = params.get('referer')
    const ua = params.get('ua')
    if (referer) headers.Referer = referer
    if (ua) headers['User-Agent'] = ua
    else if (isDood) headers['User-Agent'] = USER_AGENT
    if (req.headers.range) headers.Range = req.headers.range

    try {
      const upstream = await fetch(parsed, { headers, redirect: 'follow' })
      res.statusCode = upstream.status

      const contentType = upstream.headers.get('content-type') || ''
      const isM3u8 =
        parsed.pathname.toLowerCase().includes('.m3u8') ||
        contentType.includes('mpegurl') ||
        contentType.includes('application/x-mpegurl')

      const skip = new Set(['connection', 'transfer-encoding', 'content-length', 'content-encoding'])
      upstream.headers.forEach((value, key) => {
        if (!skip.has(key.toLowerCase())) res.setHeader(key, value)
      })

      if (isM3u8) {
        const body = await upstream.text()
        const base = upstream.url || parsed.toString()
        const rewrite = (line) => {
          const trimmed = line.trim()
          if (!trimmed) return line
          if (trimmed.startsWith('#')) {
            return line.replace(/URI="([^"]+)"/g, (_, uri) => `URI="${toBridge(uri, base, params, isTvshow)}"`)
          }
          return toBridge(trimmed, base, params, isTvshow)
        }
        const rewritten = body.split(/\r?\n/).map(rewrite).join('\n')
        res.setHeader('content-type', 'application/vnd.apple.mpegurl')
        res.setHeader('cache-control', 'no-store')
        return res.end(rewritten)
      }

      const length = upstream.headers.get('content-length')
      if (length) res.setHeader('content-length', length)
      res.setHeader('accept-ranges', 'bytes')

      if (!upstream.body) return res.end()

      const reader = upstream.body.getReader()
      for (;;) {
        const { done, value } = await reader.read()
        if (done) break
        if (!res.write(Buffer.from(value))) {
          await new Promise((resolve) => res.once('drain', resolve))
        }
      }
      res.end()
    } catch (error) {
      res.statusCode = 502
      res.end(`No se pudo alcanzar el stream: ${error.message}`)
    }
  }
}

export default createStreamHandler()
