import { useEffect, useRef, useState } from 'react'
import { useLocation } from 'react-router-dom'
import type { Settings as S } from '../domain/types.ts'
import { toDay } from '../domain/dates.ts'
import type { Cue } from '../workout/cues.ts'
import { EXERCISES } from '../domain/catalog.ts'
import { BAD_PHOTOS, buildBackup, importBackup, parseBackup, photoIds, verifyPhotos, type Parsed } from '../storage/backup.ts'
import { repo, SYNC, syncNow, update, useData, useSync } from '../app/store.ts'
import { syncText } from '../ui/sync.ts'
import type { PreviousCopy } from '../storage/repo.ts'
import { audioSupported, playCue, unlockAudio, vibrationSupported } from '../services/audio.ts'
import { wakeLockSupported } from '../services/wakeLock.ts'
import { count, fmtDate, WORKOUTS } from '../ui/format.ts'
import { Header, Row, Section, Stepper, Toggle } from '../ui/components/common.tsx'
import { MHR_TEST } from '../media/config.ts'
import MediaDiagnostics from './MediaDiagnostics.tsx'
import { IconDownload, IconTarget, IconUpload, IconDumbbell } from '../ui/icons.tsx'

const CUES: [Cue, string][] = [
  ['warmupDone', 'Кінець розминки'], ['tick', 'Останні секунди'], ['restDone', 'Кінець відпочинку'],
  ['holdStart', 'Старт планки'], ['timedDone', 'Кінець планки'], ['workoutDone', 'Кінець тренування'],
]
const WD: [number, string][] = [[1, 'Пн'], [2, 'Вт'], [3, 'Ср'], [4, 'Чт'], [5, 'Пт'], [6, 'Сб'], [0, 'Нд']]

export default function Settings() {
  const data = useData()
  const s = data.settings
  const { hash } = useLocation()
  const backupRef = useRef<HTMLDivElement>(null)
  useEffect(() => { if (hash === '#backup') backupRef.current?.scrollIntoView() }, [hash])
  const set = (patch: Partial<S>) => update((d) => ({ ...d, settings: { ...d.settings, ...patch } }))
  const time = (label: string, key: 'warmupSec' | 'prepSec' | 'restCompoundSec' | 'restIsolationSec' | 'restHoldSec', step: number, min: number, max: number) => (
    <div className="timer-set"><p className="item-title">{label}</p><Stepper value={s[key]} onChange={(v) => set({ [key]: v })} unit="секунд" step={step} min={min} max={max} /></div>
  )
  return (
    <div className="page">
      <Header title="Налаштування" />
      <div className="card flush list">
        <Row to="/bands" icon={<span className="tile"><IconDumbbell size={22} /></span>} title="Мої резинки" sub={`${data.bands.filter((b) => b.status === 'available').length} доступно`} />
        <Row to="/calibrate" icon={<span className="tile"><IconTarget size={22} /></span>} title="Калібрування" sub={`${Object.keys(data.exercises).length} з ${EXERCISES.length} вправ`} />
      </div>

      {SYNC && <SyncCard />}

      <Section title="Графік">
        <div className="chips">
          {WD.map(([d, label]) => {
            const on = s.trainingDays.includes(d)
            return <button key={d} className={`chip-btn day-btn ${on ? 'on' : ''}`} aria-pressed={on}
              onClick={() => { const next = on ? s.trainingDays.filter((x) => x !== d) : [...s.trainingDays, d]; if (next.length) set({ trainingDays: next }) }}>{label}</button>
          })}
        </div>
        <p className="t-cap" style={{ marginTop: 'var(--s2)' }}>Рекомендовано 4 дні. Верх і низ чергуються самі; пропуск переноситься, борг не накопичується.</p>
      </Section>

      <Section title="Звук і екран">
        <div className="card flush list">
          <Toggle label="Звукові сигнали" hint={audioSupported() ? 'На iPhone беззвучний режим може їх вимикати' : 'Не підтримується'} checked={s.sound} onChange={(v) => set({ sound: v })} />
          <label className="item static column">
            <span className="item-title">Гучність: {Math.round(s.volume * 100)}%</span>
            <input type="range" min={0} max={1} step={0.05} value={s.volume} disabled={!s.sound} onChange={(e) => set({ volume: Number(e.target.value) })} />
          </label>
          <Toggle label="Вібрація" hint={vibrationSupported() ? undefined : 'Цей браузер не вміє'} checked={s.vibration && vibrationSupported()} disabled={!vibrationSupported()} onChange={(v) => set({ vibration: v })} />
          <Toggle label="Не гасити екран" hint={wakeLockSupported() ? 'Під час тренування' : 'Недоступно тут (потрібні HTTPS і підтримка браузера)'} checked={s.wakeLock && wakeLockSupported()} disabled={!wakeLockSupported()} onChange={(v) => set({ wakeLock: v })} />
        </div>
        <p className="t-label" style={{ marginTop: 'var(--s4)' }}>Перевірити звук і вібрацію</p>
        <div className="chips">
          {CUES.map(([cue, label]) => <button key={cue} className="chip-btn" onClick={() => { unlockAudio(); setTimeout(() => playCue(cue, s), 80) }}>{label}</button>)}
        </div>
        <p className="t-cap" style={{ marginTop: 'var(--s2)' }}>У фоні чи з заблокованим екраном сигнали не гарантовані, особливо на iPhone.</p>
      </Section>

      <Section title="Таймери">
        <div className="card stack">
          {time('Розминка', 'warmupSec', 30, 60, 900)}
          {time('Підготовка до підходу', 'prepSec', 5, 5, 60)}
          {time('Відпочинок: складні вправи', 'restCompoundSec', 15, 60, 300)}
          {time('Відпочинок: ізольовані', 'restIsolationSec', 15, 45, 240)}
          {time('Відпочинок: планка', 'restHoldSec', 15, 30, 180)}
        </div>
      </Section>

      <div ref={backupRef}><Backup /></div>
    </div>
  )
}

/** Стан спільної бази на сервері. */
function SyncCard() {
  const s = useSync()
  return (
    <Section title="Спільна база">
      <div className="card stack">
        <p className="item-title" role="status">{syncText(s)}</p>
        <p className="t-cap">Максимуми, тренування, резинки, графік і заміри зберігаються в базі на твоєму сервері та однакові на всіх пристроях. Без зв’язку все працює, а зміни відправляться пізніше.</p>
        {s.status === 'offline' && <p className="t-cap">Щоб з’єднатися, увімкни Tailscale на цьому пристрої.</p>}
        {s.status === 'error' && <p className="callout">{s.detail}. Дані на пристрої цілі.</p>}
        <button className="btn ghost full" disabled={s.status === 'syncing'} onClick={() => void syncNow()}>Синхронізувати зараз</button>
      </div>
    </Section>
  )
}

/** Копія, збережена перед останнім імпортом. Нічого не змінюється без перевірки й підтвердження. */
function PreviousCopyCard({ onDone }: { onDone: (m: string) => void }) {
  const data = useData()
  const [copy, setCopy] = useState<PreviousCopy | null>(null)
  const [confirm, setConfirm] = useState(false)
  const [busy, setBusy] = useState(false)
  useEffect(() => { let alive = true; void repo.previousCopy().then((c) => { if (alive) setCopy(c) }).catch(() => {}); return () => { alive = false } }, [data.revision])
  if (!copy) return null
  const when = copy.savedAt ? new Date(copy.savedAt).toLocaleString('uk-UA', { dateStyle: 'long', timeStyle: 'short' }) : 'дата невідома'
  if (!copy.ok) return <p className="callout">Копія перед імпортом ({when}) непридатна. {copy.error}</p>
  const restore = async () => {
    setBusy(true)
    try {
      // перевіряємо ще раз безпосередньо перед заміною
      const fresh = await repo.previousCopy()
      if (!fresh?.ok) throw new Error(fresh?.error ?? 'копії більше немає')
      await repo.replace(fresh.data)
      setConfirm(false)
      onDone('Повернуто дані, що були перед імпортом. Щойно замінені дані тепер є запасною копією.')
    } catch (e) { onDone(`Відновити не вдалося, поточні дані не змінено: ${e instanceof Error ? e.message : e}`) }
    setBusy(false)
  }
  const d = copy.data
  return (
    <div className="card stack" aria-label="Копія перед імпортом" role="group">
      <p className="item-title">Копія перед останнім імпортом</p>
      <p className="t-body">{when}. {count(d.history.length, WORKOUTS)}, резинок {d.bands.length}, калібрувань {d.calibrations.length}.</p>
      {copy.missingPhotos > 0 && <p className="callout">Фото, яких уже немає на пристрої: {copy.missingPhotos}.</p>}
      {confirm ? (
        <>
          <p className="t-cap">Поточні дані ({count(data.history.length, WORKOUTS)}, резинок {data.bands.length}, калібрувань {data.calibrations.length}) буде замінено.{data.active ? ' Незавершене тренування теж.' : ''}</p>
          <button className="btn lime full" disabled={busy} onClick={() => void restore()}>Так, відновити</button>
          <button className="btn ghost full" onClick={() => setConfirm(false)}>Скасувати</button>
        </>
      ) : <button className="btn ghost full" onClick={() => setConfirm(true)}>Відновити цю копію</button>}
    </div>
  )
}

function Backup() {
  const data = useData()
  const [photos, setPhotos] = useState(true)
  const [pending, setPending] = useState<Extract<Parsed, { ok: true }> | null>(null)
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)
  const [space, setSpace] = useState('')
  useEffect(() => {
    void Promise.all([navigator.storage?.estimate?.(), navigator.storage?.persisted?.()]).then(([e, p]) => {
      if (e?.usage != null) setSpace(`Зайнято ${(e.usage / 1048576).toFixed(1)} МБ. ${p ? 'Браузер пообіцяв не вичищати дані автоматично.' : 'Браузер може вичистити дані, коли бракує місця.'}`)
    }).catch(() => {})
  }, [data.revision])

  const exportFile = async () => {
    setBusy(true); setMessage('')
    try {
      const backup = await buildBackup(repo.data, repo.backend, photos)
      const a = document.createElement('a')
      a.href = URL.createObjectURL(new Blob([JSON.stringify(backup)], { type: 'application/json' }))
      a.download = `sport-backup-${toDay()}.json`
      a.click()
      setTimeout(() => URL.revokeObjectURL(a.href), 10000)
      update((d) => ({ ...d, lastBackupAt: new Date().toISOString() }))
      setMessage('Файл сформовано. Переконайся, що він зберігся, і тримай копію поза цим пристроєм.')
    } catch (e) { setMessage(`Не вдалося: ${e instanceof Error ? e.message : e}`) }
    setBusy(false)
  }
  const choose = async (file?: File) => {
    setPending(null); setMessage('')
    if (!file) return
    await prepare(await file.text())
  }
  /** Тестова збірка MHR: демо-профіль із усіма 10 вправами; далі звичайний імпорт із підтвердженням. */
  const loadDemo = async (file: string) => {
    setPending(null); setMessage('')
    try {
      const r = await fetch(`${import.meta.env.BASE_URL}${file}`)
      if (!r.ok) throw new Error(String(r.status))
      await prepare(await r.text())
    } catch { setMessage('Демо-профіль не завантажився (потрібен інтернет при першому відкритті).') }
  }
  const prepare = async (text: string) => {
    const parsed = parseBackup(text)
    if (!parsed.ok) return setMessage(parsed.error)
    try { await verifyPhotos(parsed.photos) } catch { return setMessage(BAD_PHOTOS) }
    setPending(parsed)
  }
  const restore = async () => {
    if (!pending) return
    setBusy(true)
    try {
      await importBackup(pending, repo.backend, (d) => repo.replace(d))
      setMessage('Дані відновлено. Попередній стан збережено: його можна повернути нижче.')
      setPending(null)
    } catch (e) { setMessage(`Імпорт не вдався, поточні дані не змінено: ${e instanceof Error ? e.message : e}`) }
    setBusy(false)
  }
  return (
    <Section title="Резервна копія">
      <p className="t-cap">{SYNC ? 'Основна копія — у спільній базі. Файл потрібен лише про всяк випадок або щоб перенести дані зі старої версії.' : 'Дані зберігаються лише в цьому браузері. Це не гарантовано назавжди: очищення даних сайту, брак місця чи видалення застосунку їх зітре.'} {space}</p>
      <p className="t-cap">{data.lastBackupAt ? `Остання копія: ${fmtDate(toDay(Date.parse(data.lastBackupAt)))}` : 'Копій ще не було.'}</p>
      {!SYNC && <p className="t-cap">Дані прив’язані до адреси сайту ({location.origin}). Інша адреса, зокрема перехід з http на https, — це окреме порожнє сховище: спершу зроби експорт тут, потім імпорт там.</p>}
      <div className="card flush list"><Toggle label="Включати фотографії" checked={photos} onChange={setPhotos} /></div>
      <div className="row" style={{ marginTop: 'var(--s3)' }}>
        <button className="btn ghost grow" disabled={busy} onClick={() => void exportFile()}><IconDownload size={20} />Експорт</button>
        <label className="btn ghost grow"><IconUpload size={20} />Імпорт<input type="file" accept="application/json,.json" hidden onChange={(e) => { void choose(e.target.files?.[0]); e.target.value = '' }} /></label>
      </div>
      {MHR_TEST && (
        <div className="row" style={{ marginTop: 'var(--s3)' }}>
          <button className="btn lime grow" disabled={busy} onClick={() => void loadDemo('mhr-demo-profile.json')}>Тест MHR: верхній день</button>
          <button className="btn lime grow" disabled={busy} onClick={() => void loadDemo('mhr-demo-profile-lower.json')}>Тест MHR: нижній день</button>
        </div>
      )}
      {MHR_TEST && <MediaDiagnostics />}
      {pending && (
        <div className="card stack" role="alertdialog" aria-label="Підтвердження імпорту">
          <p className="item-title">Замінити всі поточні дані?</p>
          <p className="t-body">У файлі: {count(pending.summary.workouts, WORKOUTS)}, резинок {pending.summary.bands}, калібрувань {pending.summary.calibrations}, фото {pending.summary.photos}{pending.summary.exportedAt ? `. Створено ${fmtDate(toDay(Date.parse(pending.summary.exportedAt)))}` : ''}{pending.summary.legacy ? ' (копія попередньої версії)' : ''}.</p>
          <p className="t-cap">Зараз на пристрої: {count(data.history.length, WORKOUTS)}, резинок {data.bands.length}, калібрувань {data.calibrations.length}.{data.active ? ' Незавершене тренування буде замінено.' : ''}</p>
          {pending.summary.photos < photoIds(pending.data).length && <p className="callout">У файлі бракує фото: {photoIds(pending.data).length - pending.summary.photos}. Фото, яких немає ні у файлі, ні на цьому пристрої, не відновляться.</p>}
          <button className="btn lime full" disabled={busy} onClick={() => void restore()}>Так, замінити</button>
          <button className="btn ghost full" onClick={() => setPending(null)}>Скасувати</button>
        </div>
      )}
      {message && <p className="callout" role="status">{message}</p>}
      <PreviousCopyCard onDone={setMessage} />
    </Section>
  )
}
