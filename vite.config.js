import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'
import tmdbHandler from './api/tmdb.js'
import tvshowHandler from './api/tvshow.js'
import playmogoHandler from './api/playmogo/resolve.js'
import resolveHandler from './api/resolve.js'
import streamHandler from './api/stream.js'

const DEFAULT_INDEX_URL = 'http://localhost:3456'

function libreflixLocalApi(env) {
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
    server.middlewares.use(mount('/api/resolve', resolveHandler, true))
    server.middlewares.use(mount('/api/stream', streamHandler, true))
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
