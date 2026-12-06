import { useState } from 'react'
import { Languages, Search } from 'lucide-react'
import { loadSettings, saveSettings } from '../config'
import { useT } from '../i18n'

const NAV = ['home', 'series', 'movies', 'new', 'mylist']
const LANGUAGES = ['pt', 'es', 'en']

export default function Header({ view, onNavigate, onSearch, scrolled }) {
  const t = useT()
  const [language, setLanguage] = useState(() => loadSettings().language)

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

        <label className="header-lang" title={t('settings.languageLabel')}>
          <Languages size={18} />
          <select value={language} onChange={changeLanguage} aria-label={t('settings.languageLabel')}>
            {LANGUAGES.map((code) => (
              <option key={code} value={code}>{t(`lang.${code}`)}</option>
            ))}
          </select>
        </label>
      </div>
    </header>
  )
}
