const STORAGE_KEY = 'libreflix.settings.v1'
export const SETTINGS_EVENT = 'libreflix:settings-changed'

const LANGUAGES = ['es', 'pt', 'en']

function normalizeLanguage(value) {
  const short = String(value || '').split('-')[0].toLowerCase()
  return LANGUAGES.includes(short) ? short : 'es'
}

const defaults = {
  // Las credenciales se leen del entorno del servidor; no se editan en Ajustes.
  tmdbToken: import.meta.env.VITE_TMDB_TOKEN || '',
  language: 'es',
  autoplay: true,
}

export function loadSettings() {
  try {
    const stored = JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}')
    return {
      ...defaults,
      language: normalizeLanguage(stored.language ?? defaults.language),
      autoplay: typeof stored.autoplay === 'boolean' ? stored.autoplay : defaults.autoplay,
    }
  } catch {
    return { ...defaults }
  }
}

export function saveSettings(patch = {}) {
  const current = loadSettings()
  const next = {
    ...current,
    language: normalizeLanguage(patch.language ?? current.language),
    autoplay: typeof patch.autoplay === 'boolean' ? patch.autoplay : current.autoplay,
  }
  localStorage.setItem(STORAGE_KEY, JSON.stringify({
    language: next.language,
    autoplay: next.autoplay,
  }))
  window.dispatchEvent(new CustomEvent(SETTINGS_EVENT, { detail: next }))
  return next
}

export function subscribeSettings(callback) {
  window.addEventListener(SETTINGS_EVENT, callback)
  return () => window.removeEventListener(SETTINGS_EVENT, callback)
}

export function isV4Token(token) {
  return Boolean(token && (token.startsWith('eyJ') || token.length > 40))
}

export function hasTmdbConfig() {
  return Boolean(loadSettings().tmdbToken)
}
