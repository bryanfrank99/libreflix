import { useEffect, useRef, useState } from 'react'
import { Search, X } from 'lucide-react'
import { keyOf, searchCatalog } from '../api/catalog'
import { useT } from '../i18n'
import ContentCard from './ContentCard'

export default function SearchOverlay({ catalog, onClose, onSelect, onPlay, onList, myList }) {
  const t = useT()
  const [query, setQuery] = useState('')
  const [results, setResults] = useState([])
  const [searching, setSearching] = useState(false)
  const inputRef = useRef(null)

  useEffect(() => {
    inputRef.current?.focus()
    const onKey = (event) => event.key === 'Escape' && onClose()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  useEffect(() => {
    const search = query.trim()
    if (!search) {
      setResults([])
      setSearching(false)
      return undefined
    }

    let cancelled = false
    setSearching(true)
    const timer = setTimeout(async () => {
      try {
        const found = await searchCatalog(catalog, search)
        if (!cancelled) setResults(found)
      } finally {
        if (!cancelled) setSearching(false)
      }
    }, 280)

    return () => {
      cancelled = true
      clearTimeout(timer)
    }
  }, [query, catalog])

  return (
    <div className="search-overlay">
      <div className="search-bar">
        <Search size={22} />
        <input
          ref={inputRef}
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder={t('search.placeholder')}
          aria-label={t('header.search')}
        />
        {searching && <span className="search-status">{t('search.searching')}</span>}
        <button className="icon-button" onClick={onClose} aria-label={t('search.close')}><X size={24} /></button>
      </div>

      <div className="search-body">
        {!query.trim() && (
          <p className="muted">{t('search.hint')}</p>
        )}
        {query.trim() && !searching && results.length === 0 && (
          <p className="muted">{t('search.noResults')}</p>
        )}

        <div className="search-grid">
          {results.map((item) => (
            <ContentCard
              key={keyOf(item)}
              item={item}
              onSelect={(value) => { onSelect(value); onClose() }}
              onPlay={(value) => { onPlay(value); onClose() }}
              onList={onList}
              inList={myList.includes(keyOf(item))}
              wide
            />
          ))}
        </div>
      </div>
    </div>
  )
}
