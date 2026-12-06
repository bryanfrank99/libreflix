import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'
import tmdbHandler from './api/tmdb/[...path].js'
import tvshowHandler from './api/tvshow/[...path].js'
import playmogoHandler from './api/playmogo/resolve.js'
import { createResolver } from './api/resolve.js'
import { createStreamHandler } from './api/stream.js'
import { USER_AGENT } from './api/_lib/http.js'

const DEFAULT_DB_PATH = 'C:/Users/Administrator/Desktop/vod-uploader/data/vod_index.sqlite'
const DEFAULT_INDEX_URL = 'http://localhost:3456'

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

function libreflixLocalApi(env) {
  const dbPath = process.env.VOD_DB_PATH || env.VOD_DB_PATH || DEFAULT_DB_PATH
  const getDoodSource = createDoodResolver(dbPath)
  const resolver = createResolver(getDoodSource)
  const stream = createStreamHandler(getDoodSource)

  const mount = (prefix, handler, exact = false) => async (req, res, next) => {
    const pathname = new URL(req.url || '/', 'http://localhost').pathname
    const matched = exact ? pathname === prefix : pathname.startsWith(prefix)
    if (!matched) return next()
    return handler(req, res)
  }

  const apply = (server) => {
    server.middlewares.use(mount('/api/tmdb/', tmdbHandler))
    server.middlewares.use(mount('/api/tvshow/', tvshowHandler))
    server.middlewares.use(mount('/api/playmogo/resolve', playmogoHandler, true))
    server.middlewares.use(mount('/api/resolve', resolver, true))
    server.middlewares.use(mount('/api/stream', stream, true))
  }

  return {
    name: 'libreflix-local-api',
    configureServer: apply,
    configurePreviewServer: apply,
  }
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '')
  for (const key of ['TMDB_TOKEN', 'VITE_TMDB_TOKEN', 'TVSHOW_API_KEY', 'VITE_TVSHOW_API_KEY', 'STREAM_TOKEN_SECRET']) {
    if (!process.env[key] && env[key]) process.env[key] = env[key]
  }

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
  }

  return {
    plugins: [react(), libreflixLocalApi(env)],
    server: { proxy: apiProxies },
    preview: { proxy: apiProxies },
  }
})
