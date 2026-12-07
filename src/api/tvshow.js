import { loadSettings, SETTINGS_EVENT } from '../config'
import { resolveDoodEmbed } from './doodstream'
import { mediaType } from './tmdb'

/**
 * API-TVSHOW: fuente HLS opcional por TMDB ID.
 * El proxy /api/tvshow añade la clave del .env como x-api-key; el navegador
 * solo envía el TMDB ID y el idioma, nunca la clave ni URLs firmadas.
 */
let disabled = false
let disabledUntil = 0

if (typeof window !== 'undefined') {
  window.addEventListener(SETTINGS_EVENT, () => {
    disabled = false
    disabledUntil = 0
  })
}

function languageParam(language) {
  if (language?.startsWith('es')) return 'es'
  if (language?.startsWith('pt')) return 'pt'
  if (language?.startsWith('en')) return 'en'
  return 'es'
}

function isPlayableHls(url) {
  if (typeof url !== 'string') return false
  return /\.m3u8(?:\?|$)/i.test(url) || /^\/api\/stream\?source=tvshow&token=/.test(url)
}

function hlsUrlOf(server) {
  const candidates = [
    server?.hls_url,
    ...(server?.streams || []).map((stream) => stream?.url),
    server?.embed_url,
  ]
  return candidates.find(isPlayableHls) || null
}

function withTimeout(promise, ms) {
  return Promise.race([
    promise,
    new Promise((resolve) => setTimeout(() => resolve(null), ms)),
  ])
}

function isDoodEmbed(url) {
  return typeof url === 'string'
    && /^https?:\/\//i.test(url)
    && /\/[ed]\/[A-Za-z0-9]+/.test(url)
}

function providerLabelOf(server) {
  const haystack = [
    server?.key, server?.name, server?.server, server?.label,
    server?.embed_url, server?.hls_url, server?.url,
  ].filter(Boolean).join(' ').toLowerCase()

  if (haystack.includes('seekee')) return 'Seekee'
  if (haystack.includes('vidara')) return 'Vidara'
  if (/dood|playmogo|d000d/.test(haystack)) return 'DoodStream'
  // El servidor HLS genérico de API-TVSHOW es el proveedor Seekee.
  if (String(server?.key || '').toLowerCase() === 'hls_server') return 'Seekee'
  return 'API-TVSHOW'
}

function hlsSourcesOf(server) {
  const audioLangs = server.audio_langs || (server.lang ? [server.lang] : [])
  const audio = audioLangs.join('/').toUpperCase() || server.lang?.toUpperCase() || 'ALL'
  const provider = providerLabelOf(server)
  const fallbackQuality = server.quality_tag || 'HLS'
  const sources = []
  const seen = new Set()

  const add = (url, quality) => {
    if (!isPlayableHls(url) || seen.has(url)) return
    seen.add(url)
    sources.push({
      url,
      type: 'hls',
      name: provider,
      server: provider,
      quality: quality || fallbackQuality,
      audio,
      headers: {},
      host: 'tvshow',
    })
  }

  // El máster incluye todas las calidades; si falta, usamos cada variante.
  if (server?.hls_url && isPlayableHls(server.hls_url)) {
    const best = server.streams?.find((stream) => stream?.quality)?.quality
    add(server.hls_url, best || fallbackQuality)
  } else {
    for (const stream of server?.streams || []) add(stream?.url, stream?.quality)
  }

  if (!sources.length) {
    for (const stream of server?.streams || []) add(stream?.url, stream?.quality)
  }

  return sources
}

export async function resolveTvshowSources(item, season, episode) {
  if (!item?.id) return []
  if (disabled && Date.now() < disabledUntil) return []
  if (disabled) disabled = false

  const settings = loadSettings()
  const lang = languageParam(settings.language)
  const id = encodeURIComponent(String(item.id))
  const type = mediaType(item)
  const path = type === 'tv'
    ? season != null && episode != null
      ? `/api/tvshow/api/v1/tv/${id}/s${Number(season)}/e${Number(episode)}?lang=${lang}`
      : `/api/tvshow/api/v1/tv/${id}?lang=${lang}`
    : type === 'movie'
      ? `/api/tvshow/api/v1/movie/${id}?lang=${lang}`
      : null

  if (!path) return []

  let response
  try {
    response = await fetch(path, { headers: { accept: 'application/json' } })
  } catch {
    return []
  }

  if ([401, 403, 404, 410, 429].includes(response.status)) {
    if ([401, 403].includes(response.status)) {
      disabled = true
      disabledUntil = Date.now() + 30000
    }
    return []
  }
  if (!response.ok) return []

  let data
  try {
    data = await response.json()
  } catch {
    return []
  }

  const servers = Object.entries(data?.servers || {}).map(([key, value]) => ({ key, ...value }))
  const sources = []

  // Primero HLS: es la reproducción adaptativa y evita depender de DoodStream.
  for (const server of servers) sources.push(...hlsSourcesOf(server))

  // API-TVSHOW también entrega embeds de DoodStream sin HLS. El resolver local
  // los convierte en MP4 directo sin dejar la URL firmada en el navegador.
  const embeds = servers.filter((server) => isDoodEmbed(server?.embed_url) || isDoodEmbed(server?.hls_url))
  const doodSources = await Promise.allSettled(embeds.map((server) => {
    const provider = providerLabelOf(server)
    // Nunca dejamos que un resolver lento bloquee la reproducción HLS.
    return withTimeout(resolveDoodEmbed(
      server.embed_url || server.hls_url,
      provider === 'API-TVSHOW' ? 'DoodStream' : provider,
    ), 8000)
  }))
  for (const result of doodSources) {
    if (result.status === 'fulfilled' && result.value) sources.push(result.value)
  }

  const seen = new Set()
  return sources.filter((source) => {
    if (!source?.url || seen.has(source.url)) return false
    seen.add(source.url)
    return true
  })
}

export async function resolveTvshowSource(item, season, episode) {
  const sources = await resolveTvshowSources(item, season, episode)
  return sources[0] || null
}
