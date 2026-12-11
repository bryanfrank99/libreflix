import { getEnv, USER_AGENT } from './_lib/http.js'
import { sealStreamTarget, unsealStreamTarget } from './_lib/streamToken.js'
import { resolvePlaymogoMp4 } from './playmogo/resolve.js'

function toBridge(uri, base, sourceParams, isTvshow, context) {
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
    const token = sealStreamTarget({ url: absolute, ...(context || {}) })
    return `/api/stream?source=tvshow&token=${encodeURIComponent(token)}`
  }

  const nextParams = new URLSearchParams({ url: absolute })
  const r = sourceParams.get('referer')
  const u = sourceParams.get('ua')
  const s = sourceParams.get('source')
  if (r) nextParams.set('referer', r)
  if (u) nextParams.set('ua', u)
  if (s === 'playmogo') nextParams.set('source', s)
  return `/api/stream?${nextParams}`
}

const UPSTREAM_BASE = 'https://api.tvshowapp.net'

function buildTvshowContext(ctx) {
  if (!ctx?.kind || !ctx?.id) return null
  const langQuery = ctx.lang ? `?lang=${encodeURIComponent(ctx.lang)}` : ''
  if (ctx.kind === 'movie') return `/api/v1/movie/${encodeURIComponent(ctx.id)}${langQuery}`
  if (ctx.kind === 'episode' && ctx.season && ctx.episode) {
    return `/api/v1/tv/${encodeURIComponent(ctx.id)}/s${Number(ctx.season)}/e${Number(ctx.episode)}${langQuery}`
  }
  if (ctx.kind === 'show') return `/api/v1/tv/${encodeURIComponent(ctx.id)}${langQuery}`
  return null
}

async function refreshTvshowUrl(sealed) {
  const rest = buildTvshowContext(sealed)
  if (!rest) return null

  const key = getEnv('TVSHOW_API_KEY')
  if (!key) return null

  const upstream = await fetch(`${UPSTREAM_BASE}${rest}`, {
    headers: {
      accept: 'application/json',
      'x-api-key': key,
      'user-agent': USER_AGENT,
    },
    signal: AbortSignal.timeout(15000),
  })
  if (!upstream.ok) return null

  const data = await upstream.json().catch(() => null)
  const servers = Object.values(data?.servers || {})
  const original = String(sealed.url || '')
  const originalHost = (() => { try { return new URL(original).hostname } catch { return '' } })()
  const originalPath = (() => { try { return new URL(original).pathname } catch { return '' } })()

  const all = []
  for (const server of servers) {
    const fmt = String(server?.format || server?.type || '').toLowerCase()
    const candidates = [
      server?.hls_url,
      server?.url,
      ...(server?.streams || []).map((s) => s?.url),
      server?.embed_url,
    ].filter((u) => typeof u === 'string' && (fmt === 'hls' || /\.m3u8(?:\?|$)/i.test(u)))
    for (const url of candidates) all.push(url)
  }
  if (!all.length) return null

  // Preferir misma ruta/host (normalmente es la misma fuente re-firmada).
  const samePath = all.find((u) => {
    try { const p = new URL(u); return p.hostname === originalHost && p.pathname === originalPath } catch { return false }
  })
  if (samePath) return samePath

  const sameHost = all.find((u) => {
    try { return new URL(u).hostname === originalHost } catch { return false }
  })
  if (sameHost) return sameHost

  // Cualquier HLS fresco es mejor que un 403.
  return all[0]
}

async function fetchUpstream(target, headers, range) {
  const requestHeaders = { ...(headers || {}) }
  if (range) requestHeaders.Range = range
  return fetch(target, {
    headers: requestHeaders,
    redirect: 'follow',
    signal: AbortSignal.timeout(20000),
  })
}

export default async function handler(req, res) {
  const params = new URL(req.url || '/', 'http://localhost').searchParams
  const sourceParam = params.get('source')
  const isTvshow = sourceParam === 'tvshow'
  const isPlaymogo = sourceParam === 'playmogo'

  let target = params.get('url')
  let storedHeaders = null
  let sealed = null

  if ((isTvshow || isPlaymogo) && !target) {
    const token = params.get('token') || ''
    sealed = unsealStreamTarget(token)
    if (!sealed?.url) {
      res.statusCode = 404
      return res.end('Stream no disponible')
    }
    target = sealed.url
    storedHeaders = sealed.headers || null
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
  if (!headers['User-Agent'] && !headers['user-agent']) headers['User-Agent'] = USER_AGENT
  if (!headers.Accept && !headers.accept) headers.Accept = '*/*'

  try {
    let upstream = await fetchUpstream(parsed, headers, req.headers.range)

    // Los links MP4 de Dood/Playmogo expiran; si el CDN responde 403/410
    // re-resolvemos el embed original y reintentamos una vez.
    if (isPlaymogo && (upstream.status === 403 || upstream.status === 410) && sealed?.embedUrl) {
      try {
        const fresh = await resolvePlaymogoMp4(sealed.embedUrl, { forceFresh: true })
        target = fresh.url
        parsed = new URL(target)
        Object.assign(headers, fresh.headers || {})
        upstream = await fetchUpstream(parsed, headers, req.headers.range)
      } catch {
        /* conserva la respuesta original */
      }
    }

    // URLs HLS de TVSHOW también pueden expirar/firmarse por sesión.
    // Si el CDN rechaza un manifiesto, reconsultamos la API y reintentamos una vez.
    const looksLikeManifest = parsed.pathname.toLowerCase().includes('.m3u8')
      || (upstream.headers.get('content-type') || '').includes('mpegurl')
    if (isTvshow && looksLikeManifest && (upstream.status === 401 || upstream.status === 403 || upstream.status === 410)) {
      try {
        const freshUrl = await refreshTvshowUrl(sealed)
        if (freshUrl && freshUrl !== target) {
          target = freshUrl
          parsed = new URL(target)
          upstream = await fetchUpstream(parsed, headers, req.headers.range)
        }
      } catch {
        /* conserva la respuesta original */
      }
    }

    const contentType = upstream.headers.get('content-type') || ''
    const isM3u8 =
      parsed.pathname.toLowerCase().includes('.m3u8') ||
      contentType.includes('mpegurl') ||
      contentType.includes('application/x-mpegurl')

    // No reescribir errores como si fueran playlists válidas.
    if (isM3u8 && !upstream.ok) {
      res.statusCode = upstream.status
      res.setHeader('content-type', 'text/plain; charset=utf-8')
      res.setHeader('cache-control', 'no-store')
      const detail = (await upstream.text().catch(() => '')).slice(0, 300)
      return res.end(detail || `Upstream error ${upstream.status}`)
    }

    res.statusCode = upstream.status

    const skip = new Set([
      'connection',
      'transfer-encoding',
      'content-length',
      'content-encoding',
      'set-cookie',
      'content-security-policy',
    ])
    upstream.headers.forEach((value, key) => {
      if (!skip.has(key.toLowerCase())) res.setHeader(key, value)
    })

    if (isM3u8) {
      const body = await upstream.text()
      const base = upstream.url || parsed.toString()
      const context = sealed
        ? {
            headers: sealed.headers || null,
            kind: sealed.kind,
            id: sealed.id,
            season: sealed.season,
            episode: sealed.episode,
            lang: sealed.lang,
          }
        : null
      const rewrite = (line) => {
        const trimmed = line.trim()
        if (!trimmed) return line
        if (trimmed.startsWith('#')) {
          return line.replace(/URI="([^"]+)"/g, (_, uri) => `URI="${toBridge(uri, base, params, isTvshow, context)}"`)
        }
        return toBridge(trimmed, base, params, isTvshow, context)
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
