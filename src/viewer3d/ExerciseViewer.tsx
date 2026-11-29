import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { getEngine, getEngineSync, type Engine } from './engine'
import { MUSCLE_LABEL } from './muscles'
import type { CameraPreset, Exercise3D } from './exercises3d'
import Poster from './Poster'

const PRESETS: { id: CameraPreset; label: string }[] = [
  { id: 'front', label: 'Спереду' }, { id: 'threeQuarter', label: '¾' }, { id: 'side', label: 'Збоку' }, { id: 'back', label: 'Ззаду' },
]

/** Прогрів: створити 3D-рушій заздалегідь (викликається у простої). */
export const warmUp = () => getEngine().then(() => undefined)

/** Багаторазовий переглядач: приймає опис вправи з exercises3d.ts і більше нічого. */
export default function ExerciseViewer({ ex, compact = false }: { ex: Exercise3D; compact?: boolean }) {
  const host = useRef<HTMLDivElement>(null)
  const wrap = useRef<HTMLDivElement>(null)
  const eng = useRef<Engine | null>(null)
  const [highlight, setHighlight] = useState(true)
  const [preset, setPreset] = useState<CameraPreset>(ex.cameraPreset)
  const [ready, setReady] = useState(() => !!getEngineSync())   // рушій уже є → одразу без постера
  const [err, setErr] = useState<Error | null>(null)
  const [attempt, setAttempt] = useState(0)
  const [visible, setVisible] = useState(true)
  const [tabVisible, setTabVisible] = useState(!document.hidden)
  const run = visible && tabVisible   // анімація йде по колу, поки блок видно

  // Не рендеримо, коли блок поза екраном або вкладка прихована
  useEffect(() => {
    const io = new IntersectionObserver(([e]) => setVisible(e.isIntersecting), { threshold: 0.05 })
    if (wrap.current) io.observe(wrap.current)
    const vc = () => setTabVisible(!document.hidden)
    document.addEventListener('visibilitychange', vc)
    return () => { io.disconnect(); document.removeEventListener('visibilitychange', vc) }
  }, [])

  // Підключаємо спільний рушій до цього блоку; при демонтажі — відключаємо (рушій лишається для наступної вправи).
  // Якщо рушій уже створено заздалегідь, підключаємо синхронно ще до першого малювання — вправа з'являється одразу з 3D.
  useLayoutEffect(() => {
    let alive = true
    const connect = (e: Engine) => {
      if (!alive || !host.current) return
      eng.current = e
      e.setExercise(ex)
      e.setHighlight(highlight)
      e.setPreset(preset, false)
      e.setActive(run)
      e.attach(host.current)
      setReady(true)
    }
    setErr(null)
    const now = getEngineSync()
    if (now) connect(now)
    else { setReady(false); getEngine().then(connect).catch((er) => alive && setErr(er)) }
    return () => { alive = false; eng.current?.setActive(false); eng.current?.detach(); eng.current = null }
  }, [ex, attempt]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => { eng.current?.setHighlight(highlight) }, [highlight])
  useEffect(() => { eng.current?.setActive(run) }, [run, ready])

  const choose = (p: CameraPreset) => { setPreset(p); eng.current?.setPreset(p, true) }

  return (
    <div className="v3" ref={wrap}>
      <div className={`v3-stage ${compact ? 'compact' : ''}`} style={!compact && ex.aspect ? { aspectRatio: ex.aspect } : undefined}>
        <div ref={host} style={{ position: 'absolute', inset: 0 }} />
        <Poster id={ex.id} hidden={ready} />
        {!ready && !err && <div className="v3-load"><span className="v3-spin" /></div>}
        {err && (
          <div className="v3-msg" style={{ position: 'absolute', inset: 0, background: 'rgba(29,27,28,.85)' }}>
            Не вдалося завантажити 3D-модель.<br /><small>{err.message}</small>
            <button className="btn ghost sm" onClick={() => setAttempt((a) => a + 1)}>Спробувати ще</button>
          </div>
        )}
        <button className={`v3-chip v3-muscle ${highlight ? 'on' : ''}`} onClick={() => setHighlight(!highlight)}>М'язи {highlight ? '●' : '○'}</button>
      </div>

      {!compact && <div className="v3-presets">
        {PRESETS.map((p) => <button key={p.id} className={`v3-chip ${preset === p.id ? 'on' : ''}`} onClick={() => choose(p.id)}>{p.label}</button>)}
        <button className="v3-chip" onClick={() => eng.current?.resetView()} aria-label="Скинути ракурс">⟲</button>
      </div>}

      {!compact && <div className="chips" style={{ marginTop: 12 }}>
        {[...ex.primaryMuscles, ...ex.secondaryMuscles].map((m) => <span key={m} className="chip v3-red">{MUSCLE_LABEL[m]}</span>)}
      </div>}
    </div>
  )
}
