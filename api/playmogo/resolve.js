import { PLAYMOGO_USER_AGENT, sendJson } from '../_lib/http.js'
import { sealStreamTarget } from '../_lib/streamToken.js'

const PLAYMOGO_HOSTS = new Set([
  'playmogo.com',
  'doodstream.com',
  'dood.to',
  'dood.li',
  'dood.ws',
  'dood.pm',
  'dood.wf',
  'dood.re',
  'd000d.com',
])

function randomChars(length) {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789'
  let result = ''
  for (let i = 0; i < length; i += 1) {
    result += alphabet[Math.floor(Math.random() * alphabet.length)]
  }
  return result
}

async function fetchText(target, headers) {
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

export default async function handler(req, res) {
  if (req.method !== 'GET') {
    return sendJson(res, 405, { error: 'Método no permitido.', code: 'method_not_allowed' })
  }

  const url = new URL(req.url || '/', 'http://localhost')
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

    const base = (
      await fetchText(`${origin}${passPath}`, {
        'User-Agent': PLAYMOGO_USER_AGENT,
        Referer: embedUrl,
        'X-Requested-With': 'XMLHttpRequest',
        Accept: '*/*',
      })
    ).trim()

    if (!/^https?:\/\//i.test(base)) throw new Error('Respuesta inválida de /pass_md5/')

    const streamUrl = `${base}${randomChars(10)}?token=${token}&expiry=${Date.now()}`
    const streamToken = sealStreamTarget({
      url: streamUrl,
      headers: {
        Referer: `${origin}/`,
        'User-Agent': PLAYMOGO_USER_AGENT,
      },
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
