import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'

const execFileAsync = promisify(execFile)

const DEFAULT_DB_PATH = 'C:/Users/Administrator/Desktop/vod-uploader/data/vod_index.sqlite'
const DEFAULT_INDEX_URL = 'http://localhost:3456'
const USER_AGENT = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/122 Safari/537.36'
const PLAYMOGO_USER_AGENT = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/158.0.0.0 Safari/537.36'
const PLAYMOGO_HOSTS = new Set([
  'playmogo.com', 'doodstream.com', 'dood.to', 'dood.li', 'dood.ws',
  'dood.pm', 'dood.wf', 'dood.re', 'd000d.com',
])

function opaqueToken() {
  const uuid = globalThis.crypto?.randomUUID?.()
  return uuid ? uuid.replace(/-/g, '') : `${Date.now().toString(36)}${Math.random().toString(36).slice(2)}`
}

function isV4Token(token) {
  return Boolean(token && (token.startsWith('eyJ') || token.length > 40))
}

function sendJson(res, status, data) {
  const body = JSON.stringify(data)
  res.statusCode = status
  res.setHeader('content-type', 'application/json; charset=utf-8')
  res.setHeader('cache-control', 'no-store')
  res.end(body)
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let body = ''
    req.on('data', (chunk) => {
      body += chunk
      if (body.length > 256 * 1024) reject(new Error('Cuerpo demasiado grande'))
    })
    req.on('end', () => resolve(body))
    req.on('error', reject)
  })
}

function createDoodResolver(dbPath) {
  let dbPromise = null

  async function openDb() {
    if (!dbPromise) {
      dbPromise = (async () => {
        const { DatabaseSync } = await import('node:sqlite')
        try {
          return new DatabaseSync(dbPath, { readOnly: true })
        } catch {
          return new DatabaseSync(dbPath)
        }
      })().catch((error) => {
        dbPromise = null
        throw error
      })
    }
    return dbPromise
  }

  function directUrlOf(row) {
    if (!row?.direct_url) return null

    const extension = String(row.container_extension || 'mp4').toLowerCase()
    if (extension.includes('m3u8') || /\.m3u8(?:\?|$)/i.test(row.direct_url)) return null

    try {
      const url = new URL(row.direct_url)
      const parts = url.pathname.split('/').filter(Boolean)
      if (!parts.length) return null

      if (row.episode_id && parts[0] === 'series') {
        parts[parts.length - 1] = String(row.episode_id)
      }

      const last = parts[parts.length - 1]
      if (!/\.[a-z0-9]+$/i.test(last)) {
        parts[parts.length - 1] = `${last}.${extension}`
      }

      url.pathname = `/${parts.join('/')}`
      return url.toString()
    } catch {
      return null
    }
  }

  return async function getDoodSource(fileCode) {
    let db
    try {
      db = await openDb()
    } catch (error) {
      throw new Error(`No se pudo abrir el índice local de videos: ${error.message}`)
    }

    const row = db.prepare(`
      SELECT u.file_code, u.media_type, u.season, u.episode, u.episode_id,
             vs.direct_url, vs.container_extension
      FROM uploads u
      LEFT JOIN vod_sources vs ON vs.id = u.vod_source_id
      WHERE u.file_code = ? AND u.status = 'ready'
      LIMIT 1
    `).get(fileCode)

    const url = directUrlOf(row)
    if (!url) return null

    return {
      url,
      type: 'mp4',
      name: 'DoodStream',
      headers: {
        Referer: 'https://dood.to/',
        'User-Agent': USER_AGENT,
      },
    }
  }
}

async function resolveVidara({ fileCode, embedUrl }) {
  const origins = []
  if (embedUrl) {
    try {
      const parsed = new URL(embedUrl, 'https://vidara.to')
      if (['http:', 'https:'].includes(parsed.protocol)) origins.push(parsed.origin)
    } catch { /* ignore */ }
  }
  origins.push('https://vidara.to', 'https://oisauh.com')

  const attempts = []
  for (const origin of [...new Set(origins)]) {
    for (const codecs of [[], ['av1']]) attempts.push({ origin, codecs })
  }

  for (const attempt of attempts) {
    try {
      const response = await fetch(`${attempt.origin}/api/stream`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          accept: 'application/json',
          origin: attempt.origin,
          referer: `${attempt.origin}/`,
          'user-agent': USER_AGENT,
        },
        body: JSON.stringify({ filecode: fileCode, device: 'web', codecs: attempt.codecs }),
        signal: AbortSignal.timeout(12000),
      })
      if (!response.ok) continue

      const data = await response.json()
      if (!data?.streaming_url) continue

      return {
        url: data.streaming_url,
        type: 'hls',
        name: 'Vidara',
        headers: {
          Referer: `${attempt.origin}/`,
          'User-Agent': USER_AGENT,
        },
      }
    } catch { /* prueba el siguiente origen */ }
  }

  throw new Error('Vidara no devolvió una URL HLS disponible para este archivo.')
}

function createResolverHandler(getDoodSource) {
  return async (req, res, next) => {
    const url = new URL(req.url || '/', 'http://localhost')
    if (url.pathname !== '/api/resolve') return next()

    if (!['GET', 'POST'].includes(req.method)) {
      res.statusCode = 405
      return res.end('Método no permitido')
    }

    let input = {}
    try {
      if (req.method === 'POST') {
        const raw = await readBody(req)
        input = raw ? JSON.parse(raw) : {}
      } else {
        input = Object.fromEntries(url.searchParams)
      }
    } catch {
      return sendJson(res, 400, { error: 'Petición inválida.', code: 'bad_request' })
    }

    const host = String(input.host || '').toLowerCase()
    const fileCode = String(input.fileCode || input.file_code || '').trim()

    if (!/^[A-Za-z0-9_-]{3,64}$/.test(fileCode)) {
      return sendJson(res, 400, { error: 'Código de archivo inválido.', code: 'bad_file_code' })
    }

    try {
      if (host === 'vidara') {
        return sendJson(res, 200, await resolveVidara({ fileCode, embedUrl: input.embedUrl }))
      }

      if (host === 'doodstream' || host === 'dood') {
        const source = await getDoodSource(fileCode)
        if (!source) {
          return sendJson(res, 404, {
            error: 'Este archivo de DoodStream no tiene una fuente local disponible.',
            code: 'dood_unavailable',
          })
        }
        return sendJson(res, 200, {
          ...source,
          url: `/api/stream?source=dood&file_code=${encodeURIComponent(fileCode)}`,
        })
      }

      return sendJson(res, 400, { error: 'Servidor no soportado.', code: 'unsupported_host' })
    } catch (error) {
      return sendJson(res, 502, { error: error.message || 'No se pudo resolver la fuente.', code: 'resolve_failed' })
    }
  }
}

function streamBridge(getDoodSource, streamUrls = new Map()) {
  return async (req, res, next) => {
    if (!req.url || !req.url.startsWith('/api/stream')) return next()

    const params = new URL(req.url, 'http://localhost').searchParams
    const sourceParam = params.get('source')
    const isDood = sourceParam === 'dood' || sourceParam === 'doodstream'
    const isTvshow = sourceParam === 'tvshow'
    const isPlaymogo = sourceParam === 'playmogo'

    let target = params.get('url')
    let storedHeaders = null

    if ((isTvshow || isPlaymogo) && !target) {
      const token = params.get('token') || ''
      const entry = streamUrls.get(token)
      if (!entry) {
        res.statusCode = 404
        return res.end('Stream no disponible')
      }
      target = typeof entry === 'string' ? entry : entry.url
      storedHeaders = typeof entry === 'string' ? null : entry.headers || null
    }

    if (isDood && !target) {
      const fileCode = params.get('file_code') || ''
      if (!/^[A-Za-z0-9_-]{3,64}$/.test(fileCode)) {
        res.statusCode = 400
        return res.end('Código de archivo inválido')
      }
      try {
        const source = await getDoodSource(fileCode)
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

    const toBridge = (uri, base, sourceParams) => {
      if (!uri || uri.startsWith('data:') || uri.startsWith('blob:')) return uri
      let absolute
      try {
        absolute = new URL(uri, base).toString()
      } catch {
        return uri
      }
      try {
        if (new URL(absolute).pathname === '/api/stream') return absolute
      } catch { /* ignore */ }

      if (isTvshow) {
        const token = opaqueToken()
        streamUrls.set(token, absolute)
        if (streamUrls.size > 10000) streamUrls.delete(streamUrls.keys().next().value)
        return `/api/stream?source=tvshow&token=${token}`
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
            return line.replace(/URI="([^"]+)"/g, (_, uri) => `URI="${toBridge(uri, base, params)}"`)
          }
          return toBridge(trimmed, base, params)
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

function createPlaymogoHandler(streamUrls) {
  async function fetchText(target, headers) {
    const args = ['-sS', '-L', '--max-time', '15']
    for (const [key, value] of Object.entries(headers)) args.push('-H', `${key}: ${value}`)
    args.push(target)

    const { stdout } = await execFileAsync(
      process.platform === 'win32' ? 'curl.exe' : 'curl',
      args,
      { encoding: 'utf8', maxBuffer: 10 * 1024 * 1024, windowsHide: true },
    )
    return stdout
  }

  function randomChars(length) {
    const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789'
    let result = ''
    for (let i = 0; i < length; i += 1) {
      result += alphabet[Math.floor(Math.random() * alphabet.length)]
    }
    return result
  }

  return async (req, res, next) => {
    if (!req.url || !req.url.startsWith('/api/playmogo/')) return next()

    const url = new URL(req.url, 'http://localhost')
    if (url.pathname !== '/api/playmogo/resolve') {
      return sendJson(res, 404, { error: 'Endpoint no encontrado.', code: 'playmogo_not_found' })
    }

    const raw = url.searchParams.get('url') || ''
    let embed
    try {
      embed = new URL(raw)
    } catch {
      return sendJson(res, 400, { error: 'URL de DoodStream no válida.', code: 'playmogo_bad_url' })
    }

    const host = embed.hostname.toLowerCase().replace(/^www\./, '')
    if (!PLAYMOGO_HOSTS.has(host)) {
      return sendJson(res, 400, { error: 'Dominio de DoodStream no permitido.', code: 'playmogo_bad_host' })
    }

    const code = embed.pathname.match(/^\/[ed]\/([A-Za-z0-9]+)\/?$/)?.[1]
    if (!code) {
      return sendJson(res, 400, { error: 'Código de video no válido.', code: 'playmogo_bad_code' })
    }

    const origin = `${embed.protocol}//${embed.host}`
    const embedUrl = `${origin}/e/${code}`

    try {
      const html = await fetchText(embedUrl, {
        'User-Agent': PLAYMOGO_USER_AGENT,
        Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        'Accept-Language': 'es-ES,es;q=0.9,en;q=0.8',
      })

      const passPath = html.match(/\/pass_md5\/([^'"\s<>]+)/)?.[0]
      if (!passPath) throw new Error('No se encontró /pass_md5/ en el embed')
      const token = passPath.split('/').pop()

      const base = (await fetchText(`${origin}${passPath}`, {
        'User-Agent': PLAYMOGO_USER_AGENT,
        Referer: embedUrl,
        'X-Requested-With': 'XMLHttpRequest',
        Accept: '*/*',
      })).trim()

      if (!/^https?:\/\//i.test(base)) throw new Error('Respuesta inválida de /pass_md5/')

      const streamUrl = `${base}${randomChars(10)}?token=${token}&expiry=${Date.now()}`
      const streamToken = opaqueToken()
      streamUrls.set(streamToken, {
        url: streamUrl,
        headers: {
          Referer: `${origin}/`,
          'User-Agent': PLAYMOGO_USER_AGENT,
        },
      })
      if (streamUrls.size > 10000) streamUrls.delete(streamUrls.keys().next().value)

      return sendJson(res, 200, {
        url: `/api/stream?source=playmogo&token=${streamToken}`,
        type: 'mp4',
      })
    } catch (error) {
      return sendJson(res, 502, {
        error: error.message || 'No se pudo resolver DoodStream.',
        code: 'playmogo_resolve_error',
      })
    }
  }
}

function createTvshowHandler(env, streamUrls = new Map()) {
  const upstreamBase = 'https://api.tvshowapp.net'
  const fallbackKey = process.env.TVSHOW_API_KEY || env.TVSHOW_API_KEY
    || process.env.VITE_TVSHOW_API_KEY || env.VITE_TVSHOW_API_KEY || ''

  function internalUrl(url) {
    const token = opaqueToken()
    streamUrls.set(token, url)
    if (streamUrls.size > 10000) streamUrls.delete(streamUrls.keys().next().value)
    return `/api/stream?source=tvshow&token=${token}`
  }

  function hideStreamUrls(value) {
    if (Array.isArray(value)) return value.map(hideStreamUrls)
    if (!value || typeof value !== 'object') return value

    const copy = {}
    for (const [key, entry] of Object.entries(value)) {
      const isManifest = typeof entry === 'string'
        && /^https?:\/\//i.test(entry)
        && /\.m3u8(?:\?|$)/i.test(entry)
      if ((key === 'hls_url' || key === 'embed_url' || key === 'url') && isManifest) {
        copy[key] = internalUrl(entry)
      } else {
        copy[key] = hideStreamUrls(entry)
      }
    }
    return copy
  }

  return async (req, res, next) => {
    const url = new URL(req.url || '/', 'http://localhost')
    if (!url.pathname.startsWith('/api/tvshow/')) return next()

    const rest = url.pathname.slice('/api/tvshow'.length)
    if (!/^\/api\/v1\/(movie|tv)\/\d+(?:\/s\d+\/e\d+)?$/.test(rest)) {
      return sendJson(res, 400, { error: 'Endpoint de API-TVSHOW no válido.', code: 'tvshow_bad_path' })
    }

    const key = String(req.headers['x-tvshow-key'] || fallbackKey).trim()
    if (!key) {
      return sendJson(res, 401, { error: 'Falta la API key de API-TVSHOW.', code: 'tvshow_key_missing' })
    }

    try {
      const upstream = await fetch(`${upstreamBase}${rest}${url.search}`, {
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

      return sendJson(res, 200, hideStreamUrls(data))
    } catch (error) {
      return sendJson(res, 502, { error: error.message || 'No se pudo consultar API-TVSHOW.', code: 'tvshow_upstream_error' })
    }
  }
}

function libreflixLocalApi(env) {
  const dbPath = process.env.VOD_DB_PATH || env.VOD_DB_PATH || DEFAULT_DB_PATH
  const getDoodSource = createDoodResolver(dbPath)
  const resolver = createResolverHandler(getDoodSource)
  const streamUrls = new Map()
  const stream = streamBridge(getDoodSource, streamUrls)
  const tvshow = createTvshowHandler(env, streamUrls)
  const playmogo = createPlaymogoHandler(streamUrls)

  const apply = (server) => {
    server.middlewares.use(playmogo)
    server.middlewares.use(tvshow)
    server.middlewares.use(resolver)
    server.middlewares.use(stream)
  }

  return {
    name: 'libreflix-local-api',
    configureServer: apply,
    configurePreviewServer: apply,
  }
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '')
  const indexTarget = process.env.VOD_INDEX_URL || env.VOD_INDEX_URL || DEFAULT_INDEX_URL

  const apiProxies = {
    '/api/index': {
      target: indexTarget,
      changeOrigin: true,
    },
    '/api/intro': {
      target: 'https://api.theintrodb.org',
      changeOrigin: true,
      rewrite: (path) => path.replace(/^\/api\/intro/, '/v4'),
    },
    '/api/tmdb': {
      target: 'https://api.themoviedb.org',
      changeOrigin: true,
      rewrite: (path) => path.replace(/^\/api\/tmdb/, ''),
      configure(proxy) {
        proxy.on('proxyReq', (proxyReq, req) => {
          const token = req.headers['x-tmdb-token']
          if (!token) return

          proxyReq.removeHeader('x-tmdb-token')
          if (isV4Token(token)) {
            proxyReq.setHeader('Authorization', `Bearer ${token}`)
            return
          }

          const url = new URL(proxyReq.path, 'https://api.themoviedb.org')
          url.searchParams.set('api_key', token)
          proxyReq.path = `${url.pathname}${url.search}`
        })
      },
    },
  }

  return {
    plugins: [react(), libreflixLocalApi(env)],
    server: { proxy: apiProxies },
    preview: { proxy: apiProxies },
  }
})
