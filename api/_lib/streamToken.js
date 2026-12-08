import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto'

const DEFAULT_TTL_MS = 6 * 60 * 60 * 1000
const EPHEMERAL_FALLBACK = randomBytes(32).toString('hex')

function deriveKey() {
  const secret =
    process.env.STREAM_TOKEN_SECRET ||
    process.env.TVSHOW_API_KEY ||
    process.env.VITE_TVSHOW_API_KEY ||
    process.env.TMDB_TOKEN ||
    process.env.VITE_TMDB_TOKEN ||
    EPHEMERAL_FALLBACK

  return createHash('sha256').update(String(secret)).digest()
}

/**
 * Cifra una URL de stream y metadatos opcionales en un token stateless
 * (AES-256-GCM) válido en cualquier instancia serverless sin estado en memoria.
 */
export function sealStreamTarget(payload, ttlMs = DEFAULT_TTL_MS) {
  const data = typeof payload === 'string' ? { url: payload } : payload
  const body = JSON.stringify({
    url: data.url,
    headers: data.headers || null,
    embedUrl: data.embedUrl || null,
    provider: data.provider || null,
    kind: data.kind || null,
    id: data.id != null ? String(data.id) : null,
    season: data.season != null ? Number(data.season) : null,
    episode: data.episode != null ? Number(data.episode) : null,
    lang: data.lang || null,
    exp: Date.now() + ttlMs,
  })

  const iv = randomBytes(12)
  const cipher = createCipheriv('aes-256-gcm', deriveKey(), iv)
  const encrypted = Buffer.concat([cipher.update(body, 'utf8'), cipher.final()])
  const tag = cipher.getAuthTag()

  return Buffer.concat([iv, tag, encrypted]).toString('base64url')
}

export function unsealStreamTarget(token) {
  if (!token || typeof token !== 'string') return null
  try {
    const raw = Buffer.from(token, 'base64url')
    if (raw.length < 29) return null

    const iv = raw.subarray(0, 12)
    const tag = raw.subarray(12, 28)
    const encrypted = raw.subarray(28)

    const decipher = createDecipheriv('aes-256-gcm', deriveKey(), iv)
    decipher.setAuthTag(tag)
    const json = Buffer.concat([decipher.update(encrypted), decipher.final()]).toString('utf8')
    const parsed = JSON.parse(json)

    if (!parsed?.url || (parsed.exp && Date.now() > parsed.exp)) return null
    return parsed
  } catch {
    return null
  }
}
