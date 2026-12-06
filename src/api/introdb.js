/**
 * TheIntroDB: timestamps de intro, resumen, créditos y adelanto.
 * Se consulta por /api/intro (proxy local a https://api.theintrodb.org/v4)
 * para no depender de CORS ni mezclar credenciales en el navegador.
 */

const CACHE_TTL = 30 * 60 * 1000
const SEGMENT_TYPES = ['intro', 'recap', 'preview', 'credits']
const cache = new Map()

function normalizeSegment(raw) {
  const start = Number(raw?.start_ms)
  const end = Number(raw?.end_ms)
  // Algunas entradas llegan como 0-0; no son un segmento reproducible.
  if (raw?.end_ms != null && !(end > 0)) return null

  const normalized = {
    start: Number.isFinite(start) && start >= 0 ? start / 1000 : 0,
    end: Number.isFinite(end) && end > 0 ? end / 1000 : null,
  }
  if (normalized.end != null && normalized.end <= normalized.start) return null
  return normalized
}

export async function fetchIntroSegments({ tmdbId, season, episode, duration }) {
  if (!tmdbId) return null

  const params = new URLSearchParams({ tmdb_id: String(tmdbId) })
  if (season != null && episode != null) {
    params.set('season', String(season))
    params.set('episode', String(episode))
  }
  if (Number.isFinite(duration) && duration > 0) {
    params.set('duration_ms', String(Math.round(duration * 1000)))
  }

  const key = params.toString()
  const cached = cache.get(key)
  if (cached && Date.now() - cached.at < CACHE_TTL) return cached.value

  let response
  try {
    response = await fetch(`/api/intro/media?${key}`, { headers: { accept: 'application/json' } })
  } catch {
    return null
  }

  if (response.status === 404) {
    cache.set(key, { at: Date.now(), value: null })
    return null
  }
  if (!response.ok) return null

  let data
  try {
    data = await response.json()
  } catch {
    return null
  }

  const value = {}
  for (const type of SEGMENT_TYPES) {
    value[type] = Array.isArray(data[type])
      ? data[type].map(normalizeSegment).filter(Boolean)
      : []
  }

  cache.set(key, { at: Date.now(), value })
  return value
}

/** Devuelve el segmento activo en un instante dado (en segundos). */
export function activeSegment(segments, time) {
  if (!segments || !Number.isFinite(time)) return null
  for (const type of SEGMENT_TYPES) {
    const segment = segments[type]?.find((entry) =>
      time >= entry.start && (entry.end == null || time < entry.end),
    )
    if (segment) return { type, ...segment }
  }
  return null
}
