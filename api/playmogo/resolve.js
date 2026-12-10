import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { PLAYMOGO_USER_AGENT, sendJson } from '../_lib/http.js'
import { sealStreamTarget } from '../_lib/streamToken.js'

const execFileAsync = promisify(execFile)

const PLAYMOGO_HOSTS = new Set([
  'playmogo.com',
  'my3cloud.com',
  'doodstream.com',
  'dood.to',
  'dood.li',
  'dood.ws',
  'dood.pm',
  'dood.wf',
  'dood.re',
  'd000d.com',
  'dsvplay.com',
  'dood.la',
  'dood.watch',
  'doodstream.co',
  'dood.yt',
  'dood.sh',
  'dooood.com',
  'ds2play.com',
  'vide0.net',
  'myvidplay.com',
])

const CACHE_TTL_MS = 2 * 60 * 1000
const cache = new Map()

function randomChars(length) {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789'
  let result = ''
  for (let i = 0; i < length; i += 1) {
    result += alphabet[Math.floor(Math.random() * alphabet.length)]
  }
  return result
}

function isAllowedHost(host) {
  if (PLAYMOGO_HOSTS.has(host)) return true
  // Permite localhost solo para pruebas locales controladas.
  if (host === '127.0.0.1' || host === 'localhost') return true
  return false
}

function normalizeEmbedUrl(raw) {
  const embed = new URL(raw)
  const host = embed.hostname.toLowerCase().replace(/^www\./, '')
  if (!isAllowedHost(host)) {
    const err = new Error('Dominio de DoodStream no permitido.')
    err.code = 'playmogo_bad_host'
    throw err
  }

  const code = embed.pathname.match(/^\/[ed]\/([A-Za-z0-9_-]+)\/?$/)?.[1]
  if (!code) {
    const err = new Error('Código de video no válido.')
    err.code = 'playmogo_bad_code'
    throw err
  }

  const origin = `${embed.protocol}//${embed.host}`
  return { host, code, origin, embedUrl: `${origin}/e/${code}` }
}

async function fetchTextWithCurl(target, headers) {
  const cmd = process.platform === 'win32' ? 'curl.exe' : 'curl'
  const args = ['-sS', '-L', '--max-time', '15']
  for (const [key, value] of Object.entries(headers || {})) {
    args.push('-H', `${key}: ${value}`)
  }
  args.push(target)
  const { stdout } = await execFileAsync(cmd, args, {
    encoding: 'utf8',
    maxBuffer: 10 * 1024 * 1024,
    windowsHide: true,
    timeout: 20000,
  })
  return String(stdout || '')
}

async function fetchTextWithFetch(target, headers) {
  const response = await fetch(target, {
    headers,
    redirect: 'follow',
    signal: AbortSignal.timeout(15000),
  })
  if (!response.ok) {
    throw new Error(`HTTP ${response.status} al consultar ${new URL(target).hostname}`)
  }
  return response.text()
}

async function fetchText(target, headers) {
  try {
    return await fetchTextWithCurl(target, headers)
  } catch {
    return await fetchTextWithFetch(target, headers)
  }
}

async function resolveFromOrigin(origin, code, { useFetchOnly = false } = {}) {
  const embedUrl = `${origin}/e/${code}`
  const reader = useFetchOnly ? fetchTextWithFetch : fetchText

  const html = await reader(embedUrl, {
    'User-Agent': PLAYMOGO_USER_AGENT,
    Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
    'Accept-Language': 'es-ES,es;q=0.9,en;q=0.8',
  })

  const passMatch = html.match(/\/pass_md5\/([^'"\s<>]+)/)
  if (!passMatch) throw new Error('No se encontró /pass_md5/ en el embed')

  const passPath = `/pass_md5/${passMatch[1]}`
  const token = passMatch[1].split('/').pop()
  if (!token) throw new Error('No se pudo extraer token de /pass_md5/')

  const base = (await reader(`${origin}${passPath}`, {
    'User-Agent': PLAYMOGO_USER_AGENT,
    Referer: embedUrl,
    'X-Requested-With': 'XMLHttpRequest',
    Accept: '*/*',
  })).trim()

  if (!/^https?:\/\//i.test(base)) throw new Error('Respuesta inválida de /pass_md5/')

  const streamUrl = `${base}${randomChars(10)}?token=${token}&expiry=${Date.now()}`
  return {
    url: streamUrl,
    type: 'mp4',
    code,
    embedUrl,
    headers: {
      Referer: `${origin}/`,
      'User-Agent': PLAYMOGO_USER_AGENT,
    },
  }
}

export async function resolvePlaymogoMp4(embedUrl, { forceFresh = false } = {}) {
  const { host, code, origin, embedUrl: normalized } = normalizeEmbedUrl(embedUrl)
  const cacheKey = normalized
  const cached = cache.get(cacheKey)
  if (!forceFresh && cached && cached.exp > Date.now()) return cached.value

  let value
  if (host === 'my3cloud.com') {
    value = await resolveFromOrigin(origin, code, { useFetchOnly: true })
  } else {
    try {
      value = await resolveFromOrigin(origin, code)
    } catch (primaryError) {
      // Espejo verificado sin desafío TLS de Cloudflare para DoodStream/Playmogo.
      try {
        value = await resolveFromOrigin('https://my3cloud.com', code, { useFetchOnly: true })
      } catch {
        throw primaryError
      }
    }
  }

  cache.set(cacheKey, { exp: Date.now() + CACHE_TTL_MS, value })
  return value
}

export default async function handler(req, res) {
  if (req.method !== 'GET') {
    return sendJson(res, 405, { error: 'Método no permitido.', code: 'method_not_allowed' })
  }

  const url = new URL(req.url || '/', 'http://localhost')
  const raw = url.searchParams.get('url') || ''

  let embedUrl
  try {
    embedUrl = normalizeEmbedUrl(raw).embedUrl
  } catch (error) {
    const code = error?.code || 'playmogo_bad_url'
    const status = code === 'playmogo_bad_host' || code === 'playmogo_bad_code' ? 400 : 400
    return sendJson(res, status, { error: error.message || 'URL de DoodStream no válida.', code })
  }

  try {
    const resolved = await resolvePlaymogoMp4(embedUrl)
    const streamToken = sealStreamTarget({
      url: resolved.url,
      headers: resolved.headers,
      embedUrl,
      provider: 'playmogo',
    })

    return sendJson(res, 200, {
      url: `/api/stream?source=playmogo&token=${encodeURIComponent(streamToken)}`,
      type: 'mp4',
    })
  } catch (error) {
    return sendJson(res, 502, {
      error: error.message || 'No se pudo resolver DoodStream.',
      code: 'playmogo_resolve_error',
    })
  }
}
