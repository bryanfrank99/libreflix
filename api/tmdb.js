import { getEnv, sendJson, USER_AGENT } from './_lib/http.js'

function isV4Token(token) {
  return Boolean(token && (token.startsWith('eyJ') || token.length > 40))
}

export default async function handler(req, res) {
  if (req.method !== 'GET') {
    return sendJson(res, 405, { error: 'Método no permitido.', code: 'method_not_allowed' })
  }

  const url = new URL(req.url || '/', 'http://localhost')
  const rewrittenPath = url.searchParams.get('__path')
  url.searchParams.delete('__path')

  const upstreamPath = rewrittenPath != null
    ? `/${String(rewrittenPath).replace(/^\/+/, '')}`
    : (url.pathname.replace(/^\/api\/tmdb/, '') || '/')

  if (!/^\/[34]\//.test(upstreamPath)) {
    return sendJson(res, 400, { error: 'Endpoint de TMDB no válido.', code: 'tmdb_bad_path' })
  }

  const token =
    getEnv('TMDB_TOKEN') ||
    getEnv('VITE_TMDB_TOKEN') ||
    String(req.headers['x-tmdb-token'] || '').trim()

  if (!token) {
    return sendJson(res, 401, {
      error: 'Falta TMDB_TOKEN en las variables de entorno del servidor.',
      code: 'tmdb_missing',
    })
  }

  const target = new URL(`https://api.themoviedb.org${upstreamPath}`)
  url.searchParams.forEach((value, key) => target.searchParams.set(key, value))

  const headers = {
    accept: 'application/json',
    'user-agent': USER_AGENT,
  }

  if (isV4Token(token)) {
    headers.Authorization = `Bearer ${token}`
  } else {
    target.searchParams.set('api_key', token)
  }

  try {
    const upstream = await fetch(target, {
      headers,
      signal: AbortSignal.timeout(15000),
    })
    const body = await upstream.text()
    res.statusCode = upstream.status
    res.setHeader('content-type', upstream.headers.get('content-type') || 'application/json; charset=utf-8')
    res.setHeader('cache-control', upstream.ok ? 'public, s-maxage=300, stale-while-revalidate=600' : 'no-store')
    return res.end(body)
  } catch (error) {
    return sendJson(res, 502, {
      error: error.message || 'No se pudo consultar TMDB.',
      code: 'tmdb_upstream_error',
    })
  }
}
