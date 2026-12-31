import React from 'react'
import ReactDOM from 'react-dom/client'
import { HashRouter } from 'react-router-dom'
import { registerSW } from 'virtual:pwa-register'
import '@fontsource/montserrat/latin-400.css'
import '@fontsource/montserrat/latin-500.css'
import '@fontsource/montserrat/latin-600.css'
import '@fontsource/montserrat/latin-700.css'
import '@fontsource/montserrat/cyrillic-400.css'
import '@fontsource/montserrat/cyrillic-500.css'
import '@fontsource/montserrat/cyrillic-600.css'
import '@fontsource/montserrat/cyrillic-700.css'
import App from './App.tsx'
import { initStore, onUpdateReady, repo } from './app/store.ts'
import { watchForUpdates } from './app/update.ts'
import { emptyData } from './storage/schema.ts'
import './styles.css'

const root = ReactDOM.createRoot(document.getElementById('root')!)

const update = registerSW({
  onNeedRefresh: () => onUpdateReady(() => void update(true)),
  onRegisteredSW: (_url, reg) => { if (reg) watchForUpdates(() => { void reg.update().catch(() => {}) }) },
})

/** Пошкоджені дані не перезаписуємо мовчки: людина може спершу їх забрати. */
function Corrupt({ errors, raw }: { errors: string[]; raw: unknown }) {
  const download = () => {
    const a = document.createElement('a')
    a.href = URL.createObjectURL(new Blob([typeof raw === 'string' ? raw : JSON.stringify(raw)], { type: 'application/json' }))
    a.download = 'sport-damaged-data.json'
    a.click()
  }
  return (
    <div className="page stack">
      <h1 className="t-title">Дані не пройшли перевірку</h1>
      <p className="t-body">Нічого не видалено. Спершу збережи файл із даними.</p>
      <p className="t-cap">{errors.slice(0, 5).join('; ')}</p>
      <button className="btn lime full" onClick={download}>Зберегти пошкоджені дані</button>
      <button className="btn text danger full" onClick={() => { if (window.confirm('Почати з порожнього профілю? Копія пошкоджених даних лишиться в браузері.')) void repo.replace(emptyData()).then(() => location.reload()) }}>Почати з чистого профілю</button>
    </div>
  )
}

/** Стара вкладка не повинна чіпати дані новішої версії — жодних кнопок скидання. */
function Newer() {
  return (
    <div className="page stack">
      <h1 className="t-title">Потрібне оновлення застосунку</h1>
      <p className="t-body">Дані на цьому пристрої записала новіша версія. Вони в безпеці й не змінювались.</p>
      <button className="btn lime full" onClick={() => { void navigator.serviceWorker?.getRegistration().then((r) => r?.update()).finally(() => { void update(true); location.reload() }) }}>Оновити</button>
    </div>
  )
}

initStore().then((loaded) => {
  root.render(
    <React.StrictMode>
      {loaded.status === 'ok' ? <HashRouter><App /></HashRouter> : loaded.status === 'newer' ? <Newer /> : <Corrupt errors={loaded.errors} raw={loaded.raw} />}
    </React.StrictMode>,
  )
}).catch((e) => {
  root.render(<div className="page"><h1 className="t-title">Не вдалося відкрити дані</h1><p className="t-body">{String(e)}</p></div>)
})
