import { useEffect, useState } from 'react'
import {
  Check, ChevronDown, Clapperboard, Play, Plus, Star, ThumbsDown, ThumbsUp, Volume2, VolumeX, X,
} from 'lucide-react'
import {
  backdropUrl,
  castNames,
  contentRatingOf,
  genreNames,
  imageUrl,
  logoUrl,
  matchOf,
  mediaType,
  runtimeOf,
  similarItemsOf,
  titleOf,
  yearOf,
} from '../api/catalog'
import { localeOf, useT } from '../i18n'
import ContentRow from './ContentRow'
import { AdsterraBanner, AdsterraNative } from '../ads/AdsterraSlots'

function notFuture(date) {
  if (!date) return true
  const value = new Date(date)
  return Number.isNaN(value.getTime()) ? true : value <= new Date()
}

function formatDate(date, locale) {
  if (!date) return ''
  const value = new Date(date)
  return Number.isNaN(value.getTime())
    ? ''
    : value.toLocaleDateString(locale, { day: '2-digit', month: 'short', year: 'numeric' })
}

function money(value, locale) {
  if (!value) return null
  return new Intl.NumberFormat(locale, { style: 'currency', currency: 'USD', maximumFractionDigits: 0 }).format(value)
}

export default function DetailModal({
  item, catalog, onClose, onPlay, onList, onSelect, inList, myList, feedback, onFeedback,
}) {
  const t = useT()
  const locale = localeOf()
  const type = mediaType(item)
  const [season, setSeason] = useState(() => item.seasons?.[0]?.season_number ?? 1)
  const [trailerOpen, setTrailerOpen] = useState(false)
  const [muted, setMuted] = useState(true)

  useEffect(() => {
    setSeason(item.seasons?.[0]?.season_number ?? 1)
    setTrailerOpen(false)
    setMuted(true)
  }, [item.id])

  useEffect(() => {
    const onKey = (event) => event.key === 'Escape' && onClose()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  const seasons = (item.seasons || []).filter((entry) => entry.episodes?.some((ep) => notFuture(ep.air_date)))
  const seasonEpisodes = (item.episodes || []).filter((entry) =>
    entry.season === season && notFuture(entry.air_date),
  )
  const firstEpisode = seasonEpisodes[0]
  const providers = item.providers || []
  const logo = item.logo_path ? logoUrl(item.logo_path, 'w500') : null
  const trailer = item.trailer
  const match = matchOf(item)
  const genres = genreNames(item)
  const cast = item.cast || []
  const crew = item.crew || []
  const creators = item.created_by || []
  const similar = similarItemsOf(catalog, item, 12)
  const facts = [
    creators.length > 0 && [t('fact.createdBy'), creators.map((person) => person.name).join(', ')],
    item.status && [t('fact.status'), item.status],
    type === 'tv'
      && [t('fact.seasons'), `${item.number_of_seasons || seasons.length || 1} (${t('hero.episodes', { n: item.episodes?.length || 0 })})`],
    type === 'movie' && [t('fact.runtime'), runtimeOf(item)],
    [t('fact.rating'), item.contentRating || contentRatingOf(item)],
    item.production_companies?.length > 0
      && [t('fact.production'), item.production_companies.slice(0, 3).map((company) => company.name).join(', ')],
    money(item.budget, locale) && [t('fact.budget'), money(item.budget, locale)],
  ].filter(Boolean)

  const play = () => {
    if (type === 'tv' && firstEpisode) onPlay(item, firstEpisode.season, firstEpisode.episode)
    else if (type !== 'tv') onPlay(item)
  }

  const trailerSrc = trailer
    ? `https://www.youtube.com/embed/${trailer.key}?autoplay=1&mute=${muted ? 1 : 0}&controls=0&loop=1&playlist=${trailer.key}&rel=0&modestbranding=1`
    : ''

  return (
    <div className="modal-backdrop" onMouseDown={onClose}>
      <div className="detail-modal" onMouseDown={(event) => event.stopPropagation()}>
        <button className="modal-close" onClick={onClose} aria-label={t('detail.close')}><X size={22} /></button>

        <div className="detail-hero">
          {item.backdrop_path ? (
            <img
              className={item.backdropIsPoster ? 'poster-source' : ''}
              src={backdropUrl(item.backdrop_path, 'w1280')}
              alt=""
            />
          ) : (
            <div className="hero-fallback" />
          )}
          {trailerOpen && trailerSrc && (
            <iframe
              key={`${trailer.key}-${muted}`}
              className="detail-trailer"
              src={trailerSrc}
              title={t('hero.trailerTitle', { title: titleOf(item) })}
              allow="autoplay; encrypted-media"
              referrerPolicy="strict-origin-when-cross-origin"
            />
          )}
          <div className="detail-hero-fade" />

          <div className="detail-hero-content">
            {logo ? <img className="detail-logo" src={logo} alt={titleOf(item)} /> : <h2>{titleOf(item)}</h2>}
            {item.tagline && <p className="detail-tagline">{item.tagline}</p>}

            <div className="detail-actions">
              <button className="btn btn-primary" onClick={play} disabled={type === 'tv' && !firstEpisode}>
                <Play size={20} fill="currentColor" /> {t('hero.play')}
              </button>
              {trailer && (
                <button
                  className={`btn btn-ghost detail-trailer-toggle ${trailerOpen ? 'active' : ''}`}
                  onClick={() => setTrailerOpen((open) => !open)}
                >
                  <Clapperboard size={20} /> {trailerOpen ? t('hero.closeTrailer') : t('hero.trailer')}
                </button>
              )}
              <button
                className={`detail-round ${inList ? 'added' : ''}`}
                onClick={() => onList(item)}
                title={inList ? t('hero.removeList') : t('hero.addList')}
                aria-label={inList ? t('hero.removeList') : t('hero.addList')}
              >
                {inList ? <Check size={20} /> : <Plus size={20} />}
              </button>
              {onFeedback && (
                <>
                  <button
                    className={`detail-round feedback like ${feedback === 'like' ? 'active' : ''}`}
                    onClick={() => onFeedback('like')}
                    title={t('detail.like')}
                    aria-label={t('detail.like')}
                    aria-pressed={feedback === 'like'}
                  >
                    <ThumbsUp size={20} />
                  </button>
                  <button
                    className={`detail-round feedback dislike ${feedback === 'dislike' ? 'active' : ''}`}
                    onClick={() => onFeedback('dislike')}
                    title={t('detail.dislike')}
                    aria-label={t('detail.dislike')}
                    aria-pressed={feedback === 'dislike'}
                  >
                    <ThumbsDown size={20} />
                  </button>
                </>
              )}
              {trailerOpen && trailer && (
                <button
                  className="detail-mute"
                  onClick={() => setMuted((value) => !value)}
                  aria-label={muted ? t('hero.unmute') : t('hero.mute')}
                >
                  {muted ? <VolumeX size={20} /> : <Volume2 size={20} />}
                </button>
              )}
            </div>

            <div className="detail-meta">
              {match != null && <span className="match">{t('hero.match', { n: match })}</span>}
              <span>{yearOf(item)}</span>
              <span className="rating-pill">{item.contentRating || contentRatingOf(item)}</span>
              <span>{type === 'tv' ? t('hero.seasons', { n: seasons.length || 1 }) : runtimeOf(item)}</span>
              <span className="hd-pill">HD</span>
              {item.vote_average > 0 && (
                <span className="card-rating"><Star size={13} fill="currentColor" /> {item.vote_average.toFixed(1)}</span>
              )}
              {providers.length > 0 && <span className="hd-pill">{providers.join(' · ')}</span>}
            </div>

            <p className="detail-overview">{item.overview || t('detail.noSynopsis')}</p>
          </div>
        </div>

        <div className="detail-body">
          {type === 'tv' && seasons.length > 0 && (
            <div className="detail-section">
              <div className="season-header">
                <h3>{t('detail.episodes')}</h3>
                <div className="select-wrap">
                  <select value={season} onChange={(event) => setSeason(Number(event.target.value))}>
                    {seasons.map((entry) => (
                      <option key={entry.id} value={entry.season_number}>
                        {entry.name || t('detail.season', { n: entry.season_number })}
                      </option>
                    ))}
                  </select>
                  <ChevronDown size={15} />
                </div>
              </div>

              <div className="episode-list">
                {seasonEpisodes.map((episode) => {
                  const still = episode.still_path
                    ? imageUrl(episode.still_path, 'w500')
                    : item.poster_path ? imageUrl(item.poster_path, 'w185') : null
                  return (
                    <button
                      className="episode-item"
                      key={`${episode.season}-${episode.episode}`}
                      onClick={() => onPlay(item, episode.season, episode.episode)}
                    >
                      <span className="episode-number">{episode.episode}</span>
                      <div className="episode-thumb">
                        {still ? <img src={still} alt="" loading="lazy" /> : <div className="hero-fallback" />}
                        <span className="episode-play"><Play size={16} fill="currentColor" /></span>
                      </div>
                      <div className="episode-text">
                        <div className="episode-title-row">
                          <strong>{episode.name || t('detail.episode', { n: episode.episode })}</strong>
                          <span>{formatDate(episode.air_date, locale)}</span>
                        </div>
                        <p>{episode.overview || t('detail.servers', { n: episode.servers.length, s: episode.season, e: episode.episode })}</p>
                        {episode.runtime > 0 && <small className="episode-runtime">{episode.runtime} min</small>}
                      </div>
                    </button>
                  )
                })}
              </div>
            </div>
          )}

          {cast.length > 0 && (
            <div className="detail-section">
              <h3>{t('detail.cast')}</h3>
              <div className="cast-list">
                {cast.slice(0, 12).map((person) => (
                  <div className="cast-item" key={`${person.id}-${person.character}`}>
                    <div className="cast-avatar">
                      {person.profile_path
                        ? <img src={imageUrl(person.profile_path, 'w185')} alt="" loading="lazy" />
                        : <span>{person.name?.[0] || '?'}</span>}
                    </div>
                    <strong>{person.name}</strong>
                    <small>{person.character}</small>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="detail-ad-block">
            <AdsterraBanner size="300x250" />
            <AdsterraBanner size="300x250" />
          </div>

          <div className="detail-info-grid">
            {genres.length > 0 && (
              <div className="detail-section">
                <h3>{t('detail.genres')}</h3>
                <div className="tag-list">{genres.map((genre) => <span key={genre}>{genre}</span>)}</div>
              </div>
            )}
            {facts.length > 0 && (
              <div className="detail-section">
                <h3>{t('detail.details')}</h3>
                <dl className="detail-facts">
                  {facts.map(([label, value]) => (
                    <div key={label}>
                      <dt>{label}</dt>
                      <dd>{value}</dd>
                    </div>
                  ))}
                </dl>
              </div>
            )}
            {crew.length > 0 && (
              <div className="detail-section">
                <h3>{t('detail.crew')}</h3>
                <ul className="detail-crew">
                  {crew.slice(0, 6).map((person) => (
                    <li key={`${person.id}-${person.job}`}><strong>{person.name}</strong> · {person.job}</li>
                  ))}
                </ul>
              </div>
            )}
            {item.keywords?.length > 0 && (
              <div className="detail-section">
                <h3>{t('detail.topics')}</h3>
                <div className="tag-list">
                  {item.keywords.slice(0, 12).map((keyword) => <span key={keyword.id}>{keyword.name}</span>)}
                </div>
              </div>
            )}
          </div>

          <div className="detail-ad-block">
            <AdsterraNative />
          </div>

          {similar.length > 0 && (
            <div className="detail-similar">
              <ContentRow
                title={t('detail.similar')}
                items={similar}
                onSelect={(next) => { onClose(); setTimeout(() => onSelect(next), 0) }}
                onPlay={onPlay}
                onList={onList}
                myList={myList}
                wide={false}
              />
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
