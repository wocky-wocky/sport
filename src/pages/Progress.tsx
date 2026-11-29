import { useRef } from 'react'
import { Link } from 'react-router-dom'
import { bandLabel, byId } from '../data/exercises'
import { actions, fmtDate, useStore } from '../store'
import { GroupIcon, IconDownload, IconUpload } from '../ui/icons'

const daysAgo = (n: number) => { const d = new Date(); d.setDate(d.getDate() - n); const p = (x: number) => String(x).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}` }

export default function Progress() {
  const s = useStore()
  const file = useRef<HTMLInputElement>(null)
  const since = daysAgo(6)
  const weekSessions = s.sessions.filter((x) => x.date >= since)
  const weekLogs = s.logs.filter((x) => x.date >= since)
  const maxes = Object.entries(s.maxes)
  const recent = [...s.sessions].reverse().slice(0, 5)

  const download = () => {
    const a = document.createElement('a')
    a.href = URL.createObjectURL(new Blob([actions.exportJson()], { type: 'application/json' }))
    a.download = `sport-backup-${daysAgo(0)}.json`
    a.click()
    setTimeout(() => URL.revokeObjectURL(a.href), 1000)
  }
  const upload = async (f?: File) => {
    if (!f) return
    try { actions.importJson(await f.text()); alert('Дані відновлено') } catch { alert('Не вдалося прочитати файл') }
  }

  return (
    <div className="page">
      <header className="head"><h1 className="t-display">Прогрес</h1></header>

      <section className="card dark" aria-label="Цей тиждень">
        <div className="t-label" style={{ color: 'var(--on-dark-2)', marginBottom: 'var(--s4)' }}>Останні 7 днів</div>
        <div className="stats">
          <div className="stat"><b>{weekSessions.length}</b><span>тренувань</span></div>
          <div className="stat"><b>{weekLogs.length}</b><span>підходів</span></div>
          <div className="stat"><b>{weekLogs.reduce((a, l) => a + l.reps, 0)}</b><span>повторів</span></div>
        </div>
      </section>

      <section className="section">
        <div className="section-title"><h2 className="t-title">Максимуми</h2><Link to="/test" className="link">Пройти тест</Link></div>
        <div className="card flush list">
          {maxes.map(([id, m]) => {
            const ex = byId(id)
            return (
              <Link key={id} to={`/test?ex=${id}`} className="item">
                <span className="tile"><GroupIcon group={ex.group} size={22} /></span>
                <span className="grow">
                  <span className="item-title" style={{ display: 'block' }}>{ex.name}</span>
                  <span className="item-sub" style={{ display: 'block' }}>{ex.band ? `${bandLabel(m.band)} · ` : ''}{fmtDate(m.date)}</span>
                </span>
                <span className="chip lime num">{m.value}{ex.metric === 'seconds' ? ' с' : ''}</span>
              </Link>
            )
          })}
        </div>
      </section>

      {recent.length > 0 && (
        <section className="section">
          <div className="section-title"><h2 className="t-title">Історія</h2></div>
          <div className="card flush list">
            {recent.map((r) => (
              <div key={r.id} className="item" style={{ cursor: 'default' }}>
                <span className="grow">
                  <span className="item-title" style={{ display: 'block' }}>{new Date(r.date + 'T00:00').toLocaleDateString('uk-UA', { weekday: 'short', day: 'numeric', month: 'long' })}</span>
                  <span className="item-sub num" style={{ display: 'block' }}>{r.sets} підходів · {r.reps} повторів · {Math.max(1, Math.round(r.sec / 60))} хв</span>
                </span>
              </div>
            ))}
          </div>
        </section>
      )}

      <section className="section">
        <div className="section-title"><h2 className="t-title">Про вас</h2></div>
        <div className="card stack">
          <label className="field">Ім'я<input value={s.profile.name} onChange={(e) => actions.setProfile({ name: e.target.value })} /></label>
          <div className="row">
            <label className="field grow">Зріст, см<input type="number" inputMode="numeric" value={s.profile.heightCm} onChange={(e) => actions.setProfile({ heightCm: +e.target.value })} /></label>
            <label className="field grow">Вага, кг<input type="number" inputMode="decimal" value={s.profile.weightKg} onChange={(e) => actions.setProfile({ weightKg: +e.target.value })} /></label>
          </div>
        </div>
      </section>

      <section className="section">
        <div className="section-title"><h2 className="t-title">Резервна копія</h2></div>
        <p className="t-cap" style={{ margin: '0 0 var(--s3)' }}>Дані зберігаються лише в цьому браузері. Якщо очистите дані Safari, вони зникнуть.</p>
        <div className="row">
          <button className="btn ghost grow" onClick={download}><IconDownload size={20} />Експорт</button>
          <button className="btn ghost grow" onClick={() => file.current?.click()}><IconUpload size={20} />Імпорт</button>
        </div>
        <input ref={file} type="file" accept="application/json" hidden onChange={(e) => upload(e.target.files?.[0])} />
      </section>
    </div>
  )
}
