import { useEffect, useState } from 'react'
import { Check, Clapperboard, Info, Play, Plus, Volume2, VolumeX } from 'lucide-react'
import {
  backdropUrl,
  genreNames,
  logoUrl,
  matchOf,
  mediaType,
  runtimeOf,
  titleOf,
  yearOf,
} from '../api/catalog'
import { useT } from '../i18n'

export default function Hero({ item, onPlay, onInfo, onList, inList }) {
  const t = useT()
  const [trailerOpen, setTrailerOpen] = useState(false)
  const [muted, setMuted] = useState(true)

  useEffect(() => {
    setTrailerOpen(false)
    setMuted(true)
  }, [item?.id])

  if (!item) {
    return (
      <section className="hero hero-empty">
        <div className="hero-shimmer" />
      </section>
    )
  }

  const type = mediaType(item)
  const match = matchOf(item)
  const genres = genreNames(item).slice(0, 3)
  const logo = item.logo_path ? logoUrl(item.logo_path, 'w500') : null
  const trailer = item.trailer
  const availability = type === 'tv'
    ? t('hero.episodes', { n: item.episodes?.length || 0 })
    : t('hero.movie')
  const duration = type === 'tv'
    ? t('hero.seasons', { n: item.number_of_seasons || item.seasons?.length || 1 })
    : runtimeOf(item)
  const trailerSrc = trailer
    ? `https://www.youtube.com/embed/${trailer.key}?autoplay=1&mute=${muted ? 1 : 0}&controls=0&loop=1&playlist=${trailer.key}&rel=0&modestbranding=1`
    : ''

  return (
    <section className="hero">
      <div className={`hero-backdrop ${item.backdropIsPoster ? 'poster-source' : ''}`}>
        {item.backdrop_path ? (
          <img src={backdropUrl(item.backdrop_path, 'w1280')} alt="" />
        ) : (
          <div className="hero-fallback" />
        )}
        {trailerOpen && trailerSrc && (
          <iframe
            key={`${trailer.key}-${muted}`}
            className="hero-trailer"
            src={trailerSrc}
            title={t('hero.trailerTitle', { title: titleOf(item) })}
            allow="autoplay; encrypted-media"
            referrerPolicy="strict-origin-when-cross-origin"
          />
        )}
      </div>
      <div className="hero-vignette" />
      <div className="hero-bottom-fade" />

      <div className="hero-content">
        <div className="hero-badge">{t('hero.badge')}</div>

        {logo ? (
          <img className="hero-logo" src={logo} alt={titleOf(item)} />
        ) : (
          <h1 className="hero-title">{titleOf(item)}</h1>
        )}

        {item.tagline && <p className="hero-tagline">{item.tagline}</p>}

        <div className="hero-meta">
          {match != null && <span className="match">{t('hero.match', { n: match })}</span>}
          <span>{yearOf(item)}</span>
          <span className="rating-pill">{item.contentRating || '16+'}</span>
          <span>{duration}</span>
          <span className="hd-pill">HD</span>
        </div>

        <p className="hero-overview">{item.overview || availability}</p>

        <div className="hero-actions">
          <button className="btn btn-primary" onClick={() => onPlay(item)}>
            <Play size={22} fill="currentColor" /> {t('hero.play')}
          </button>
          <button className="btn btn-ghost" onClick={() => onInfo(item)}>
            <Info size={22} /> {t('hero.info')}
          </button>
          <button
            className={`hero-list-button ${inList ? 'added' : ''}`}
            onClick={() => onList(item)}
            title={inList ? t('hero.removeList') : t('hero.addList')}
            aria-label={inList ? t('hero.removeList') : t('hero.addList')}
          >
            {inList ? <Check size={22} /> : <Plus size={22} />}
          </button>
          {trailer && (
            <button
              className="hero-trailer-button"
              onClick={() => setTrailerOpen((open) => !open)}
              title={trailerOpen ? t('hero.closeTrailer') : t('hero.openTrailer')}
            >
              <Clapperboard size={20} />
              <span>{trailerOpen ? t('hero.closeTrailer') : t('hero.trailer')}</span>
            </button>
          )}
        </div>

        <div className="hero-footer-meta">
          {genres.length > 0 && <div className="hero-genres">{genres.map((genre) => <span key={genre}>{genre}</span>)}</div>}
          {(item.providers || []).length > 0 && (
            <div className="hero-providers">{item.providers.join(' · ')}</div>
          )}
        </div>
      </div>

      {trailerOpen && trailer && (
        <button
          className="hero-mute"
          onClick={() => setMuted((value) => !value)}
          title={muted ? t('hero.unmute') : t('hero.mute')}
          aria-label={muted ? t('hero.unmuteTrailer') : t('hero.muteTrailer')}
        >
          {muted ? <VolumeX size={20} /> : <Volume2 size={20} />}
        </button>
      )}
    </section>
  )
}
