import { loadSettings, SETTINGS_EVENT } from '../config'
import { resolveDoodEmbed } from './doodstream'
import { mediaType } from './tmdb'

/**
 * API-TVSHOW: fuente opcional por TMDB ID.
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

function isTvshowProxyUrl(url) {
  return typeof url === 'string' && /^\/api\/stream\?source=tvshow&token=/.test(url)
}

function isPlayableHls(url, format = '') {
  if (typeof url !== 'string') return false
  const fmt = String(format || '').toLowerCase()
  if (fmt === 'mp4') return false
  if (fmt === 'hls') return /\.m3u8(?:\?|$)/i.test(url) || isTvshowProxyUrl(url) || /^https?:\/\//i.test(url)
  return /\.m3u8(?:\?|$)/i.test(url) || isTvshowProxyUrl(url)
}

function isPlayableMp4(url, format = '') {
  if (typeof url !== 'string') return false
  const fmt = String(format || '').toLowerCase()
  if (fmt === 'hls') return false
  if (fmt === 'mp4') return isTvshowProxyUrl(url) || /^https?:\/\//i.test(url)
  return /\.mp4(?:\?|$)/i.test(url)
}

function withTimeout(promise, ms) {
  return Promise.race([
    promise,
    new Promise((resolve) => setTimeout(() => resolve(null), ms)),
  ])
}

function isVidaraEmbed(url) {
  if (typeof url !== 'string' || !/^https?:\/\//i.test(url)) return false
  try {
    const parsed = new URL(url)
    const host = parsed.hostname.toLowerCase()
    return /(?:^|\.)(?:vidara\.to|goqbiqgfas\.com|oisauh\.com)$/.test(host) && /^\/[evd]\/[A-Za-z0-9_-]+/.test(parsed.pathname)
  } catch {
    return false
  }
}

function isDoodEmbed(url) {
  if (typeof url !== 'string' || !/^https?:\/\//i.test(url) || isVidaraEmbed(url)) return false
  try {
    const parsed = new URL(url)
    const host = parsed.hostname.toLowerCase()
    if (!/dood|playmogo|my3cloud|d000d|ds2play|vide0|dsvplay|dooood|myvidplay/.test(host)) return false
    return /^\/[ed]\/[A-Za-z0-9_-]+/.test(parsed.pathname)
  } catch {
    return false
  }
}

async function resolveVidaraEmbed(embedUrl) {
  try {
    const parsed = new URL(embedUrl)
    const fileCode = parsed.pathname.match(/^\/[evd]\/([A-Za-z0-9_-]+)/)?.[1]
    if (!fileCode) return null

    const response = await fetch('/api/resolve', {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify({ host: 'vidara', fileCode, embedUrl }),
    })
    if (!response.ok) return null
    const data = await response.json().catch(() => null)
    if (!data?.url) return null

    return {
      url: data.url,
      type: data.type || 'hls',
      name: data.name || 'Vidara',
      server: data.name || 'Vidara',
      quality: 'HLS',
      audio: 'ORIG',
      headers: data.headers || {},
      host: 'vidara',
    }
  } catch {
    return null
  }
}

function providerLabelOf(server) {
  if (server?.provider) return String(server.provider)
  const haystack = [
    server?.key, server?.name, server?.server, server?.label,
    server?.embed_url, server?.hls_url, server?.url,
  ].filter(Boolean).join(' ').toLowerCase()

  if (haystack.includes('seekee')) return 'Seekee'
  if (haystack.includes('vcdn')) return 'VCDN'
  if (haystack.includes('speedflix')) return 'SpeedFlix'
  if (haystack.includes('r2cdn')) return 'R2CDN'
  if (haystack.includes('nixplay')) return 'Nixplay'
  if (haystack.includes('dbonline')) return 'DBOnline'
  if (haystack.includes('streamtape')) return 'Streamtape'
  if (haystack.includes('uqload')) return 'Uqload'
  if (haystack.includes('vidhold')) return 'Vidhold'
  if (/vidara|goqbiqgfas|oisauh/.test(haystack)) return 'Vidara'
  if (/dood|playmogo|my3cloud|d000d|ds2play|vide0|dsvplay/.test(haystack)) return 'DoodStream'
  // El servidor HLS genérico de API-TVSHOW es el proveedor Seekee.
  if (String(server?.key || '').toLowerCase() === 'hls_server') return 'Seekee'
  return server?.key ? String(server.key) : 'API-TVSHOW'
}

function hlsSourcesOf(server) {
  const audioLangs = server.audio_langs || server.langs || (server.lang ? [server.lang] : [])
  const audio = audioLangs.join('/').toUpperCase() || server.lang?.toUpperCase() || 'ALL'
  const provider = providerLabelOf(server)
  const fallbackQuality = server.quality || server.quality_tag || 'HLS'
  const serverFormat = String(server?.format || server?.type || '').toLowerCase()
  const sources = []
  const seen = new Set()

  const add = (url, quality, type = 'hls', formatHint = serverFormat) => {
    const valid = type === 'mp4' ? isPlayableMp4(url, formatHint) : isPlayableHls(url, formatHint)
    if (!valid || seen.has(url)) return
    seen.add(url)
    sources.push({
      url,
      type,
      name: provider,
      server: provider,
      quality: quality || (type === 'mp4' ? 'MP4' : fallbackQuality),
      audio,
      headers: {},
      host: 'tvshow',
    })
  }

  // El máster incluye todas las calidades; si falla, probamos variantes.
  for (const stream of server?.streams || []) {
    const fmt = String(stream?.format || stream?.type || serverFormat || '').toLowerCase()
    const type = fmt === 'mp4' || isPlayableMp4(stream?.url, fmt) ? 'mp4' : 'hls'
    add(stream?.url, stream?.quality, type, fmt)
  }
  if (server?.hls_url && isPlayableHls(server.hls_url, 'hls')) {
    const best = server.streams?.find((stream) => stream?.quality)?.quality
    add(server.hls_url, best || fallbackQuality, 'hls', 'hls')
  }
  if (server?.url && isPlayableHls(server.url, serverFormat)) {
    add(server.url, fallbackQuality, 'hls', serverFormat)
  }
  if (!sources.length && isPlayableHls(server?.embed_url, serverFormat)) {
    add(server.embed_url, fallbackQuality, 'hls', serverFormat)
  }

  for (const [candidate, fmt] of [
    [server?.mp4_url, 'mp4'],
    [server?.url, serverFormat],
    [server?.embed_url, serverFormat],
  ]) {
    if (isPlayableMp4(candidate, fmt)) {
      add(candidate, server?.quality || server?.quality_tag || 'MP4', 'mp4', 'mp4')
    }
  }

  return sources
}

async function fetchTvshowPayload(basePath, lang = '') {
  let response
  const query = lang ? `?lang=${encodeURIComponent(lang)}` : ''
  try {
    response = await fetch(`${basePath}${query}`, { headers: { accept: 'application/json' } })
  } catch {
    return { status: 0, data: null }
  }

  if ([401, 403, 410, 429].includes(response.status)) {
    if ([401, 403].includes(response.status)) {
      disabled = true
      disabledUntil = Date.now() + 30000
    }
    return { status: response.status, data: null, stop: true }
  }
  if (response.status === 404 || !response.ok) return { status: response.status, data: null }

  try {
    return { status: response.status, data: await response.json() }
  } catch {
    return { status: response.status, data: null }
  }
}

export async function resolveTvshowSources(item, season, episode) {
  if (!item?.id) return []
  if (disabled && Date.now() < disabledUntil) return []
  if (disabled) disabled = false

  const settings = loadSettings()
  const primaryLang = languageParam(settings.language)
  const id = encodeURIComponent(String(item.id))
  const type = mediaType(item)
  const basePath = type === 'tv'
    ? season != null && episode != null
      ? `/api/tvshow/api/v1/tv/${id}/s${Number(season)}/e${Number(episode)}`
      : `/api/tvshow/api/v1/tv/${id}`
    : type === 'movie'
      ? `/api/tvshow/api/v1/movie/${id}`
      : null

  if (!basePath) return []

  // Según la doc: con ?lang= filtra estricto; sin ?lang= devuelve todos los idiomas en 1 petición.
  let data = null
  for (const lang of [primaryLang, '']) {
    const result = await fetchTvshowPayload(basePath, lang)
    if (result.stop) return []
    if (result.data?.servers && Object.keys(result.data.servers).length) {
      data = result.data
      break
    }
  }

  if (!data) return []

  const servers = Object.entries(data?.servers || {}).map(([key, value]) => ({ key, ...(value || {}) }))
  const sources = []

  // Primero HLS: reproducción adaptativa y más estable.
  for (const server of servers) sources.push(...hlsSourcesOf(server))

  // Embeds de Vidara y DoodStream/Playmogo que entrega la API: cada uno usa su propio resolver.
  const vidaraEmbeds = []
  const seenVidara = new Set()
  const embeds = []
  const seenEmbeds = new Set()
  for (const server of servers) {
    for (const candidate of [server?.embed_url, server?.hls_url, server?.url]) {
      if (isVidaraEmbed(candidate) && !seenVidara.has(candidate)) {
        seenVidara.add(candidate)
        vidaraEmbeds.push(candidate)
        continue
      }
      if (!isDoodEmbed(candidate) || seenEmbeds.has(candidate)) continue
      seenEmbeds.add(candidate)
      embeds.push({ url: candidate, provider: providerLabelOf(server) })
    }
  }

  const [vidaraResults, doodSources] = await Promise.all([
    Promise.allSettled(vidaraEmbeds.map((url) => withTimeout(resolveVidaraEmbed(url), 12000))),
    Promise.allSettled(embeds.map(({ url, provider }) => {
      // Nunca dejamos que un resolver lento bloquee la reproducción HLS.
      return withTimeout(resolveDoodEmbed(url, provider === 'API-TVSHOW' ? 'DoodStream' : provider), 12000)
    })),
  ])
  for (const result of vidaraResults) {
    if (result.status === 'fulfilled' && result.value) sources.push(result.value)
  }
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
