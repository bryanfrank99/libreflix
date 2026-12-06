import { useEffect, useState } from 'react'
import { backdropUrl, imageUrl, titleOf } from '../api/catalog'

export default function Poster({ item, wide = false, className = '', alt }) {
  const realBackdrop = Boolean(item?.backdrop_path && !item.backdropIsPoster)
  const src = wide && realBackdrop
    ? backdropUrl(item.backdrop_path, 'w780')
    : imageUrl(
      wide ? item?.backdrop_path || item?.poster_path : item?.poster_path,
      wide ? 'w780' : 'w500',
    )

  const [failed, setFailed] = useState(false)

  useEffect(() => setFailed(false), [src])

  if (!src || failed) {
    return (
      <div className={`poster-fallback ${className}`} aria-label={alt || titleOf(item)}>
        <span>{titleOf(item)}</span>
      </div>
    )
  }

  return (
    <img
      className={className}
      src={src}
      alt={alt || titleOf(item)}
      loading="lazy"
      onError={() => setFailed(true)}
    />
  )
}
