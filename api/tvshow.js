import { getEnv, sendJson, USER_AGENT } from './_lib/http.js'
import { sealStreamTarget } from './_lib/streamToken.js'

const UPSTREAM_BASE = 'https://api.tvshowapp.net'

function buildContext(rest, lang) {
  const movie = rest.match(/^\/api\/v1\/movie\/(\d+)$/)
  if (movie) return { kind: 'movie', id: movie[1], lang }
  const ep = rest.match(/^\/api\/v1\/tv\/(\d+)\/s(\d+)\/e(\d+)$/)
  if (ep) return { kind: 'episode', id: ep[1], season: Number(ep[2]), episode: Number(ep[3]), lang }
  const show = rest.match(/^\/api\/v1\/tv\/(\d+)$/)
  if (show) return { kind: 'show', id: show[1], lang }
  return null
}

function internalUrl(url, headers = null, context = null) {
  const token = sealStreamTarget({
    url,
    ...(headers ? { headers } : {}),
    ...(context || {}),
  })
  return `/api/stream?source=tvshow&token=${encodeURIComponent(token)}`
}

function isDirectStreamUrl(value, formatHint = '') {
  if (typeof value !== 'string' || !/^https?:\/\//i.test(value)) return false
  // No ocultar embeds de DoodStream/Playmogo (/e/... o /d/...) para que resolveDoodEmbed los resuelva.
  if (/dood|playmogo|my3cloud|d000d|ds2play|myvidplay/i.test(value) && /\/[ed]\/[A-Za-z0-9]+/.test(value)) {
    return false
  }
  const fmt = String(formatHint || '').toLowerCase()
  if (fmt === 'hls' || fmt === 'mp4') return true
  return /\.(?:m3u8|mp4)(?:\?|$)/i.test(value)
}

function sanitizeHeaders(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  const clean = {}
  for (const [k, v] of Object.entries(raw)) {
    if (typeof v === 'string' && v.trim()) clean[k] = v.trim()
  }
  return Object.keys(clean).length ? clean : null
}

function maskServerEntry(server, context = null) {
  if (!server || typeof server !== 'object') return server
  const headers = sanitizeHeaders(server.headers)
  // Según api.tvshowapp.net/ai-docs: si el servidor no devuelve headers personalizados,
  // se reproduce directo en el cliente sin proxy /api/stream (evita latencia, timeouts e IP mismatch).
  if (!headers) return server

  const serverFormat = String(server.format || server.type || '').toLowerCase()
  const copy = { ...server }
  delete copy.headers

  for (const key of ['hls_url', 'mp4_url', 'embed_url', 'url']) {
    const formatHint = key === 'hls_url' ? 'hls' : key === 'mp4_url' ? 'mp4' : serverFormat
    if (isDirectStreamUrl(copy[key], formatHint)) {
      copy[key] = internalUrl(copy[key], headers, context)
    }
  }

  if (Array.isArray(copy.streams)) {
    copy.streams = copy.streams.map((stream) => {
      if (!stream || typeof stream !== 'object') return stream
      const streamFormat = String(stream.format || stream.type || serverFormat || '').toLowerCase()
      if (isDirectStreamUrl(stream.url, streamFormat)) {
        return { ...stream, url: internalUrl(stream.url, headers, context) }
      }
      return stream
    })
  }

  return copy
}

export function hideStreamUrls(data, context = null) {
  if (!data || typeof data !== 'object' || !data.servers || typeof data.servers !== 'object') {
    return data
  }

  const servers = {}
  for (const [host, server] of Object.entries(data.servers)) {
    servers[host] = maskServerEntry(server, context)
  }
  return { ...data, servers }
}

export default async function handler(req, res) {
  if (req.method !== 'GET') {
    return sendJson(res, 405, { error: 'Método no permitido.', code: 'method_not_allowed' })
  }

  const url = new URL(req.url || '/', 'http://localhost')
  const rewrittenPath = url.searchParams.get('__path')
  url.searchParams.delete('__path')

  const rest = rewrittenPath != null
    ? `/${String(rewrittenPath).replace(/^\/+/, '')}`
    : url.pathname.slice('/api/tvshow'.length)

  if (!/^\/api\/v1\/(movie|tv)\/\d+(?:\/s\d+\/e\d+)?$/.test(rest)) {
    return sendJson(res, 400, { error: 'Endpoint de API-TVSHOW no válido.', code: 'tvshow_bad_path' })
  }

  const key =
    getEnv('TVSHOW_API_KEY') ||
    String(req.headers['x-tvshow-key'] || '').trim()

  if (!key) {
    return sendJson(res, 401, {
      error: 'Falta TVSHOW_API_KEY en las variables de entorno del servidor.',
      code: 'tvshow_key_missing',
    })
  }

  const query = url.searchParams.toString()
  const target = `${UPSTREAM_BASE}${rest}${query ? `?${query}` : ''}`

  try {
    const upstream = await fetch(target, {
      headers: {
        accept: 'application/json',
        'x-api-key': key,
        'user-agent': USER_AGENT,
      },
      signal: AbortSignal.timeout(25000),
    })

    const text = await upstream.text()
    let data
    try {
      data = JSON.parse(text)
    } catch {
      data = { raw: text.slice(0, 500) }
    }

    if (!upstream.ok) {
      if (upstream.status === 429) {
        res.setHeader('retry-after', upstream.headers.get('retry-after') || '60')
      }
      return sendJson(res, upstream.status, data)
    }

    const context = buildContext(rest, url.searchParams.get('lang') || '')
    return sendJson(res, 200, hideStreamUrls(data, context))
  } catch (error) {
    return sendJson(res, 502, {
      error: error.message || 'No se pudo consultar API-TVSHOW.',
      code: 'tvshow_upstream_error',
    })
  }
}
