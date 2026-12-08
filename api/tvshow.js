import { getEnv, sendJson, USER_AGENT } from './_lib/http.js'
import { sealStreamTarget } from './_lib/streamToken.js'

const UPSTREAM_BASE = 'https://api.tvshowapp.net'

function internalUrl(url, context) {
  const token = sealStreamTarget({ url, ...(context || {}) })
  return `/api/stream?source=tvshow&token=${encodeURIComponent(token)}`
}

function hideStreamUrls(value, context) {
  if (Array.isArray(value)) return value.map((entry) => hideStreamUrls(entry, context))
  if (!value || typeof value !== 'object') return value

  const copy = {}
  for (const [key, entry] of Object.entries(value)) {
    const isManifest =
      typeof entry === 'string' &&
      /^https?:\/\//i.test(entry) &&
      /\.m3u8(?:\?|$)/i.test(entry)

    if ((key === 'hls_url' || key === 'embed_url' || key === 'url') && isManifest) {
      copy[key] = internalUrl(entry, context)
    } else {
      copy[key] = hideStreamUrls(entry, context)
    }
  }
  return copy
}

function buildContext(rest, lang) {
  const movie = rest.match(/^\/api\/v1\/movie\/(\d+)$/)
  if (movie) return { kind: 'movie', id: movie[1], lang }

  const episode = rest.match(/^\/api\/v1\/tv\/(\d+)\/s(\d+)\/e(\d+)$/)
  if (episode) {
    return { kind: 'episode', id: episode[1], season: episode[2], episode: episode[3], lang }
  }

  const show = rest.match(/^\/api\/v1\/tv\/(\d+)$/)
  if (show) return { kind: 'show', id: show[1], lang }
  return null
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
    getEnv('VITE_TVSHOW_API_KEY') ||
    String(req.headers['x-tvshow-key'] || '').trim()

  if (!key) {
    return sendJson(res, 401, {
      error: 'Falta TVSHOW_API_KEY en las variables de entorno del servidor.',
      code: 'tvshow_key_missing',
    })
  }

  const query = url.searchParams.toString()
  const target = `${UPSTREAM_BASE}${rest}${query ? `?${query}` : ''}`
  const context = buildContext(rest, url.searchParams.get('lang') || '')

  try {
    const upstream = await fetch(target, {
      headers: {
        accept: 'application/json',
        'x-api-key': key,
        'user-agent': USER_AGENT,
      },
      signal: AbortSignal.timeout(15000),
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

    return sendJson(res, 200, hideStreamUrls(data, context))
  } catch (error) {
    return sendJson(res, 502, {
      error: error.message || 'No se pudo consultar API-TVSHOW.',
      code: 'tvshow_upstream_error',
    })
  }
}
