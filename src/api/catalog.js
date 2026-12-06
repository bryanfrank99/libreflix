import { loadSettings } from '../config'
import {
  castNames,
  continueKeyOf,
  contentRatingOf,
  filterReleased,
  genreNames,
  isEpisodeReleased,
  keyOf,
  logoOf,
  mediaType,
  tmdb,
  tmdbImagePath,
  titleOf,
  trailerOf,
  backdropOf,
} from './tmdb'

export * from './tmdb'

// El catálogo es TMDB directo: estos listados son la fuente de verdad.
const CATALOG_REQUESTS = [
  ['all', () => tmdb.trending(1)],
  ['movie', () => tmdb.popularMovies(1)],
  ['movie', () => tmdb.topMovies(1)],
  ['movie', () => tmdb.nowPlaying(1)],
  ['tv', () => tmdb.popularTv(1)],
  ['tv', () => tmdb.topTv(1)],
  ['tv', () => tmdb.airingToday(1)],
]

const TMDB_CACHE_KEY = 'libreflix.tmdb.cache.v1'
const TMDB_CACHE_TTL = 7 * 24 * 60 * 60 * 1000

const HOST_LABELS = {
  vidara: 'Vidara',
  doodstream: 'DoodStream',
}

// Géneros excluidos del catálogo. 10767 es "Talk Show" en TMDB (TV).
const BLOCKED_GENRE_IDS = new Set([10767])
const BLOCKED_GENRE_NAMES = new Set(['talk', 'talk show', 'programa de entrevistas'])

function isGenreBlocked(item) {
  if (!item) return false
  if ((item.genre_ids || []).some((id) => BLOCKED_GENRE_IDS.has(Number(id)))) return true
  const genres = Array.isArray(item.genres) ? item.genres : []
  return genres.some((genre) => {
    if (BLOCKED_GENRE_IDS.has(Number(genre?.id))) return true
    return BLOCKED_GENRE_NAMES.has(String(genre?.name || '').trim().toLocaleLowerCase())
  })
}

export class CatalogError extends Error {
  constructor(message, code = 'catalog_error') {
    super(message)
    this.name = 'CatalogError'
    this.code = code
  }
}

function labelForHost(host) {
  return HOST_LABELS[host] || String(host || 'servidor').replace(/^./, (c) => c.toUpperCase())
}

function absoluteEmbed(value, host) {
  if (!value) return null
  if (/^https?:\/\//i.test(value)) return value
  const origin = host === 'doodstream' ? 'https://dood.to' : 'https://vidara.to'
  return `${origin}${String(value).startsWith('/') ? '' : '/'}${value}`
}

function availableYear(year) {
  if (year == null || year === '') return true
  const value = Number(year)
  return Number.isFinite(value) ? value <= new Date().getFullYear() : true
}

function latestDate(values = []) {
  return values.filter(Boolean).sort((a, b) => new Date(b) - new Date(a))[0] || null
}

function normalizeServerMap(serverMap = {}, context = {}) {
  return Object.entries(serverMap || {})
    .filter(([, server]) => server && server.status === 'ready' && server.file_code)
    .map(([host, server]) => ({
      host,
      name: labelForHost(host),
      fileCode: String(server.file_code),
      embedUrl: absoluteEmbed(server.embed_url, host),
      quality: server.quality_tag || 'HD',
      updatedAt: server.updated_at || null,
      season: context.season,
      episode: context.episode,
    }))
}

function providersOf(servers = []) {
  return [...new Set(servers.map((server) => server.host))]
}

function synopsisOf(item, providers, episodes = 0) {
  if (item.overview) return item.overview
  const sourceText = providers.map(labelForHost).join(' · ') || 'servidor local'
  if (episodes > 0) return `${episodes} episodios disponibles en ${sourceText}.`
  return `Película disponible en ${sourceText}.`
}

export function normalizeMovie(raw) {
  if (!raw || !availableYear(raw.year)) return null

  const servers = normalizeServerMap(raw.servers)
  if (!servers.length) return null

  const providers = providersOf(servers)
  const poster = tmdbImagePath(raw.poster_url)

  return {
    id: raw.tmdb_id,
    media_type: 'movie',
    title: raw.title || raw.original_title || 'Sin título',
    original_title: raw.original_title || null,
    year: raw.year || null,
    poster_path: poster,
    backdrop_path: poster,
    backdropIsPoster: true,
    overview: synopsisOf(raw, providers),
    vote_average: Number(raw.vote_average) || 0,
    servers,
    providers,
    episodes: [],
    seasons: [],
    updatedAt: latestDate(servers.map((server) => server.updatedAt)),
  }
}

export function normalizeSeries(raw) {
  if (!raw || !availableYear(raw.year)) return null

  const episodes = (raw.episodes || [])
    .map((episode) => {
      const servers = normalizeServerMap(episode.servers, {
        season: episode.season,
        episode: episode.episode,
      })
      if (!servers.length) return null
      return {
        season: Number(episode.season) || 0,
        episode: Number(episode.episode) || 0,
        name: episode.title || `Episodio ${episode.episode}`,
        servers,
        providers: providersOf(servers),
        updatedAt: latestDate(servers.map((server) => server.updatedAt)),
      }
    })
    .filter(Boolean)
    .filter((episode) => episode.season > 0 && episode.episode > 0)
    .sort((a, b) => a.season - b.season || a.episode - b.episode)

  if (!episodes.length) return null

  const seasonNumbers = [...new Set(episodes.map((episode) => episode.season))]
  const seasons = seasonNumbers.map((seasonNumber) => ({
    id: `${raw.tmdb_id}-${seasonNumber}`,
    season_number: seasonNumber,
    episodes: episodes.filter((episode) => episode.season === seasonNumber),
  }))

  const allServers = episodes.flatMap((episode) => episode.servers)
  const providers = providersOf(allServers)
  const poster = tmdbImagePath(raw.poster_url)

  return {
    id: raw.tmdb_id,
    media_type: 'tv',
    title: raw.title || raw.original_title || 'Sin título',
    original_title: raw.original_title || null,
    year: raw.year || null,
    poster_path: poster,
    backdrop_path: poster,
    backdropIsPoster: true,
    overview: synopsisOf(raw, providers, episodes.length),
    vote_average: Number(raw.vote_average) || 0,
    servers: [],
    providers,
    episodes,
    seasons,
    total_episodes: episodes.length,
    updatedAt: latestDate([
      ...allServers.map((server) => server.updatedAt),
      ...episodes.map((episode) => episode.updatedAt),
    ]),
  }
}

function normalizeTmdbResult(raw, hint) {
  if (!raw?.id) return null

  const type = raw.media_type || hint
  if (type !== 'movie' && type !== 'tv') return null
  if (isGenreBlocked(raw)) return null
  if (!filterReleased([raw], type).length) return null

  const date = type === 'movie' ? raw.release_date : raw.first_air_date
  const year = date ? Number(String(date).slice(0, 4)) : null

  return {
    id: Number(raw.id),
    media_type: type,
    title: raw.title || raw.name || 'Sin título',
    original_title: raw.original_title || raw.original_name || null,
    year: Number.isFinite(year) ? year : null,
    poster_path: raw.poster_path || null,
    backdrop_path: raw.backdrop_path || null,
    backdropIsPoster: !raw.backdrop_path,
    overview: raw.overview || null,
    vote_average: Number(raw.vote_average) || 0,
    vote_count: Number(raw.vote_count) || 0,
    popularity: Number(raw.popularity) || 0,
    genre_ids: raw.genre_ids || [],
    release_date: raw.release_date || null,
    first_air_date: raw.first_air_date || null,
    adult: Boolean(raw.adult),
    servers: [],
    providers: ['API-TVSHOW'],
    episodes: [],
    seasons: [],
    updatedAt: new Date().toISOString(),
  }
}

export async function loadCatalog() {
  if (!loadSettings().tmdbToken) {
    throw new CatalogError('Falta el token de TMDB en la configuración del servidor (.env).', 'tmdb_missing')
  }

  const results = await Promise.allSettled(CATALOG_REQUESTS.map(([, request]) => request()))
  if (!results.some((result) => result.status === 'fulfilled')) {
    const reason = results.find((result) => result.status === 'rejected')?.reason
    throw new CatalogError(reason?.message || 'No se pudo consultar TMDB.', 'tmdb_error')
  }

  const byKey = new Map()
  results.forEach((result, index) => {
    if (result.status !== 'fulfilled') return
    const hint = CATALOG_REQUESTS[index][0]
    for (const raw of result.value?.results || []) {
      const item = normalizeTmdbResult(raw, hint)
      if (item) byKey.set(keyOf(item), item)
    }
  })

  const all = [...byKey.values()].filter((item) => !isGenreBlocked(item))
  const movies = all.filter((item) => mediaType(item) === 'movie')
  const series = all.filter((item) => mediaType(item) === 'tv')
  const byId = new Map(all.map((item) => [keyOf(item), item]))

  return { movies, series, all, byId }
}

function loadTmdbCache() {
  try {
    const parsed = JSON.parse(localStorage.getItem(TMDB_CACHE_KEY) || '{}')
    if (!parsed || typeof parsed !== 'object') return {}
    // Las entradas antiguas no distingüen idioma: se descartan y se vuelven a pedir.
    return Object.fromEntries(Object.entries(parsed).filter(([key]) => /^(es|pt|en):/.test(key)))
  } catch {
    return {}
  }
}

function tmdbCacheKey(item) {
  const { language } = loadSettings()
  return `${language}:${mediaType(item)}:${item.id}`
}

function saveTmdbCache(cache) {
  try {
    const entries = Object.entries(cache).slice(-900)
    localStorage.setItem(TMDB_CACHE_KEY, JSON.stringify(Object.fromEntries(entries)))
  } catch {
    /* almacenamiento lleno o no disponible */
  }
}

let cacheMemory = null
function getTmdbCache() {
  if (!cacheMemory) cacheMemory = loadTmdbCache()
  return cacheMemory
}

function isExpired(entry) {
  return !entry?.detail || Date.now() - (entry.at || 0) > TMDB_CACHE_TTL
}

async function withConcurrency(items, limit, worker) {
  let cursor = 0
  const runners = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (cursor < items.length) {
      const item = items[cursor++]
      try {
        await worker(item)
      } catch {
        /* un título con error no bloquea el resto */
      }
    }
  })
  await Promise.all(runners)
}

const DETAIL_APPEND = [
  'images', 'videos', 'credits', 'similar', 'recommendations',
  'content_ratings', 'release_dates', 'keywords',
].join(',')

// Lo que necesitan las cards y el hero. El resto se carga solo al abrir un detalle.
const CARD_APPEND = ['images', 'credits', 'release_dates', 'content_ratings'].join(',')

function isFullEntry(entry) {
  return Boolean(entry?.full || entry?.detail?.similar || entry?.detail?.videos || entry?.detail?.keywords)
}

async function fetchTmdbEntry(item, { full = false } = {}) {
  const type = mediaType(item)
  const detail = await tmdb.detail(type, item.id, full ? DETAIL_APPEND : CARD_APPEND)

  const seasons = {}
  if (full && type === 'tv') {
    const numbers = [...new Set([
      ...(item.seasons || []).map((season) => Number(season.season_number)),
      ...(detail.seasons || []).map((season) => Number(season.season_number)),
    ])].filter((number) => number > 0)
    await withConcurrency(numbers, 6, async (number) => {
      try {
        seasons[number] = await tmdb.season(item.id, number)
      } catch {
        /* una temporada sin datos no bloquea las demás */
      }
    })
  }

  return { at: Date.now(), detail, seasons, full }
}

function buildEpisodesFromDetail(item, entry) {
  const detail = entry?.detail
  if (mediaType(item) !== 'tv' || !Array.isArray(detail?.seasons)) return

  const seasons = detail.seasons
    .filter((season) => Number(season.season_number) > 0)
    .map((season) => ({
      id: `${item.id}-${season.season_number}`,
      season_number: Number(season.season_number),
      name: season.name || `Temporada ${season.season_number}`,
      overview: season.overview || null,
      air_date: season.air_date || null,
      poster_path: season.poster_path || null,
      episodes: (entry.seasons?.[season.season_number]?.episodes || season.episodes || [])
        .filter((episode) => isEpisodeReleased({ air_date: episode.air_date }))
        .map((episode) => ({
          season: Number(season.season_number),
          episode: Number(episode.episode_number),
          name: episode.name || `Episodio ${episode.episode_number}`,
          overview: episode.overview || null,
          air_date: episode.air_date || null,
          still_path: episode.still_path || null,
          runtime: episode.runtime || null,
          vote_average: Number(episode.vote_average) || 0,
          servers: [],
          providers: ['API-TVSHOW'],
          updatedAt: null,
        }))
        .filter((episode) => episode.season > 0 && episode.episode > 0),
    }))
    .filter((season) => season.episodes.length)

  item.seasons = seasons
  item.episodes = seasons
    .flatMap((season) => season.episodes)
    .sort((a, b) => a.season - b.season || a.episode - b.episode)
  item.number_of_seasons = detail.number_of_seasons || seasons.length
  item.number_of_episodes = detail.number_of_episodes || item.episodes.length
}

function applyTmdbMetadata(item, entry) {
  const detail = entry?.detail
  if (!detail) return

  buildEpisodesFromDetail(item, entry)

  const { language } = loadSettings()
  const images = detail.images || {}

  if (detail.poster_path) item.poster_path = detail.poster_path
  const backdrop = detail.backdrop_path || backdropOf(images)
  if (backdrop) {
    item.backdrop_path = backdrop
    item.backdropIsPoster = false
  }
  if (images.logos) item.logo_path = logoOf(images, language) || null
  if (detail.overview) item.overview = detail.overview
  if (detail.tagline != null) item.tagline = detail.tagline
  if (detail.vote_average) item.vote_average = detail.vote_average
  if (detail.vote_count != null) item.vote_count = detail.vote_count
  if (detail.genres) {
    item.genres = detail.genres
    item.genre_ids = detail.genres.map((genre) => genre.id)
  }
  if (detail.runtime) item.runtime = detail.runtime
  if (detail.episode_run_time) item.episode_run_time = detail.episode_run_time
  if (detail.release_date) item.release_date = detail.release_date
  if (detail.first_air_date) item.first_air_date = detail.first_air_date
  if (detail.status) item.status = detail.status
  if (detail.number_of_seasons) item.number_of_seasons = detail.number_of_seasons
  if (detail.number_of_episodes) item.number_of_episodes = detail.number_of_episodes
  if (detail.credits?.cast) item.cast = detail.credits.cast.slice(0, 12)
  if (detail.credits?.crew) item.crew = detail.credits.crew.slice(0, 12)
  if (detail.created_by) item.created_by = detail.created_by
  if (detail.videos?.results) {
    item.videos = detail.videos.results
    item.trailer = trailerOf(item.videos)
  }
  if (detail.similar?.results) item.similarIds = detail.similar.results.map((result) => result.id)
  if (detail.recommendations?.results) {
    item.recommendationIds = detail.recommendations.results.map((result) => result.id)
  }
  const ratingRegion = { es: 'ES', pt: 'BR', en: 'US' }[language] || 'ES'
  const rating = contentRatingOf(detail, ratingRegion)
  if (rating) item.contentRating = rating
  if (detail.production_companies) item.production_companies = detail.production_companies
  if (detail.keywords?.results) item.keywords = detail.keywords.results
  if (detail.homepage) item.homepage = detail.homepage
  if (detail.popularity) item.popularity = detail.popularity

  for (const season of item.seasons || []) {
    const remote = entry.seasons?.[season.season_number]
    if (!remote) continue
    if (remote.name) season.name = remote.name
    if (remote.overview) season.overview = remote.overview
    if (remote.air_date) season.air_date = remote.air_date
    if (remote.poster_path) season.poster_path = remote.poster_path
  }

  for (const episode of item.episodes || []) {
    const remote = entry.seasons?.[episode.season]?.episodes
      ?.find((candidate) => candidate.episode_number === episode.episode)
    if (!remote) continue
    if (remote.name) episode.name = remote.name
    if (remote.overview) episode.overview = remote.overview
    if (remote.still_path) episode.still_path = remote.still_path
    if (remote.air_date) episode.air_date = remote.air_date
    if (remote.runtime) episode.runtime = remote.runtime
    if (remote.vote_average) episode.vote_average = remote.vote_average
  }
}

/**
 * TMDB es la fuente del catálogo. Esta capa añade imágenes, videos y episodios
 * a los títulos de los listados; si falla una petición, el item conserva lo que
 * traía el listado.
 */
export async function enrichCatalog(catalog, { onProgress, signal, concurrency = 10 } = {}) {
  if (!loadSettings().tmdbToken) return catalog

  const cache = getTmdbCache()
  let done = 0

  await withConcurrency(catalog.all, concurrency, async (item) => {
    if (signal?.aborted) return
    const cacheKey = tmdbCacheKey(item)
    let entry = cache[cacheKey]

    if (isExpired(entry)) {
      try {
        entry = await fetchTmdbEntry(item)
        cache[cacheKey] = entry
      } catch {
        if (entry) entry.at = Date.now()
      }
    }

    if (signal?.aborted) return
    applyTmdbMetadata(item, entry)
    done += 1
    if (onProgress && (done % 8 === 0 || done === catalog.all.length)) onProgress(done)
  })

  if (!signal?.aborted) saveTmdbCache(cache)
  return catalog
}

/** Carga los datos pesados (videos, similares, temporadas) solo cuando se abren. */
export async function ensureFullMetadata(item) {
  if (!item || !loadSettings().tmdbToken) return item

  const cache = getTmdbCache()
  const cacheKey = tmdbCacheKey(item)
  let entry = cache[cacheKey]
  const needDetail = isExpired(entry) || !isFullEntry(entry)
  const missingSeasons = mediaType(item) === 'tv'
    ? [...new Set([
      ...(item.seasons || []).map((season) => Number(season.season_number)),
      ...(entry?.detail?.seasons || []).map((season) => Number(season.season_number)),
    ])].filter((number) => number > 0 && !entry?.seasons?.[number])
    : []

  if (!needDetail && !missingSeasons.length) {
    applyTmdbMetadata(item, entry)
    return item
  }

  try {
    if (needDetail) {
      entry = await fetchTmdbEntry(item, { full: true })
    } else {
      const numbers = missingSeasons
      entry.seasons = { ...(entry.seasons || {}) }
      await withConcurrency(numbers, 6, async (number) => {
        try {
          entry.seasons[number] = await tmdb.season(item.id, number)
        } catch {
          /* una temporada sin datos no bloquea las demás */
        }
      })
      entry.at = Date.now()
      entry.full = true
    }
    cache[cacheKey] = entry
    saveTmdbCache(cache)
    applyTmdbMetadata(item, entry)
  } catch {
    /* el item conserva los metadatos ligeros ya aplicados */
  }

  return item
}

export function similarItemsOf(catalog, item, limit = 12) {
  const type = mediaType(item)
  const rankedIds = [...(item.similarIds || []), ...(item.recommendationIds || [])]
  const ranked = rankedIds
    .map((id) => catalog.all.find((candidate) => candidate.id === id && mediaType(candidate) === type))
    .filter((candidate) => candidate && keyOf(candidate) !== keyOf(item))

  const seen = new Set()
  const unique = ranked.filter((candidate) => {
    const key = keyOf(candidate)
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })

  const rest = catalog.all
    .filter((candidate) => mediaType(candidate) === type && keyOf(candidate) !== keyOf(item) && !seen.has(keyOf(candidate)))
    .sort((a, b) => (b.vote_average || 0) - (a.vote_average || 0))

  return [...unique, ...rest].slice(0, limit)
}

export async function searchCatalog(catalog, query) {
  const search = query.trim().toLocaleLowerCase()
  if (!search) return []

  const local = (catalog?.all || []).filter((item) => [
    titleOf(item),
    item.original_title,
    item.year,
    item.overview,
    item.tagline,
    ...genreNames(item),
    ...castNames(item.cast),
    ...(item.providers || []),
  ].some((value) => value != null && String(value).toLocaleLowerCase().includes(search)))

  if (!loadSettings().tmdbToken) return local

  try {
    const data = await tmdb.search(query.trim())
    const known = new Set((catalog?.all || []).map((item) => keyOf(item)))
    const extra = (data.results || [])
      .map((raw) => normalizeTmdbResult(raw, raw.media_type))
      .filter((item) => item && !known.has(keyOf(item)))
    return [...local, ...extra]
  } catch {
    return local
  }
}

function byRecent(a, b) {
  return new Date(b.updatedAt || 0) - new Date(a.updatedAt || 0)
}

function byPopularity(a, b) {
  return (b.popularity || 0) - (a.popularity || 0)
    || (b.vote_count || 0) - (a.vote_count || 0)
    || (b.vote_average || 0) - (a.vote_average || 0)
}

export function buildRows(catalog) {
  const movies = [...catalog.movies].sort(byRecent)
  const series = [...catalog.series].sort(byRecent)
  const all = [...catalog.all].sort(byRecent)
  const byHost = (host) => all.filter((item) => item.providers.includes(host))

  return {
    top: [...catalog.all].sort(byPopularity).slice(0, 10),
    movies,
    series,
    vidara: byHost('vidara'),
    doodstream: byHost('doodstream'),
    recent: all.slice(0, 24),
  }
}

export function findEpisode(item, season, episode) {
  if (mediaType(item) !== 'tv') return null
  return (item.episodes || []).find(
    (entry) => entry.season === Number(season) && entry.episode === Number(episode),
  ) || null
}

export function orderedEpisodesOf(item) {
  return [...(item?.episodes || [])].sort(
    (a, b) => a.season - b.season || a.episode - b.episode,
  )
}

export function nextEpisodeOf(item, season, episode) {
  const episodes = orderedEpisodesOf(item)
  const index = episodes.findIndex((entry) =>
    entry.season === Number(season) && entry.episode === Number(episode),
  )
  return index >= 0 ? episodes[index + 1] || null : null
}

export function serversForPlayback(item, season, episode) {
  if (mediaType(item) !== 'tv') return item.servers || []
  return findEpisode(item, season, episode)?.servers || []
}

export function freshContinueEntry(catalog, entry) {
  // Si el título ya no está en el catálogo del idioma actual, conservamos la
  // instantánea guardada para no perder el progreso del usuario.
  const fresh = catalog.byId.get(keyOf(entry)) || entry

  if (mediaType(fresh) === 'tv') {
    const episode = findEpisode(fresh, entry.season, entry.episode)
    const season = episode?.season ?? entry.season ?? fresh.episodes?.[0]?.season ?? 1
    const number = episode?.episode ?? entry.episode ?? fresh.episodes?.[0]?.episode ?? 1
    return {
      ...fresh,
      progress: entry.progress,
      duration: entry.duration,
      season,
      episode: number,
      progressLabel: `T${season} · E${number}`,
      updatedAt: entry.updatedAt,
    }
  }

  return {
    ...fresh,
    progress: entry.progress,
    duration: entry.duration,
    updatedAt: entry.updatedAt,
  }
}

export async function resolveServer(server) {
  const response = await fetch('/api/resolve', {
    method: 'POST',
    headers: { 'content-type': 'application/json', accept: 'application/json' },
    body: JSON.stringify({
      host: server.host,
      fileCode: server.fileCode,
      embedUrl: server.embedUrl,
      season: server.season,
      episode: server.episode,
    }),
  })

  let data
  try {
    data = await response.json()
  } catch {
    throw new CatalogError('El resolvedor local devolvió una respuesta inválida.', 'resolve_bad_json')
  }

  if (!response.ok || !data?.url) {
    throw new CatalogError(data?.error || 'No se pudo resolver esta fuente.', data?.code || 'resolve_error')
  }

  return {
    url: data.url,
    type: data.type || 'auto',
    name: data.name || server.name || labelForHost(server.host),
    server: data.name || server.name || labelForHost(server.host),
    quality: server.quality,
    audio: 'all',
    headers: data.headers || {},
    host: server.host,
  }
}

export function proxyMediaUrl(url, source) {
  if (!url) return url
  if (url.startsWith('blob:') || url.startsWith('data:')) return url

  try {
    const parsed = new URL(url, window.location.href)
    if (parsed.origin === window.location.origin && parsed.pathname === '/api/stream') {
      return `${parsed.pathname}${parsed.search}`
    }
  } catch { /* continúa con el proxy normal */ }

  let absolute = url
  try {
    absolute = new URL(url, window.location.href).toString()
  } catch {
    return url
  }

  const params = new URLSearchParams({ url: absolute })
  const referer = source?.headers?.Referer || source?.headers?.referer
  const ua = source?.headers?.['User-Agent'] || source?.headers?.['user-agent']
  if (referer) params.set('referer', referer)
  if (ua) params.set('ua', ua)

  return `/api/stream?${params}`
}
