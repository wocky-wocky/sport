import { useEffect, useState, type ComponentType } from 'react'
import { get3D, type Exercise3D } from './exercises3d'
import { GroupIcon } from '../ui/icons'
import { byId } from '../data/exercises'
import Poster from './Poster'
import './viewer.css'

// 3D-код (three.js) вантажиться окремим чанком, а не разом з додатком.
// Свідомо без React.lazy/Suspense: Suspense додає штучну затримку ≈300 мс при заміні заглушки на вміст,
// а коли чанк уже підвантажено наперед, вправа має з'являтися одразу.
let Viewer: ComponentType<{ ex: Exercise3D; compact?: boolean }> | null = null
const loadViewer = () => import('./ExerciseViewer').then((m) => { Viewer = m.default; return m })

/**
 * Підвантаження наперед: коли додаток простоює, тягнемо 3D-чанк і створюємо 3D-рушій (WebGL, модель, шейдери).
 * Тоді відкриття вправи не чекає ні мережі, ні розбору JS, ні ініціалізації. Не робимо цього в режимі економії трафіку.
 */
export function preload3D() {
  const conn = (navigator as any).connection
  if (conn?.saveData) return
  const run = () => { loadViewer().then((m) => m.warmUp()).catch(() => {}) }
  if ('requestIdleCallback' in window) (window as any).requestIdleCallback(run, { timeout: 4000 })
  else setTimeout(run, 1500)
}

export default function Exercise3DOrVideo({ id, compact = false }: { id: string; compact?: boolean }) {
  const ex = get3D(id)
  const [, bump] = useState(0)
  useEffect(() => { if (ex && !Viewer) loadViewer().then(() => bump((n) => n + 1)).catch(() => {}) }, [ex])
  if (!ex) {
    // Для цієї вправи 3D-анімації ще немає
    const meta = byId(id)
    return (
      <div className="placeholder-media" style={compact ? { aspectRatio: '16 / 8' } : undefined}>
        <GroupIcon group={meta.group} size={40} />
        <span>Анімація скоро</span>
      </div>
    )
  }
  if (!Viewer) {
    return <div className="v3"><div className={`v3-stage ${compact ? 'compact' : ''}`} style={!compact && ex.aspect ? { aspectRatio: ex.aspect } : undefined}><Poster id={ex.id} /><div className="v3-load"><span className="v3-spin" /></div></div></div>
  }
  return <Viewer ex={ex} compact={compact} />
}
