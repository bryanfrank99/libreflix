import { Check, Info, Play, Plus } from 'lucide-react'
import { logoUrl, titleOf } from '../api/catalog'
import { useT } from '../i18n'
import Poster from './Poster'

export default function ContentCard({ item, onSelect, onPlay, onList, inList, wide = true, rank = null }) {
  const t = useT()
  const label = titleOf(item)
  const logo = item.logo_path ? logoUrl(item.logo_path, 'w500') : null
  const progressPct = item.progress > 0 && item.duration > 0
    ? Math.min(100, (item.progress / item.duration) * 100)
    : 0

  return (
    <article className={`card ${wide ? 'card-wide' : 'card-poster'} ${rank ? 'ranked' : ''}`}>
      {rank && <span className="card-rank" aria-hidden="true">{rank}</span>}

      <button
        className="card-surface"
        onClick={(event) => { event.currentTarget.blur(); onPlay(item) }}
        aria-label={t('card.play', { title: label })}
      >
        <Poster item={item} wide={wide} className="card-image" />
        <div className="card-sheen" />
        <div className="card-titlebar">
          {logo ? (
            <img className="card-title-logo" src={logo} alt={label} />
          ) : (
            <span className="card-title-text">{label}</span>
          )}
        </div>
        {progressPct > 0 && (
          <div className="card-progress">
            <div className="card-progress-bar" style={{ width: `${progressPct}%` }} />
          </div>
        )}
        {item.progressLabel && <span className="card-progress-label">{item.progressLabel}</span>}
      </button>

      <div className="card-actions">
        <button
          className="card-action main"
          onClick={() => onPlay(item)}
          title={t('card.play', { title: label })}
          aria-label={t('card.play', { title: label })}
        >
          <Play size={20} fill="currentColor" />
        </button>
        <div className="card-action-stack">
          <button
            className={`card-action ${inList ? 'added' : ''}`}
            onClick={() => onList(item)}
            title={inList ? t('hero.removeList') : t('hero.addList')}
            aria-label={inList ? t('card.remove', { title: label }) : t('card.add', { title: label })}
          >
            {inList ? <Check size={17} /> : <Plus size={17} />}
          </button>
          <button
            className="card-action"
            onClick={() => onSelect(item)}
            title={t('card.info')}
            aria-label={t('card.infoAria', { title: label })}
          >
            <Info size={17} />
          </button>
        </div>
      </div>
    </article>
  )
}
