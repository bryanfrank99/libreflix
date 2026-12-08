import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import Header from './components/Header'
import Hero from './components/Hero'
import ContentRow from './components/ContentRow'
import DetailModal from './components/DetailModal'
import Player from './components/Player'
import SearchOverlay from './components/SearchOverlay'
import { AdsterraBanner, AdsterraNative } from './ads/AdsterraSlots'
import { ADSTERRA } from './ads/adsterra'
import {
  buildRows,
  continueKeyOf,
  enrichCatalog,
  ensureFullMetadata,
  findEpisode,
  freshContinueEntry,
  keyOf,
  loadCatalog,
  mediaType,
  titleOf,
} from './api/catalog'
import { loadSettings, subscribeSettings } from './config'
import { translate, useT } from './i18n'
import { useLocalStorage } from './hooks/useLocalStorage'

const EMPTY_CATALOG = { movies: [], series: [], all: [], byId: new Map() }
const EMPTY_ROWS = { top: [], movies: [], series: [], vidara: [], doodstream: [], recent: [] }

function toStorable(item) {
  if (!item?.id) return null
  return {
    id: item.id,
    media_type: mediaType(item),
    title: titleOf(item),
    original_title: item.original_title || null,
    name: item.name || null,
    original_name: item.original_name || null,
    year: item.year ?? null,
    poster_path: item.poster_path || null,
    backdrop_path: item.backdrop_path || null,
    backdropIsPoster: Boolean(item.backdropIsPoster),
    overview: item.overview || null,
    vote_average: item.vote_average ?? null,
    genre_ids: Array.isArray(item.genre_ids) ? item.genre_ids : [],
    release_date: item.release_date || null,
    first_air_date: item.first_air_date || null,
  }
}

export default function App() {
  const t = useT()
  const [view, setView] = useState('home')
  const [scrolled, setScrolled] = useState(false)
  const [catalog, setCatalog] = useState(EMPTY_CATALOG)
  const [rows, setRows] = useState(EMPTY_ROWS)
  const [hero, setHero] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [selected, setSelected] = useState(null)
  const [playing, setPlaying] = useState(null)
  const [searchOpen, setSearchOpen] = useState(false)
  const [, forceMetadataRefresh] = useState(0)
  const [myList, setMyList] = useLocalStorage('libreflix.mylist', [])
  const [continueWatching, setContinueWatching] = useLocalStorage('libreflix.continue', [])
  const [feedbackMap, setFeedbackMap] = useLocalStorage('libreflix.feedback', {})

  const progressStateRef = useRef({ key: '', lastProgress: 0 })

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 40)
    onScroll()
    window.addEventListener('scroll', onScroll, { passive: true })
    return () => window.removeEventListener('scroll', onScroll)
  }, [])

  const enrichAbortRef = useRef(null)

  const load = useCallback(async () => {
    enrichAbortRef.current?.abort()
    const controller = new AbortController()
    enrichAbortRef.current = controller

    setLoading(true)
    setError('')
    try {
      const next = await loadCatalog()
      if (controller.signal.aborted) return

      setCatalog(next)
      setRows(buildRows(next))
      const best = [...next.all].sort((a, b) =>
        (b.popularity || b.vote_average || 0) - (a.popularity || a.vote_average || 0),
      )[0]
      setHero((current) => {
        const currentFresh = current && next.byId.get(keyOf(current))
        return currentFresh || best || null
      })
      setLoading(false)

      enrichCatalog(next, {
        signal: controller.signal,
        concurrency: 10,
        onProgress: () => {
          if (controller.signal.aborted) return
          setCatalog({ ...next })
          setRows(buildRows(next))
          forceMetadataRefresh((value) => value + 1)
        },
      }).then(() => {
        if (controller.signal.aborted) return
        setCatalog({ ...next })
        setRows(buildRows(next))
        forceMetadataRefresh((value) => value + 1)
      }).catch(() => {})

      if (best) void ensureFullMetadata(best).then(() => {
        if (controller.signal.aborted) return
        forceMetadataRefresh((value) => value + 1)
      })
    } catch (err) {
      if (!controller.signal.aborted) setError(err.message || translate('app.loadError'))
    } finally {
      if (!controller.signal.aborted) setLoading(false)
    }
  }, [])

  useEffect(() => { load() }, [load])
  useEffect(() => () => enrichAbortRef.current?.abort(), [])

  const tmdbConfigRef = useRef((() => {
    const { tmdbToken, language } = loadSettings()
    return `${tmdbToken}|${language}`
  })())
  useEffect(() => subscribeSettings((event) => {
    const settings = event?.detail || loadSettings()
    const signature = `${settings.tmdbToken}|${settings.language}`
    if (signature === tmdbConfigRef.current) return
    tmdbConfigRef.current = signature
    load()
  }), [load])

  const myListKeys = useMemo(() => myList.map(keyOf), [myList])
  const myListItems = useMemo(
    () => myList.map((entry) => catalog.byId.get(keyOf(entry)) || entry).filter(Boolean),
    [myList, catalog],
  )

  const continueItems = useMemo(() => continueWatching
    .filter((entry) => entry?.id && mediaType(entry) && entry.progress > 0 && entry.duration > 0)
    .filter((entry) => entry.progress / entry.duration < 0.95)
    .map((entry) => freshContinueEntry(catalog, entry) || entry)
    .filter(Boolean)
    .sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0)), [continueWatching, catalog])

  const toggleList = useCallback((item) => {
    const minimal = toStorable(item)
    if (!minimal) return
    setMyList((current) => {
      const key = keyOf(minimal)
      return current.some((entry) => keyOf(entry) === key)
        ? current.filter((entry) => keyOf(entry) !== key)
        : [minimal, ...current.filter((entry) => keyOf(entry) !== key)]
    })
  }, [setMyList])

  const upsertContinueWatching = useCallback((entry) => {
    const key = continueKeyOf(entry, entry.season, entry.episode)
    setContinueWatching((current) => [
      entry,
      ...current.filter((item) => continueKeyOf(item, item.season, item.episode) !== key),
    ].slice(0, 20))
  }, [setContinueWatching])

  const removeContinueWatching = useCallback((item) => {
    const key = continueKeyOf(item, item.season, item.episode)
    setContinueWatching((current) => current.filter(
      (entry) => continueKeyOf(entry, entry.season, entry.episode) !== key,
    ))
  }, [setContinueWatching])

  const openPlay = useCallback(async (item, season, episode) => {
    try {
      await ensureFullMetadata(item)
      forceMetadataRefresh((value) => value + 1)
    } catch {
      // Abrimos el reproductor igual; la resoluci?n de fuentes tiene su propio manejo de errores.
    }
    const isSeries = mediaType(item) === 'tv'
    const firstEpisode = isSeries ? item.episodes?.[0] : null
    const requestedSeason = season ?? item?.season
    const requestedEpisode = episode ?? item?.episode
    const saved = continueWatching.find((entry) =>
      continueKeyOf(entry, entry.season, entry.episode)
        === continueKeyOf(item, requestedSeason, requestedEpisode),
    )

    let playSeason = requestedSeason ?? saved?.season ?? firstEpisode?.season
    let playEpisode = requestedEpisode ?? saved?.episode ?? firstEpisode?.episode
    if (isSeries && !findEpisode(item, playSeason, playEpisode)) {
      playSeason = firstEpisode?.season
      playEpisode = firstEpisode?.episode
    }

    const requestedSameEpisode = requestedSeason == null || requestedEpisode == null
      || (Number(requestedSeason) === Number(saved?.season) && Number(requestedEpisode) === Number(saved?.episode))
    const startAt = saved?.progress > 15 && requestedSameEpisode ? saved.progress : 0
    progressStateRef.current = {
      key: continueKeyOf(item, playSeason, playEpisode),
      lastProgress: startAt,
    }

    setPlaying({ item, season: playSeason, episode: playEpisode, startAt })
  }, [continueWatching])

  const openInfo = useCallback(async (item) => {
    await ensureFullMetadata(item)
    forceMetadataRefresh((value) => value + 1)
    setSelected(item)
  }, [])

  const reportProgress = useCallback(({ currentTime, duration, item, season, episode }) => {
    const base = item
    const progress = Math.floor(currentTime || 0)
    const dur = Math.floor(duration || 0)
    if (!base?.id || dur <= 0 || progress < 1) return

    const type = mediaType(base)
    const playedSeason = type === 'tv' ? Number(season || 0) : 0
    const playedEpisode = type === 'tv' ? Number(episode || 0) : 0
    const key = continueKeyOf(base, playedSeason, playedEpisode)

    const state = progressStateRef.current
    if (state.key !== key) progressStateRef.current = { key, lastProgress: progress }
    else progressStateRef.current.lastProgress = progress

    const completed = progress / dur >= 0.95
    const entry = {
      ...toStorable(base),
      season: playedSeason,
      episode: playedEpisode,
      progress,
      duration: dur,
      updatedAt: Date.now(),
    }

    if (completed) removeContinueWatching(entry)
    else upsertContinueWatching(entry)
  }, [removeContinueWatching, upsertContinueWatching])

  const setReaction = useCallback((item, reaction) => {
    if (!item?.id) return
    const key = keyOf(item)
    setFeedbackMap((current) => {
      const next = { ...(current || {}) }
      if (next[key] === reaction) delete next[key]
      else next[key] = reaction
      return next
    })
  }, [setFeedbackMap])

  const heroInList = hero ? myListKeys.includes(keyOf(hero)) : false

  const visibleRows = useMemo(() => {
    const baseRows = [
      ['row.continueWatching', continueItems],
      ['row.top10', rows.top],
      ['row.moviesAvailable', rows.movies],
      ['row.seriesAvailable', rows.series],
      ['row.recent', rows.recent],
    ]

    const onlyType = (type) => baseRows.map(([key, items]) => [
      key,
      items.filter((item) => mediaType(item) === type),
    ])

    const byView = {
      home: baseRows,
      series: onlyType('tv'),
      movies: onlyType('movie'),
      new: [baseRows[0], baseRows[1], baseRows[4], baseRows[2], baseRows[3]],
      mylist: [['nav.mylist', myListItems]],
    }
    return byView[view] || byView.home
  }, [view, rows, myListItems, continueItems])

  const showHero = view !== 'mylist'

  return (
    <div className="app">
      <Header
        view={view}
        onNavigate={setView}
        onSearch={() => setSearchOpen(true)}
        scrolled={scrolled}
      />

      {showHero && (
        <Hero
          item={hero}
          onPlay={(item) => openPlay(item)}
          onInfo={openInfo}
          onList={toggleList}
          inList={heroInList}
        />
      )}

      <main className={`catalog ${showHero ? 'overlaps-hero' : 'page-top'}`}>
        {loading && <div className="catalog-state">{t('app.loading')}</div>}

        {!loading && error && (
          <div className="catalog-state error">
            <h2>{t('app.loadError')}</h2>
            <p>{error}</p>
            <div className="catalog-state-actions">
              <button className="btn btn-primary" onClick={load}>{t('app.retry')}</button>
            </div>
          </div>
        )}

        {!loading && !error && view === 'mylist' && myListItems.length === 0 && (
          <div className="catalog-state">
            <h2>{t('app.emptyListTitle')}</h2>
            <p>{t('app.emptyListText')}</p>
          </div>
        )}

        <div className="adsterra-inline-block">
          <AdsterraBanner size="728x90" />
          <AdsterraBanner size="320x50" />
        </div>

        {!error && visibleRows.map(([key, items], index) => (
          <div key={key} className="catalog-row-block">
            <ContentRow
              title={t(key)}
              items={items}
              onSelect={openInfo}
              onPlay={(item) => openPlay(item)}
              onList={toggleList}
              myList={myListKeys}
              ranked={key === 'row.top10'}
            />
            {(index === 0 || index === 2) && (
              <div className="adsterra-inline-block">
                <AdsterraBanner size="300x250" />
                <AdsterraBanner size="468x60" />
                <AdsterraBanner size="300x250" />
              </div>
            )}
          </div>
        ))}
      </main>
      <div className="adsterra-inline-block">
        <AdsterraBanner size="728x90" />
        <AdsterraBanner size="468x60" />
      </div>

      <footer className="adsterra-footer">
        <div className="adsterra-footer-inner">
          <div className="adsterra-footer-banners">
            <AdsterraBanner size="300x250" />
            <AdsterraBanner size="320x50" />
            <AdsterraBanner size="160x300" />
            <AdsterraBanner size="300x250" />
            <AdsterraBanner size="160x600" />
          </div>
          <AdsterraNative />
          <AdsterraBanner size="728x90" />
        </div>
      </footer>

      <div className="adsterra-sticky-bottom" aria-label="Publicidad">
        <AdsterraBanner size="320x50" />
        <AdsterraBanner size="468x60" />
        <a className="adsterra-smartlink" href={ADSTERRA.smartlink} target="_blank" rel="noreferrer noopener sponsored">Abrir oferta</a>
        <button className="adsterra-close" type="button" onClick={(e)=> e.currentTarget.parentElement.style.display='none'} aria-label="Cerrar">×</button>
      </div>
      {selected && (
        <DetailModal
          item={selected}
          catalog={catalog}
          onClose={() => setSelected(null)}
          onPlay={(item, season, episode) => openPlay(item, season, episode)}
          onList={toggleList}
          onSelect={openInfo}
          inList={myListKeys.includes(keyOf(selected))}
          myList={myListKeys}
          feedback={feedbackMap[keyOf(selected)] || null}
          onFeedback={(reaction) => setReaction(selected, reaction)}
        />
      )}

      {playing && (
        <Player
          item={playing.item}
          season={playing.season}
          episode={playing.episode}
          startAt={playing.startAt || 0}
          onClose={() => setPlaying(null)}
          onSelectEpisode={(nextSeason, nextEpisode) => {
            progressStateRef.current = {
              key: continueKeyOf(playing.item, nextSeason, nextEpisode),
              lastProgress: 0,
            }
            setPlaying((current) => current && ({
              ...current,
              season: nextSeason,
              episode: nextEpisode,
              startAt: 0,
            }))
          }}
          onProgress={reportProgress}
        />
      )}

      {searchOpen && (
        <SearchOverlay
          catalog={catalog}
          onClose={() => setSearchOpen(false)}
          onSelect={openInfo}
          onPlay={(item) => openPlay(item)}
          onList={toggleList}
          myList={myListKeys}
        />
      )}
    </div>
  )
}
