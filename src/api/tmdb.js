import { loadSettings } from '../config'

const IMAGE_BASE = 'https://image.tmdb.org/t/p'

export class ApiError extends Error {
  constructor(message, code = 'api_error') {
    super(message)
    this.name = 'ApiError'
    this.code = code
  }
}

/**
 * El índice guarda poster_url como URL absoluta de TMDB. La convertimos a la
 * ruta limpia del archivo para poder pedir el tamaño que necesita cada vista.
 */
export function tmdbImagePath(value) {
  if (!value) return null
  if (typeof value !== 'string') return value

  if (/^(https?:|data:|blob:)/i.test(value)) {
    try {
      const url = new URL(value)
      if (url.hostname === 'image.tmdb.org') {
        const parts = url.pathname.split('/').filter(Boolean)
        const file = parts[parts.length - 1]
        if (file && /\.(jpe?g|png|webp|avif)$/i.test(file)) return `/${file}`
      }
    } catch {
      /* devuelve el valor original si no es parseable */
    }
    return value
  }

  return value.startsWith('/') ? value : `/${value}`
}

function imagePath(path, size) {
  const clean = tmdbImagePath(path)
  if (!clean) return null
  if (/^(https?:|data:|blob:)/i.test(clean)) return clean
  return `${IMAGE_BASE}/${size}${clean}`
}

export function imageUrl(path, size = 'w500') {
  return imagePath(path, size)
}

export function backdropUrl(path, size = 'w1280') {
  return imagePath(path, size)
}

export function logoUrl(path, size = 'w500') {
  return imagePath(path, size)
}

function imageLanguages() {
  const { language } = loadSettings()
  return `${language},en,null`
}

async function request(path, params = {}) {
  const { language } = loadSettings()

  const search = new URLSearchParams({ language, ...params })
  const response = await fetch(`/api/tmdb${path}?${search}`, {
    headers: { accept: 'application/json' },
  })

  if (!response.ok) {
    let detail = ''
    let code = ''
    try {
      const body = await response.json()
      detail = body.status_message || body.message || body.error || ''
      code = body.code || ''
    } catch {
      /* respuesta no JSON */
    }
    if (code === 'tmdb_missing') {
      throw new ApiError('Falta TMDB_TOKEN en las variables de entorno del servidor.', 'tmdb_missing')
    }
    if (response.status === 401) {
      throw new ApiError('Token de TMDB inválido. Revisa la configuración del servidor.', 'tmdb_unauthorized')
    }
    throw new ApiError(detail || `Error de TMDB (${response.status})`, 'tmdb_error')
  }

  return response.json()
}

export const tmdb = {
  trending: (page = 1) => request('/3/trending/all/week', { page }),
  popularMovies: (page = 1) => request('/3/movie/popular', { page }),
  topMovies: (page = 1) => request('/3/movie/top_rated', { page }),
  nowPlaying: (page = 1) => request('/3/movie/now_playing', { page }),
  popularTv: (page = 1) => request('/3/tv/popular', { page }),
  topTv: (page = 1) => request('/3/tv/top_rated', { page }),
  airingToday: (page = 1) => request('/3/tv/airing_today', { page }),
  discoverMovies: (genre, page = 1) =>
    request('/3/discover/movie', { sort_by: 'popularity.desc', ...(genre ? { with_genres: genre } : {}), page }),
  discoverTv: (genre, page = 1) =>
    request('/3/discover/tv', { sort_by: 'popularity.desc', ...(genre ? { with_genres: genre } : {}), page }),
  search: (query, page = 1) => request('/3/search/multi', { query, page, include_adult: false }),
  detail: (type, id, append = '') =>
    request(`/3/${type}/${id}`, { append_to_response: append }),
  season: (id, season) => request(`/3/tv/${id}/season/${season}`),
  images: (type, id) => request(`/3/${type}/${id}/images`, { include_image_language: imageLanguages() }),
  videos: (type, id) => request(`/3/${type}/${id}/videos`),
  credits: (type, id) => request(`/3/${type}/${id}/credits`),
  similar: (type, id, page = 1) => request(`/3/${type}/${id}/similar`, { page }),
  recommendations: (type, id, page = 1) => request(`/3/${type}/${id}/recommendations`, { page }),
}

export const GENRES = {
  movie: {
    12: 'Aventura', 14: 'Fantasía', 16: 'Animación', 18: 'Drama', 27: 'Terror', 28: 'Acción',
    35: 'Comedia', 36: 'Historia', 37: 'Western', 53: 'Thriller', 80: 'Crimen', 99: 'Documental',
    878: 'Ciencia ficción', 9648: 'Misterio', 10402: 'Música', 10749: 'Romance',
    10751: 'Familia', 10752: 'Guerra', 10770: 'Película de TV',
  },
  tv: {
    10759: 'Acción y aventura', 10762: 'Infantil', 10763: 'Noticias', 10764: 'Reality',
    10765: 'Ciencia ficción y fantasía', 10766: 'Soap opera', 10767: 'Talk show',
    10768: 'Guerra y política', 18: 'Drama', 35: 'Comedia', 80: 'Crimen', 99: 'Documental',
    16: 'Animación', 37: 'Western',
  },
}

export function mediaType(item) {
  return item.media_type || (item.title ? 'movie' : 'tv')
}

export function titleOf(item) {
  return item.title || item.name || 'Sin título'
}

export function yearOf(item) {
  if (item?.year != null) return Number(item.year) || '—'
  const date = item.release_date || item.first_air_date || ''
  return date ? new Date(date).getFullYear() : '—'
}

export function keyOf(item) {
  return `${mediaType(item)}:${item.id}`
}

export function continueKeyOf(item, season, episode) {
  const base = keyOf(item)
  return mediaType(item) === 'tv' && season && episode
    ? `${base}:${season}:${episode}`
    : base
}

export function genreNames(item) {
  if (Array.isArray(item?.genres) && item.genres.length) {
    return item.genres.map((genre) => genre.name || GENRES[mediaType(item)]?.[genre.id]).filter(Boolean)
  }
  const ids = item?.genre_ids || []
  return ids.map((id) => GENRES[mediaType(item)]?.[id]).filter(Boolean)
}

export function ratingOf(item) {
  return typeof item?.vote_average === 'number' && item.vote_average > 0
    ? item.vote_average.toFixed(1)
    : '—'
}

export function matchOf(item) {
  return item?.vote_average > 0 ? Math.round(item.vote_average * 10) : null
}

export function runtimeOf(item) {
  if (item?.runtime) {
    const h = Math.floor(item.runtime / 60)
    const m = item.runtime % 60
    return h ? `${h} h ${m} min` : `${m} min`
  }
  const eps = item?.episode_run_time || []
  if (eps.length) return `${eps[0]} min`
  return '—'
}

export function contentRatingOf(item, region = 'ES') {
  const movieRating = item?.release_dates?.results?.find((entry) => entry.iso_3166_1 === region)
  const certification = movieRating?.release_dates?.find((release) => release.certification)?.certification
  if (certification) return certification

  const tvRating = item?.content_ratings?.results?.find((entry) => entry.iso_3166_1 === region)
  if (tvRating?.rating) return tvRating.rating

  return mediaType(item) === 'tv' ? '16+' : '16+'
}

export function trailerOf(videos = []) {
  const youtube = videos.filter((video) => video.site === 'YouTube' && video.key)
  return youtube.find((video) => video.type === 'Trailer' && video.official)
    || youtube.find((video) => video.type === 'Trailer')
    || youtube.find((video) => video.type === 'Teaser')
    || youtube[0]
    || null
}

export function logoOf(images = {}, language = 'es-ES') {
  const logos = images.logos || []
  const short = language.split('-')[0]
  return logos.find((logo) => logo.iso_639_1 === language)?.file_path
    || logos.find((logo) => logo.iso_639_1 === short)?.file_path
    || logos.find((logo) => logo.iso_639_1 === 'en')?.file_path
    || logos[0]?.file_path
    || null
}

export function backdropOf(images = {}) {
  return images.backdrops?.[0]?.file_path || null
}

export function castNames(cast = [], limit = 3) {
  return cast.slice(0, limit).map((person) => person.name)
}

export function isReleased(item, type = mediaType(item)) {
  if (item?.year != null) {
    const year = Number(item.year)
    return Number.isFinite(year) ? year <= new Date().getFullYear() : true
  }
  const date = type === 'tv' ? item.first_air_date || item.air_date : item.release_date
  if (!date) return true
  const d = new Date(date)
  if (Number.isNaN(d.getTime())) return true
  const today = new Date()
  today.setHours(23, 59, 59, 999)
  return d <= today
}

export function filterReleased(items = [], type) {
  return items.filter((item) => item && isReleased(item, type || mediaType(item)))
}

export function isEpisodeReleased(ep) {
  if (!ep?.air_date) return false
  const d = new Date(ep.air_date)
  if (Number.isNaN(d.getTime())) return false
  const today = new Date()
  today.setHours(23, 59, 59, 999)
  return d <= today
}
