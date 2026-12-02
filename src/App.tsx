import { useEffect } from 'react'
import { Navigate, NavLink, Route, Routes, useLocation, useParams } from 'react-router-dom'
import { preload3D } from './viewer3d/Exercise3D.tsx'
import { plannedVideoUrls, warmMediaCache } from './media/adapter.ts'
import { MEDIA_CONFIG } from './media/config.ts'
import { applyUpdate, setNotice, useData, useNotice, type Notice } from './app/store.ts'
import { interruptIfRunning } from './app/workoutController.ts'
import Home from './pages/Home.tsx'
import Workout from './pages/Workout.tsx'
import Summary from './pages/Summary.tsx'
import Exercises from './pages/Exercises.tsx'
import ExerciseDetail from './pages/ExerciseDetail.tsx'
import CalibrationRoute, { CalibrationList } from './pages/Calibrate.tsx'
import { BandEdit, Bands } from './pages/Bands.tsx'
import Progress from './pages/Progress.tsx'
import Settings from './pages/Settings.tsx'
import { IconChart, IconGear, IconList, IconToday } from './ui/icons.tsx'

const tabs = [
  { to: '/', icon: <IconToday size={22} />, label: 'Головна' },
  { to: '/exercises', icon: <IconList size={22} />, label: 'Вправи' },
  { to: '/progress', icon: <IconChart size={22} />, label: 'Прогрес' },
  { to: '/settings', icon: <IconGear size={22} />, label: 'Налаштування' },
]

const Legacy = () => <Navigate to={`/exercise/${useParams().ex}`} replace />

const NOTICE: Record<Exclude<Notice, null>, string> = {
  quota: 'Бракує місця: останні зміни не збереглись. Зроби експорт і звільни пам’ять.',
  conflict: 'Дані змінено в іншій вкладці — завантажено свіжу версію.',
  other: 'Не вдалося зберегти дані. Зроби експорт про всяк випадок.',
  newer: 'Дані записала новіша версія застосунку. Онови сторінку, перш ніж щось змінювати.',
  migrated: 'Історію з попередньої версії перенесено. Для нової програми пройди калібрування.',
  fallback: 'IndexedDB недоступна: дані зберігаються спрощено, фото не підтримуються.',
  update: 'Є нова версія застосунку.',
}

export default function App() {
  const { pathname } = useLocation()
  const data = useData()
  const notice = useNotice()
  useEffect(() => { if (MEDIA_CONFIG.legacy3d) preload3D() }, [])
  // кешуємо лише ролики навантажень, які людина реально використовує, по одному й у простої
  const used = [...Object.values(data.exercises).flatMap((s) => (s ? [{ id: s.exerciseId, load: s.load }] : [])), ...(data.active?.plan.items ?? []).map((i) => ({ id: i.exerciseId, load: i.load }))]
  const videos = plannedVideoUrls(used, import.meta.env.BASE_URL)
  const videosKey = videos.join('|')
  useEffect(() => {
    if (!videos.length) return
    const id = setTimeout(() => void warmMediaCache(videos), 2500)
    return () => clearTimeout(id)
  }, [videosKey]) // eslint-disable-line react-hooks/exhaustive-deps
  // пішли з екрана тренування (чи перезапустили застосунок деінде) — тренування «перерване»
  // адресу читаємо напряму: стан маршрутизатора оновлюється пізніше за дані
  useEffect(() => { if (!location.hash.startsWith('#/workout')) interruptIfRunning() }, [pathname, data.active?.id])
  useEffect(() => { window.scrollTo(0, 0) }, [pathname])
  const immersive = pathname === '/workout' || pathname.startsWith('/calibrate/') || pathname.startsWith('/summary/')
  // оновлення не пропонуємо посеред тренування
  const showNotice = notice && !(notice === 'update' && (data.active || immersive))
  return (
    <>
      {showNotice && (
        <div className="notice" role="alert">
          <span className="grow">{NOTICE[notice]}</span>
          {notice === 'update' && <button className="btn sm lime" onClick={applyUpdate}>Оновити</button>}
          <button className="btn sm ghost" onClick={() => setNotice(null)}>Закрити</button>
        </div>
      )}
      <Routes>
        <Route path="/" element={<Home />} />
        <Route path="/workout" element={<Workout />} />
        <Route path="/summary/:id" element={<Summary />} />
        <Route path="/exercises" element={<Exercises />} />
        <Route path="/exercise/:id" element={<ExerciseDetail />} />
        <Route path="/calibrate" element={<CalibrationList />} />
        <Route path="/calibrate/:ex" element={<CalibrationRoute />} />
        <Route path="/bands" element={<Bands />} />
        <Route path="/bands/:id" element={<BandEdit />} />
        <Route path="/progress" element={<Progress />} />
        <Route path="/settings" element={<Settings />} />
        {/* старі адреси */}
        <Route path="/library" element={<Navigate to="/exercises" replace />} />
        <Route path="/session" element={<Navigate to="/" replace />} />
        <Route path="/test" element={<Navigate to="/calibrate" replace />} />
        <Route path="/workout/:ex" element={<Legacy />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
      {!immersive && (
        <nav className="nav" aria-label="Основна навігація">
          {tabs.map((t) => (
            <NavLink key={t.to} to={t.to} end={t.to === '/'} className={({ isActive }) => (isActive ? 'active' : '')}>
              {t.icon}<span>{t.label}</span>
            </NavLink>
          ))}
        </nav>
      )}
    </>
  )
}
