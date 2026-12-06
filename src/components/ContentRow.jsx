import { useCallback, useRef } from 'react'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { keyOf } from '../api/catalog'
import { useT } from '../i18n'
import ContentCard from './ContentCard'

export default function ContentRow({ title, items, onSelect, onPlay, onList, myList = [], wide = true, subtitle, ranked = false }) {
  const t = useT()
  const trackRef = useRef(null)

  const scroll = useCallback((direction) => {
    const track = trackRef.current
    if (!track) return
    track.scrollBy({ left: direction * Math.round(track.clientWidth * 0.82), behavior: 'smooth' })
  }, [])

  const onKeyDown = (event) => {
    if (event.key === 'ArrowRight') { event.preventDefault(); scroll(1) }
    if (event.key === 'ArrowLeft') { event.preventDefault(); scroll(-1) }
  }

  if (!items?.length) return null

  return (
    <section className={`content-row ${ranked ? 'ranked-row' : ''}`}>
      <div className="row-heading">
        <div className="row-heading-title">
          <h2>{title}</h2>
          {subtitle && <span className="row-subtitle">{subtitle}</span>}
        </div>

        <div className="row-nav" aria-label={t('row.controls', { title })}>
          <button className="row-nav-btn" onClick={() => scroll(-1)} aria-label={t('row.left', { title })} title={t('row.leftTitle')}>
            <ChevronLeft size={19} />
          </button>
          <button className="row-nav-btn" onClick={() => scroll(1)} aria-label={t('row.right', { title })} title={t('row.rightTitle')}>
            <ChevronRight size={19} />
          </button>
        </div>
      </div>

      <div className="row-wrapper">
        <div
          className={`row-viewport ${ranked ? 'ranked-viewport' : ''}`}
          ref={trackRef}
          tabIndex={0}
          role="region"
          aria-label={title}
          onKeyDown={onKeyDown}
        >
          <div className={`row-track ${wide ? 'wide' : 'poster'} ${ranked ? 'ranked' : ''}`}>
            {items.map((item, index) => (
              <ContentCard
                key={keyOf(item)}
                item={item}
                onSelect={onSelect}
                onPlay={onPlay}
                onList={onList}
                inList={myList.includes(keyOf(item))}
                wide={wide}
                rank={ranked ? index + 1 : null}
              />
            ))}
          </div>
        </div>
      </div>
    </section>
  )
}
