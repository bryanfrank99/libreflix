import { readJsonBody, sendJson, USER_AGENT } from './_lib/http.js'
import { sealStreamTarget } from './_lib/streamToken.js'

async function resolveVidara({ fileCode, embedUrl }) {
  const origins = []
  if (embedUrl) {
    try {
      const parsed = new URL(embedUrl, 'https://vidara.to')
      if (['http:', 'https:'].includes(parsed.protocol)) origins.push(parsed.origin)
    } catch {
      /* ignore */
    }
  }
  origins.push('https://vidara.to', 'https://goqbiqgfas.com', 'https://oisauh.com')

  const attempts = []
  for (const origin of [...new Set(origins)]) {
    for (const codecs of [['h265', 'av1'], ['av1'], []]) attempts.push({ origin, codecs })
  }

  for (const attempt of attempts) {
    try {
      const response = await fetch(`${attempt.origin}/api/stream`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          accept: 'application/json',
          origin: attempt.origin,
          referer: `${attempt.origin}/e/${fileCode}`,
          'user-agent': USER_AGENT,
        },
        body: JSON.stringify({ filecode: fileCode, device: 'web', codecs: attempt.codecs }),
        signal: AbortSignal.timeout(12000),
      })
      if (!response.ok) continue

      const data = await response.json()
      if (!data?.streaming_url) continue

      const headers = {
        Origin: attempt.origin,
        Referer: `${attempt.origin}/`,
        'User-Agent': USER_AGENT,
      }
      const token = sealStreamTarget({ url: data.streaming_url, headers })

      return {
        url: `/api/stream?source=tvshow&token=${encodeURIComponent(token)}`,
        type: 'hls',
        name: 'Vidara',
        headers: {},
      }
    } catch {
      /* prueba el siguiente origen */
    }
  }

  throw new Error('Vidara no devolvió una URL HLS disponible para este archivo.')
}

export default async function handler(req, res) {
  if (!['GET', 'POST'].includes(req.method)) {
    return sendJson(res, 405, { error: 'Método no permitido.', code: 'method_not_allowed' })
  }

  const url = new URL(req.url || '/', 'http://localhost')
  let input = {}
  try {
    if (req.method === 'POST') {
      input = await readJsonBody(req)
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

    return sendJson(res, 400, { error: 'Servidor no soportado.', code: 'unsupported_host' })
  } catch (error) {
    return sendJson(res, 502, {
      error: error.message || 'No se pudo resolver la fuente.',
      code: 'resolve_failed',
    })
  }
}
