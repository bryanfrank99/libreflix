import { useCallback, useEffect, useRef, useState } from 'react'
import Hls from 'hls.js'
import {
  AlertTriangle, ArrowLeft, Check, ChevronLeft, ChevronRight, Languages, ListVideo, Loader2,
  Maximize, Minimize, Pause, Play, RefreshCcw, RotateCcw, RotateCw, SkipForward,
  Volume1, Volume2, VolumeX, X,
} from 'lucide-react'
import {
  backdropUrl,
  ensureFullMetadata,
  mediaType,
  nextEpisodeOf,
  orderedEpisodesOf,
  proxyMediaUrl,
  resolveServer,
  serversForPlayback,
  titleOf,
} from '../api/catalog'
import { activeSegment, fetchIntroSegments } from '../api/introdb'
import { imageUrl } from '../api/tmdb'
import { resolveTvshowSources } from '../api/tvshow'
import { loadSettings, saveSettings, subscribeSettings } from '../config'
import { translate, useT } from '../i18n'

function createBridgeLoader(source) {
  const Base = Hls.DefaultConfig.loader
  return class BridgeLoader extends Base {
    load(context, config, callbacks) {
      if (context?.url) context.url = proxyMediaUrl(context.url, source)
      return super.load(context, config, callbacks)
    }
  }
}

function formatTime(seconds) {
  if (!Number.isFinite(seconds) || seconds < 0) return '0:00'
  const h = Math.floor(seconds / 3600)
  const m = Math.floor((seconds % 3600) / 60)
  const s = Math.floor(seconds % 60)
  if (h > 0) return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`
  return `${m}:${String(s).padStart(2, '0')}`
}

export default function Player({ item, season, episode, startAt = 0, onClose, onProgress, onSelectEpisode }) {
  const t = useT()
  const containerRef = useRef(null)
  const videoRef = useRef(null)
  const hlsRef = useRef(null)
  const hideTimer = useRef(null)
  const networkRetries = useRef(0)
  const mediaRetries = useRef(0)
  const failedSources = useRef(new Set())
  const lastReportedRef = useRef(0)
  const hasSeekedRef = useRef(false)
  const onProgressRef = useRef(onProgress)
  onProgressRef.current = onProgress

  const servers = serversForPlayback(item, season, episode)
  const serverKey = servers.map((server) => `${server.host}:${server.fileCode}`).join(',')

  const [sources, setSources] = useState([])
  const [selected, setSelected] = useState(0)
  const [status, setStatus] = useState('loading')
  const [error, setError] = useState('')
  const [reloadKey, setReloadKey] = useState(0)

  const [playing, setPlaying] = useState(false)
  const [currentTime, setCurrentTime] = useState(0)
  const [duration, setDuration] = useState(0)
  const durationRef = useRef(0)
  const [buffered, setBuffered] = useState(0)
  const [volume, setVolume] = useState(1)
  const [muted, setMuted] = useState(false)
  const [fullscreen, setFullscreen] = useState(false)
  const [controlsVisible, setControlsVisible] = useState(true)
  const [language, setLanguage] = useState(() => loadSettings().language)
  const [languageMenuOpen, setLanguageMenuOpen] = useState(false)
  const [seeking, setSeeking] = useState(false)
  const seekingRef = useRef(false)
  const [waiting, setWaiting] = useState(false)
  const [segments, setSegments] = useState(null)
  const [episodesOpen, setEpisodesOpen] = useState(false)
  const [panelSeason, setPanelSeason] = useState(Number(season) || 1)
  const seasonsRef = useRef(null)
  const [seasonScroll, setSeasonScroll] = useState({ left: false, right: false })
  const episodesOpenRef = useRef(false)
  episodesOpenRef.current = episodesOpen
  const languageMenuOpenRef = useRef(false)
  languageMenuOpenRef.current = languageMenuOpen
  const languageMenuRef = useRef(null)
  const languageRef = useRef(language)
  const resumeAtRef = useRef(startAt)
  const lastStartAtRef = useRef(startAt)

  const type = mediaType(item)
  const episodes = orderedEpisodesOf(item)
  const currentIndex = episodes.findIndex((entry) =>
    entry.season === Number(season) && entry.episode === Number(episode),
  )
  const nextEpisode = nextEpisodeOf(item, season, episode)
  const seasons = [...new Set(episodes.map((entry) => Number(entry.season)))].sort((a, b) => a - b)
  const panelEpisodes = episodes.filter((entry) => Number(entry.season) === panelSeason)

  const showControls = useCallback(() => {
    setControlsVisible(true)
    clearTimeout(hideTimer.current)
    hideTimer.current = setTimeout(() => {
      const video = videoRef.current
      if (video && !video.paused && !episodesOpenRef.current && !languageMenuOpenRef.current) setControlsVisible(false)
    }, 2800)
  }, [])

  useEffect(() => () => clearTimeout(hideTimer.current), [])

  useEffect(() => {
    if (season != null) setPanelSeason(Number(season))
  }, [season])

  useEffect(() => {
    if (!episodesOpen) return
    clearTimeout(hideTimer.current)
    setControlsVisible(true)
  }, [episodesOpen])

  useEffect(() => {
    if (startAt === lastStartAtRef.current) return
    lastStartAtRef.current = startAt
    resumeAtRef.current = startAt
  }, [startAt])

  useEffect(() => subscribeSettings((event) => {
    const next = event?.detail?.language || loadSettings().language
    if (next === languageRef.current) return
    const video = videoRef.current
    if (video && video.currentTime > 1) resumeAtRef.current = video.currentTime
    languageRef.current = next
    setLanguage(next)
    setReloadKey((k) => k + 1)
  }), [])

  useEffect(() => {
    if (!languageMenuOpen) return
    clearTimeout(hideTimer.current)
    setControlsVisible(true)
    const close = (event) => {
      if (languageMenuRef.current && !languageMenuRef.current.contains(event.target)) {
        setLanguageMenuOpen(false)
      }
    }
    document.addEventListener('mousedown', close)
    return () => document.removeEventListener('mousedown', close)
  }, [languageMenuOpen])

  const updateSeasonNav = useCallback(() => {
    const element = seasonsRef.current
    if (!element) return
    setSeasonScroll({
      left: element.scrollLeft > 2,
      right: element.scrollLeft + element.clientWidth < element.scrollWidth - 2,
    })
  }, [])

  const scrollSeasons = useCallback((direction) => {
    const element = seasonsRef.current
    if (!element) return
    element.scrollBy({ left: direction * Math.max(180, element.clientWidth * 0.65), behavior: 'smooth' })
  }, [])

  useEffect(() => {
    if (!episodesOpen) return
    const element = seasonsRef.current
    if (!element) return

    const active = element.querySelector('.pep-season.active')
    if (active) {
      const bounds = element.getBoundingClientRect()
      const itemBounds = active.getBoundingClientRect()
      if (itemBounds.left < bounds.left || itemBounds.right > bounds.right) {
        const target = element.scrollLeft + itemBounds.left - bounds.left - (element.clientWidth - itemBounds.width) / 2
        element.scrollTo({ left: target, behavior: 'auto' })
      }
    }
    updateSeasonNav()
  }, [episodesOpen, panelSeason, seasons.length, updateSeasonNav])

  useEffect(() => {
    let alive = true
    hasSeekedRef.current = false
    lastReportedRef.current = 0
    setStatus('loading')
    setError('')
    setSources([])
    setSelected(0)
    const startedAt = Date.now()

    const withTimeout = (promise, ms, fallbackValue) => Promise.race([
      promise,
      new Promise((resolve) => setTimeout(() => resolve(fallbackValue), ms)),
    ])

    const local = servers.length
      ? Promise.allSettled(servers.map((server) => withTimeout(resolveServer(server), 12000, null))).then((results) => ({
        sources: results
          .filter((result) => result.status === 'fulfilled' && result.value?.url)
          .map((result) => result.value),
        reason: results.find((result) => result.status === 'rejected')?.reason,
      }))
      : Promise.resolve({ sources: [], reason: null })

    const remote = withTimeout(
      resolveTvshowSources(item, season, episode).catch(() => []),
      15000,
      [],
    )

    Promise.all([local, remote]).then(async ([localResult, remoteSources]) => {
      if (!alive) return

      const seen = new Set()
      const resolved = [...(localResult.sources || []), ...(remoteSources || [])].filter((source) => {
        if (!source?.url || seen.has(source.url)) return false
        seen.add(source.url)
        return true
      })

      const elapsed = Date.now() - startedAt
      if (elapsed < 700) await new Promise((resolve) => setTimeout(resolve, 700 - elapsed))
      if (!alive) return

      if (!resolved.length) {
        setError(localResult.reason?.message || translate('player.noSources'))
        setStatus('error')
        return
      }

      failedSources.current = new Set()
      setSources(resolved)
      setStatus('ready')
    }).catch((err) => {
      if (!alive) return
      setError(err?.message || translate('player.noSources'))
      setStatus('error')
    })

    return () => { alive = false }
  }, [serverKey, reloadKey, language, item?.id, season, episode])

  const durationBucket = Math.round(duration / 10)
  useEffect(() => {
    let alive = true
    setSegments(null)
    if (!item?.id) return () => { alive = false }

    fetchIntroSegments({
      tmdbId: item.id,
      ...(type === 'tv' ? { season, episode } : {}),
      duration: durationBucket * 10,
    }).then((value) => { if (alive) setSegments(value) })

    return () => { alive = false }
  }, [item?.id, type, season, episode, durationBucket])

  useEffect(() => {
    const video = videoRef.current
    const source = sources[selected]
    if (!video || !source) return

    if (hlsRef.current) {
      hlsRef.current.destroy()
      hlsRef.current = null
    }

    networkRetries.current = 0
    mediaRetries.current = 0
    hasSeekedRef.current = false
    setError('')
    setWaiting(true)
    setCurrentTime(0)
    setDuration(0)
    setBuffered(0)

    const url = proxyMediaUrl(source.url, source)
    const isHls = source.type === 'hls' || source.url.includes('.m3u8')
    const autoplay = loadSettings().autoplay

    const reportProgress = (force = false) => {
      const fn = onProgressRef.current
      if (!fn) return
      const t = video.currentTime || 0
      const d = video.duration || 0
      if (d <= 0 || t < 1) return
      if (!force && Math.abs(t - lastReportedRef.current) < 10) return
      lastReportedRef.current = t
      fn({ currentTime: t, duration: d, item, season, episode })
    }

    const fallback = (message) => {
      failedSources.current.add(selected)
      const nextIndex = sources.findIndex((_, index) => index !== selected && !failedSources.current.has(index))
      if (nextIndex < 0) {
        setWaiting(false)
        setError(message)
        setStatus('error')
        return false
      }
      const at = video.currentTime || 0
      const total = video.duration || 0
      resumeAtRef.current = at > 15 && total > 0 && at < total - 10 ? at : 0
      hasSeekedRef.current = false
      setError('')
      setWaiting(true)
      setSelected(nextIndex)
      return true
    }

    const onPlay = () => { setPlaying(true); showControls() }
    const onPause = () => {
      setPlaying(false)
      setControlsVisible(true)
      clearTimeout(hideTimer.current)
      reportProgress(true)
    }
    const onTime = () => {
      if (!seekingRef.current) setCurrentTime(video.currentTime || 0)
      reportProgress(false)
    }
    const onDuration = () => { const d = video.duration || 0; durationRef.current = d; setDuration(d) }
    const onLoadedMeta = () => {
      const d = video.duration || 0
      durationRef.current = d
      setDuration(d)
      const resumeAt = resumeAtRef.current
      if (!hasSeekedRef.current && resumeAt > 15 && d > 0 && resumeAt < d - 10) {
        hasSeekedRef.current = true
        video.currentTime = resumeAt
        setCurrentTime(resumeAt)
      }
    }
    const onProgressEvent = () => {
      try {
        const b = video.buffered
        if (b && b.length) setBuffered(b.end(b.length - 1))
      } catch { /* noop */ }
    }
    const onWaiting = () => setWaiting(true)
    const onPlaying = () => setWaiting(false)
    const onCanPlay = () => setWaiting(false)
    const onVolume = () => { setVolume(video.volume); setMuted(video.muted) }
    const onVideoError = () => {
      const mediaError = video.error
      if (!mediaError) return
      fallback(translate('player.browserError'))
    }

    video.addEventListener('play', onPlay)
    video.addEventListener('pause', onPause)
    video.addEventListener('timeupdate', onTime)
    video.addEventListener('durationchange', onDuration)
    video.addEventListener('loadedmetadata', onLoadedMeta)
    video.addEventListener('progress', onProgressEvent)
    video.addEventListener('waiting', onWaiting)
    video.addEventListener('playing', onPlaying)
    video.addEventListener('canplay', onCanPlay)
    video.addEventListener('volumechange', onVolume)
    video.addEventListener('error', onVideoError)

    if (isHls && Hls.isSupported()) {
      const hls = new Hls({
        enableWorker: true,
        lowLatencyMode: false,
        backBufferLength: 90,
        maxBufferLength: 30,
        manifestLoadingMaxRetry: 2,
        levelLoadingMaxRetry: 2,
        fragLoadingMaxRetry: 2,
        loader: createBridgeLoader(source),
      })
      hlsRef.current = hls
      hls.attachMedia(video)
      hls.on(Hls.Events.MEDIA_ATTACHED, () => hls.loadSource(url))
      hls.on(Hls.Events.MANIFEST_PARSED, () => { if (autoplay) video.play().catch(() => {}) })
      hls.on(Hls.Events.ERROR, (_, data) => {
        if (!data?.fatal) return
        const isManifest = data.details === Hls.ErrorDetails.MANIFEST_LOAD_ERROR
          || data.details === Hls.ErrorDetails.MANIFEST_LOAD_TIMEOUT
          || data.details === Hls.ErrorDetails.MANIFEST_PARSING_ERROR

        if (isManifest) {
          if (networkRetries.current < 1) {
            networkRetries.current += 1
            hls.loadSource(url)
            return
          }
          fallback(data.response?.code === 404 ? translate('player.sourceGone') : translate('player.hlsError'))
          return
        }

        if (data.type === Hls.ErrorTypes.NETWORK_ERROR && networkRetries.current < 2) {
          networkRetries.current += 1
          hls.startLoad()
          return
        }
        if (data.type === Hls.ErrorTypes.MEDIA_ERROR && mediaRetries.current < 2) {
          mediaRetries.current += 1
          hls.recoverMediaError()
          return
        }
        fallback(data.response?.code === 404 ? translate('player.sourceGone') : translate('player.hlsError'))
      })
    } else if (isHls && video.canPlayType('application/vnd.apple.mpegurl')) {
      video.src = url
      if (autoplay) video.play().catch(() => {})
    } else {
      video.src = url
      video.load()
      if (autoplay) video.play().catch(() => {})
    }

    return () => {
      reportProgress(true)
      video.removeEventListener('play', onPlay)
      video.removeEventListener('pause', onPause)
      video.removeEventListener('timeupdate', onTime)
      video.removeEventListener('durationchange', onDuration)
      video.removeEventListener('loadedmetadata', onLoadedMeta)
      video.removeEventListener('progress', onProgressEvent)
      video.removeEventListener('waiting', onWaiting)
      video.removeEventListener('playing', onPlaying)
      video.removeEventListener('canplay', onCanPlay)
      video.removeEventListener('volumechange', onVolume)
      video.removeEventListener('error', onVideoError)
      if (hlsRef.current) {
        hlsRef.current.destroy()
        hlsRef.current = null
      }
      video.removeAttribute('src')
      video.load()
    }
  }, [sources, selected, reloadKey])

  useEffect(() => {
    const onFs = () => setFullscreen(Boolean(document.fullscreenElement))
    document.addEventListener('fullscreenchange', onFs)
    return () => document.removeEventListener('fullscreenchange', onFs)
  }, [])

  useEffect(() => {
    const onKey = (event) => {
      if (event.key === 'Escape') {
        if (languageMenuOpenRef.current) { setLanguageMenuOpen(false); return }
        if (episodesOpenRef.current) { setEpisodesOpen(false); return }
        if (!document.fullscreenElement) onClose()
      }
      if (event.key === ' ' || event.key === 'k') { event.preventDefault(); togglePlay() }
      if (event.key === 'ArrowRight') skip(10)
      if (event.key === 'ArrowLeft') skip(-10)
      if (event.key === 'f') toggleFullscreen()
      if (event.key === 'm') toggleMute()
      if (event.key === 'n' && nextEpisode) goNext()
      if (event.key === 's' && activeSkip) skipSegment()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  const togglePlay = () => {
    const video = videoRef.current
    if (!video) return
    if (video.paused) video.play().catch(() => {})
    else video.pause()
    showControls()
  }

  const skip = (amount) => {
    const video = videoRef.current
    if (!video) return
    const max = durationRef.current || video.duration || 0
    const next = Math.min(Math.max(0, (video.currentTime || 0) + amount), max || Infinity)
    video.currentTime = next
    setCurrentTime(next)
    showControls()
  }

  const activeSkip = activeSegment(segments, currentTime)
  const showNextEpisode = Boolean(
    nextEpisode && ((duration > 0 && duration - currentTime <= 25) || activeSkip?.type === 'credits'),
  )

  const skipSegment = () => {
    if (!activeSkip) return
    const video = videoRef.current
    const max = durationRef.current || video?.duration || activeSkip.start + 1
    const target = activeSkip.end == null ? max : activeSkip.end
    const next = Math.min(Math.max(activeSkip.start, target), max || Infinity)
    if (video) video.currentTime = next
    setCurrentTime(next)
    showControls()
  }

  const goToEpisode = (entry) => {
    if (!entry || !onSelectEpisode) return
    onProgressRef.current?.({ currentTime: videoRef.current?.currentTime || 0, duration: durationRef.current, item, season, episode })
    onSelectEpisode(entry.season, entry.episode)
  }

  const goNext = () => goToEpisode(nextEpisode)

  const toggleMute = () => {
    const video = videoRef.current
    if (!video) return
    video.muted = !video.muted
  }

  const handleVolume = (value) => {
    const video = videoRef.current
    if (!video) return
    const v = Number(value)
    video.volume = v
    video.muted = v === 0
  }

  const handleSeek = (value) => {
    const t = Number(value)
    setCurrentTime(t)
    const video = videoRef.current
    if (video) video.currentTime = t
  }

  const toggleFullscreen = async () => {
    const el = containerRef.current
    if (!el) return
    if (document.fullscreenElement) await document.exitFullscreen().catch(() => {})
    else await el.requestFullscreen().catch(() => {})
  }

  const retry = () => {
    setError('')
    setStatus('loading')
    setReloadKey((k) => k + 1)
  }

  const chooseLanguage = async (next) => {
    setLanguageMenuOpen(false)
    if (next === language) return
    saveSettings({ language: next })
    try { await ensureFullMetadata(item) } catch { /* conserva los metadatos actuales */ }
    showControls()
  }

  const displayTitle = titleOf(item)
  const subtitle = season && episode
    ? `T${season} · E${episode}${episodes[currentIndex]?.name ? ` · ${episodes[currentIndex].name}` : ''}`
    : t('player.movie')
  const skipLabel = activeSkip
    ? t(`player.skip.${activeSkip.type}`)
    : ''
  const progress = duration ? (currentTime / duration) * 100 : 0
  const bufferPct = duration ? (buffered / duration) * 100 : 0
  const VolumeIcon = muted || volume === 0 ? VolumeX : volume < 0.5 ? Volume1 : Volume2

  return (
    <div
      className={`player-overlay ${controlsVisible ? 'controls-visible' : 'controls-hidden'}`}
      ref={containerRef}
      onMouseMove={showControls}
      onMouseLeave={() => playing && setControlsVisible(false)}
    >
      <div className="player-stage">
        {backdropUrl(item.backdrop_path, 'w1280') && (
          <img className="player-bg" src={backdropUrl(item.backdrop_path, 'w1280')} alt="" />
        )}

        {status === 'loading' && (
          <div className="player-state">
            <Loader2 size={56} className="spin" />
          </div>
        )}

        {status === 'error' && (
          <div className="player-state error">
            <AlertTriangle size={42} />
            <h3>{t('player.cantPlay')}</h3>
            <p>{error}</p>
            <div className="player-state-actions">
              <button className="btn btn-primary" onClick={retry}>
                <RefreshCcw size={18} /> {t('app.retry')}
              </button>
              <button className="btn btn-ghost" onClick={onClose}>{t('detail.close')}</button>
            </div>
          </div>
        )}

        <video
          ref={videoRef}
          className="player-video"
          playsInline
          preload="metadata"
          poster={backdropUrl(item.backdrop_path, 'w1280') || undefined}
          style={{ display: status === 'ready' ? 'block' : 'none' }}
          onClick={togglePlay}
        />

        {status === 'ready' && waiting && (
          <div className="player-buffering"><Loader2 size={56} className="spin" /></div>
        )}

        {status === 'ready' && (
          <div className="player-chrome" onClick={(e) => { if (e.target === e.currentTarget) togglePlay() }}>
            <div className="player-topbar" onClick={(e) => e.stopPropagation()}>
              <button className="player-back" onClick={onClose}><ArrowLeft size={28} /></button>
              <div className="player-title">
                <strong>{displayTitle}</strong>
                <span>{subtitle}</span>
              </div>
            </div>

            {episodesOpen && type === 'tv' && (
              <div className="player-episodes-backdrop" onClick={() => setEpisodesOpen(false)} />
            )}

            {episodesOpen && type === 'tv' && (
              <aside
                className="player-episodes-panel"
                onClick={(event) => event.stopPropagation()}
                onKeyDown={(event) => { if (event.key === 'Escape') setEpisodesOpen(false) }}
              >
                <div className="pep-head">
                  <div className="pep-title">
                    <button className="pep-close" onClick={() => setEpisodesOpen(false)} aria-label={t('player.closeEpisodes')}>
                      <X size={20} />
                    </button>
                    <div>
                      <span className="pep-kicker">{displayTitle}</span>
                      <h3>{t('player.episodes')}</h3>
                    </div>
                  </div>
                  <div className="pep-seasons-wrap">
                    {seasons.length > 4 && (
                      <button className="pep-seasons-nav prev" onClick={() => scrollSeasons(-1)} disabled={!seasonScroll.left} aria-label={t('player.prevSeasons')}>
                        <ChevronLeft size={18} />
                      </button>
                    )}
                    <div className="pep-seasons" ref={seasonsRef} role="tablist" aria-label={t('player.seasons')} onScroll={updateSeasonNav}>
                      {seasons.map((value) => (
                        <button key={value} role="tab" aria-selected={value === panelSeason} className={`pep-season ${value === panelSeason ? 'active' : ''}`} onClick={() => setPanelSeason(value)}>
                          T{value}
                        </button>
                      ))}
                    </div>
                    {seasons.length > 4 && (
                      <button className="pep-seasons-nav next" onClick={() => scrollSeasons(1)} disabled={!seasonScroll.right} aria-label={t('player.nextSeasons')}>
                        <ChevronRight size={18} />
                      </button>
                    )}
                  </div>
                </div>

                <div className="pep-list">
                  {panelEpisodes.map((entry) => {
                    const active = entry.season === Number(season) && entry.episode === Number(episode)
                    const still = entry.still_path
                      ? imageUrl(entry.still_path, 'w500')
                      : item.poster_path ? imageUrl(item.poster_path, 'w185') : null
                    return (
                      <button key={`${entry.season}-${entry.episode}`} className={`pep-item ${active ? 'active' : ''}`} onClick={() => { goToEpisode(entry); setEpisodesOpen(false) }}>
                        <div className="pep-thumb">
                          {still ? <img src={still} alt="" loading="lazy" /> : <div className="pep-thumb-fallback"><Play size={18} /></div>}
                          <span className="pep-item-play"><Play size={15} fill="currentColor" /></span>
                          {active && <span className="pep-playing"><span /> {t('player.playing')}</span>}
                        </div>
                        <div className="pep-info">
                          <div className="pep-item-head">
                            <strong>{entry.episode}. {entry.name || t('detail.episode', { n: entry.episode })}</strong>
                            {entry.runtime > 0 && <span>{entry.runtime} min</span>}
                          </div>
                          <p>{entry.overview || t('player.noDescription')}</p>
                        </div>
                      </button>
                    )
                  })}
                </div>

                <div className="pep-foot">
                  <span>{t('hero.episodes', { n: panelEpisodes.length })} · T{panelSeason}</span>
                  {nextEpisode && (
                    <button onClick={() => { goNext(); setEpisodesOpen(false) }}>
                      {t('player.next')} <SkipForward size={15} />
                    </button>
                  )}
                </div>
              </aside>
            )}

            {(activeSkip || showNextEpisode) && (
              <div className="player-skip-area">
                {activeSkip && (
                  <button className="player-skip-btn" onClick={skipSegment}>
                    <span>{skipLabel}</span>
                    <SkipForward size={19} />
                  </button>
                )}
                {showNextEpisode && (
                  <button className="player-skip-btn next" onClick={goNext}>
                    <span>{t('player.nextEpisode')}</span>
                    <SkipForward size={19} />
                  </button>
                )}
              </div>
            )}

            <div className="player-center-controls">
              <button className="player-center-btn" onClick={() => skip(-10)} aria-label={t('player.back10')}>
                <RotateCcw size={34} />
                <span>10</span>
              </button>
              <button className="player-center-btn play" onClick={togglePlay} aria-label={playing ? t('player.pause') : t('hero.play')}>
                {playing ? <Pause size={44} fill="currentColor" /> : <Play size={44} fill="currentColor" />}
              </button>
              <button className="player-center-btn" onClick={() => skip(10)} aria-label={t('player.forward10')}>
                <RotateCw size={34} />
                <span>10</span>
              </button>
            </div>

            <div className="player-bottombar" onClick={(e) => e.stopPropagation()}>
              <div className="player-seek">
                <div className="player-seek-track">
                  <div className="player-seek-buffer" style={{ width: `${bufferPct}%` }} />
                  <div className="player-seek-progress" style={{ width: `${progress}%` }} />
                </div>
                <input
                  className="player-seek-input"
                  type="range"
                  min={0}
                  max={duration || 0}
                  step={0.1}
                  value={currentTime}
                  onMouseDown={() => { seekingRef.current = true; setSeeking(true) }}
                  onMouseUp={() => { seekingRef.current = false; setSeeking(false) }}
                  onTouchStart={() => { seekingRef.current = true; setSeeking(true) }}
                  onTouchEnd={() => { seekingRef.current = false; setSeeking(false) }}
                  onChange={(e) => handleSeek(e.target.value)}
                  aria-label={t('player.progress')}
                />
              </div>

              <div className="player-controls-row">
                <div className="player-controls-left">
                  <button className="player-ctrl" onClick={togglePlay} aria-label={playing ? t('player.pause') : t('hero.play')}>
                    {playing ? <Pause size={28} fill="currentColor" /> : <Play size={28} fill="currentColor" />}
                  </button>
                  <button className="player-ctrl" onClick={() => skip(-10)} aria-label={t('player.back10')}><RotateCcw size={24} /></button>
                  <button className="player-ctrl" onClick={() => skip(10)} aria-label={t('player.forward10')}><RotateCw size={24} /></button>

                  <div className="player-volume">
                    <button className="player-ctrl" onClick={toggleMute} aria-label={muted ? t('hero.unmute') : t('hero.mute')}>
                      <VolumeIcon size={24} />
                    </button>
                    <input className="player-volume-slider" type="range" min={0} max={1} step={0.05} value={muted ? 0 : volume} onChange={(e) => handleVolume(e.target.value)} aria-label={t('player.volume')} />
                  </div>

                  <div className="player-time">
                    <span>{formatTime(currentTime)}</span>
                    <span className="player-time-sep">/</span>
                    <span>{formatTime(duration)}</span>
                  </div>
                </div>

                <div className="player-controls-right">
                  <div className="player-language" ref={languageMenuRef} onClick={(e) => e.stopPropagation()}>
                    <button className={`player-ctrl player-lang-trigger ${languageMenuOpen ? 'active' : ''}`} onClick={() => setLanguageMenuOpen((open) => !open)} aria-label={t('player.languageTitle')} title={t('player.languageTitle')} aria-expanded={languageMenuOpen}>
                      <Languages size={24} />
                      <span>{language.toUpperCase()}</span>
                    </button>
                    {languageMenuOpen && (
                      <div className="player-lang-menu" role="menu" aria-label={t('player.language')}>
                        <div className="player-lang-menu-title">{t('player.language')}</div>
                        {['pt', 'es', 'en'].map((code) => (
                          <button key={code} type="button" role="menuitemradio" aria-checked={code === language} className={`player-lang-option ${code === language ? 'active' : ''}`} onClick={() => chooseLanguage(code)}>
                            <span>{t(`lang.${code}`)}</span>
                            {code === language && <Check size={16} />}
                          </button>
                        ))}
                        <div className="player-lang-menu-hint">{t('player.languageHint')}</div>
                      </div>
                    )}
                  </div>
                  {type === 'tv' && episodes.length > 0 && onSelectEpisode && (
                    <button className={`player-ctrl player-episodes-trigger ${episodesOpen ? 'active' : ''}`} onClick={() => setEpisodesOpen((open) => !open)} aria-label={t('player.chooseEpisode')} title={t('player.episodes')}>
                      <ListVideo size={24} />
                    </button>
                  )}
                  {nextEpisode && (
                    <button className="player-ctrl" onClick={goNext} aria-label={t('player.nextEpisode')} title={t('player.nextEpisodeTitle')}>
                      <SkipForward size={24} />
                    </button>
                  )}
                  <button className="player-ctrl" onClick={toggleFullscreen} aria-label={fullscreen ? t('player.exitFullscreen') : t('player.fullscreen')}>
                    {fullscreen ? <Minimize size={24} /> : <Maximize size={24} />}
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
