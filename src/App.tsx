import { useEffect } from 'react'
import { Navigate, NavLink, Route, Routes, useLocation, useParams } from 'react-router-dom'
import { preload3D } from './viewer3d/Exercise3DOrVideo'
import Home from './pages/Home'
import Session from './pages/Session'
import ExerciseDetail from './pages/ExerciseDetail'
import Test from './pages/Test'
import Library from './pages/Library'
import Progress from './pages/Progress'
import { IconChart, IconList, IconToday } from './ui/icons'

const tabs = [
  { to: '/', icon: <IconToday size={22} />, label: 'Сьогодні' },
  { to: '/library', icon: <IconList size={22} />, label: 'Вправи' },
  { to: '/progress', icon: <IconChart size={22} />, label: 'Прогрес' },
]

const LegacyWorkout = () => <Navigate to={`/exercise/${useParams().ex}`} replace />

export default function App() {
  const { pathname } = useLocation()
  useEffect(() => { preload3D() }, [])
  // Повноекранні режими (тренування, тест) — без нижньої навігації
  const immersive = pathname === '/session' || pathname === '/test'
  return (
    <>
      <Routes>
        <Route path="/" element={<Home />} />
        <Route path="/session" element={<Session />} />
        <Route path="/exercise/:id" element={<ExerciseDetail />} />
        <Route path="/test" element={<Test />} />
        <Route path="/library" element={<Library />} />
        <Route path="/progress" element={<Progress />} />
        <Route path="/workout/:ex" element={<LegacyWorkout />} />
        <Route path="/profile" element={<Navigate to="/progress" replace />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
      {!immersive && (
        <nav className="nav" aria-label="Основна навігація">
          {tabs.map((t) => (
            <NavLink key={t.to} to={t.to} end={t.to === '/'} className={({ isActive }) => (isActive ? 'active' : '')}>
              {t.icon}{t.label}
            </NavLink>
          ))}
        </nav>
      )}
    </>
  )
}
