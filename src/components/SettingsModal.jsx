import { useEffect, useState } from 'react'
import { X } from 'lucide-react'
import { loadSettings, saveSettings } from '../config'
import { useT } from '../i18n'

const LANGUAGES = ['pt', 'es', 'en']

export default function SettingsModal({ onClose }) {
  const t = useT()
  const [form, setForm] = useState(() => loadSettings())
  const [saved, setSaved] = useState(false)

  useEffect(() => {
    const onKey = (event) => event.key === 'Escape' && onClose()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  const update = (key, value) => {
    setSaved(false)
    setForm((current) => ({ ...current, [key]: value }))
  }

  const handleSave = (event) => {
    event.preventDefault()
    saveSettings(form)
    setSaved(true)
    setTimeout(() => onClose(), 350)
  }

  return (
    <div className="modal-backdrop" onMouseDown={onClose}>
      <div className="settings-modal" onMouseDown={(event) => event.stopPropagation()}>
        <div className="settings-header">
          <div>
            <h2>{t('settings.title')}</h2>
            <p>{t('settings.subtitle')}</p>
          </div>
          <button className="modal-close static" onClick={onClose} aria-label={t('detail.close')}><X size={22} /></button>
        </div>

        <form className="settings-form" onSubmit={handleSave}>
          <label className="field" htmlFor="language">
            <span>{t('settings.languageLabel')}</span>
            <select
              id="language"
              value={form.language}
              onChange={(event) => update('language', event.target.value)}
            >
              {LANGUAGES.map((value) => <option key={value} value={value}>{t(`lang.${value}`)}</option>)}
            </select>
            <small>{t('settings.languageHint')}</small>
          </label>

          <label className="field checkbox">
            <input
              type="checkbox"
              checked={form.autoplay}
              onChange={(event) => update('autoplay', event.target.checked)}
            />
            <span>{t('settings.autoplay')}</span>
          </label>

          <div className="settings-actions">
            <button type="button" className="btn btn-ghost" onClick={onClose}>{t('settings.cancel')}</button>
            <button type="submit" className="btn btn-primary">{saved ? t('settings.saved') : t('settings.save')}</button>
          </div>
        </form>
      </div>
    </div>
  )
}
