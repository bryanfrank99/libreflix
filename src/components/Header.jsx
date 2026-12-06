import { useEffect, useRef, useState } from 'react'
import { Languages, Search, SlidersHorizontal } from 'lucide-react'
import { loadSettings, saveSettings } from '../config'
import { useT } from '../i18n'

const NAV = ['home', 'series', 'movies', 'new', 'mylist']
const LANGUAGES = ['pt', 'es', 'en']

export default function Header({ view, onNavigate, onSearch, scrolled }) {
  const t = useT()
  const [open, setOpen] = useState(false)
  const [language, setLanguage] = useState(() => loadSettings().language)
  const menuRef = useRef(null)

  useEffect(() => {
    const close = (event) => {
      if (menuRef.current && !menuRef.current.contains(event.target)) setOpen(false)
    }
    document.addEventListener('mousedown', close)
    return () => document.removeEventListener('mousedown', close)
  }, [])

  const changeLanguage = (event) => {
    const next = event.target.value
    setLanguage(next)
    saveSettings({ language: next })
  }

  return (
    <header className={`site-header ${scrolled ? 'is-scrolled' : ''}`}>
      <div className="header-left">
        <button className="brand" onClick={() => onNavigate('home')} aria-label={t('header.homeAria')}>
          LIBRE<span>FLIX</span>
        </button>
        <nav className="main-nav" aria-label={t('header.navAria')}>
          {NAV.map((id) => (
            <button
              key={id}
              className={`nav-link ${view === id ? 'active' : ''}`}
              onClick={() => onNavigate(id)}
            >
              {t(`nav.${id}`)}
            </button>
          ))}
        </nav>
      </div>

      <div className="header-right">
        <button className="icon-button" onClick={onSearch} aria-label={t('header.search')} title={t('header.search')}>
          <Search size={22} />
        </button>

        <div className="popover-anchor" ref={menuRef}>
          <button className="icon-button" onClick={() => setOpen((value) => !value)} aria-label={t('settings.title')} title={t('settings.title')}>
            <SlidersHorizontal size={21} />
          </button>
          {open && (
            <div className="popover profile-popover settings-popover">
              <div className="settings-popover-head">
                <strong>{t('settings.title')}</strong>
                <small>{t('settings.languageLabel')}</small>
              </div>
              <label className="settings-language">
                <Languages size={16} />
                <select value={language} onChange={changeLanguage} aria-label={t('settings.languageLabel')}>
                  {LANGUAGES.map((code) => (
                    <option key={code} value={code}>{t(`lang.${code}`)}</option>
                  ))}
                </select>
              </label>
            </div>
          )}
        </div>
      </div>
    </header>
  )
}
