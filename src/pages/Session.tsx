import { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { MUSCLE_LABEL } from '../viewer3d/muscles'
import { get3D } from '../viewer3d/exercises3d'
import Exercise3DOrVideo from '../viewer3d/Exercise3DOrVideo'
import { DAY_PLANS, actions, buildPlan, lastReps, todaysPlanIndex, useStore } from '../store'
import Stepper from '../ui/Stepper'
import { IconCheck, IconClose, IconInfo, IconNext, IconTimer } from '../ui/icons'

type Phase = 'work' | 'rest' | 'done'
const RING = 2 * Math.PI * 100

/** Тренування на весь екран: одна вправа, один підхід, одна головна кнопка. */
export default function Session() {
  const [sp] = useSearchParams()
  const nav = useNavigate()
  const s = useStore()
  const dayIdx = Math.min(DAY_PLANS.length - 1, Math.max(0, Number(sp.get('day') ?? todaysPlanIndex())))
  const day = DAY_PLANS[dayIdx]
  const plan = useMemo(() => buildPlan(day.groups, s.maxes), []) // eslint-disable-line react-hooks/exhaustive-deps

  const [ei, setEi] = useState(0)
  const [si, setSi] = useState(0)
  const [phase, setPhase] = useState<Phase>('work')
  const [reps, setReps] = useState(plan[0]?.reps ?? 10)
  const [left, setLeft] = useState(0)
  const [total, setTotal] = useState(1)
  const [next, setNext] = useState<{ e: number; s: number } | null>(null)
  const startedAt = useRef(Date.now())
  const totals = useRef({ sets: 0, reps: 0, sec: 0 })
  const saved = useRef(false)

  const item = plan[ei]

  // Екран не гасне під час тренування (у залі телефон лежить осторонь)
  useEffect(() => {
    let lock: { release: () => Promise<void> } | null = null
    const req = () => (navigator as any).wakeLock?.request('screen').then((l: any) => { lock = l }).catch(() => {})
    req()
    const vis = () => { if (!document.hidden) req() }
    document.addEventListener('visibilitychange', vis)
    return () => { document.removeEventListener('visibilitychange', vis); lock?.release().catch(() => {}) }
  }, [])

  const finish = () => {
    if (saved.current) return
    saved.current = true
    totals.current.sec = Math.round((Date.now() - startedAt.current) / 1000)
    if (totals.current.sets > 0) actions.finishSession({ sec: totals.current.sec, sets: totals.current.sets, reps: totals.current.reps, plan: day.id })
  }

  const advance = (to: { e: number; s: number }) => {
    // у межах однієї вправи лишаємо те, що користувач щойно робив; нова вправа — її ціль
    setReps(to.e === ei ? reps : plan[to.e].reps)
    setEi(to.e); setSi(to.s); setNext(null); setPhase('work')
  }

  // Таймер відпочинку
  useEffect(() => {
    if (phase !== 'rest') return
    if (left <= 0) { if (next) advance(next); return }
    const t = setTimeout(() => setLeft((l) => l - 1), 1000)
    return () => clearTimeout(t)
  }, [phase, left]) // eslint-disable-line react-hooks/exhaustive-deps

  if (!item) { nav('/', { replace: true }); return null }

  const completeSet = () => {
    actions.logSet({ exId: item.ex.id, reps, band: item.band, effort: item.pct })
    totals.current.sets += 1; totals.current.reps += reps
    const n = si + 1 < item.sets ? { e: ei, s: si + 1 } : ei + 1 < plan.length ? { e: ei + 1, s: 0 } : null
    if (!n) { finish(); setPhase('done'); return }
    setNext(n); setTotal(item.restSec); setLeft(item.restSec); setPhase('rest')
  }

  const close = () => {
    if (phase === 'done') return nav('/', { replace: true })
    if (totals.current.sets > 0 && !confirm('Завершити тренування? Виконані підходи збережено.')) return
    finish(); nav('/', { replace: true })
  }

  const seconds = item.ex.metric === 'seconds'
  const unit = seconds ? 'секунд' : 'повторів'
  const prev = lastReps(s.logs, item.ex.id)
  const nextItem = next ? plan[next.e] : null

  return (
    <div className="session" role="dialog" aria-label="Тренування">
      <div className="session-top">
        <button className="icon-btn" onClick={close} aria-label="Завершити тренування"><IconClose size={22} /></button>
        <div className="segbar" aria-label={`Вправа ${Math.min(ei + 1, plan.length)} з ${plan.length}`}>
          {plan.map((p, i) => <i key={p.ex.id} className={phase === 'done' || i < ei ? 'done' : i === ei ? 'cur' : ''} />)}
        </div>
      </div>

      {phase === 'work' && (
        <>
          <div className="session-body" key={`${ei}`}>
            <div className="t-label">Вправа {ei + 1} з {plan.length}</div>
            <h1 className="t-display" style={{ fontSize: 28, margin: 'var(--s2) 0 var(--s3)' }}>{item.ex.name}</h1>
            <div className="chips" style={{ marginBottom: 'var(--s4)' }}>
              {(get3D(item.ex.id)?.primaryMuscles ?? []).map((m) => <span key={m} className="chip v3-red">{MUSCLE_LABEL[m]}</span>)}
              {item.ex.muscles.slice(0, get3D(item.ex.id) ? 0 : 3).map((m) => <span key={m} className="chip">{m}</span>)}
            </div>

            <Exercise3DOrVideo id={item.ex.id} compact />

            <details className="how" style={{ marginTop: 'var(--s3)' }}>
              <summary><span className="row" style={{ gap: 8 }}><IconInfo size={18} />Як виконувати</span></summary>
              <p>{item.ex.how}</p>
            </details>

            <div className="card" style={{ marginTop: 'var(--s3)' }}>
              <div className="row" style={{ justifyContent: 'space-between', marginBottom: 'var(--s4)' }}>
                <div>
                  <div className="item-title">Підхід {si + 1} з {item.sets}</div>
                  <div className="item-sub num">{prev != null ? `минулого разу: ${prev}` : `ціль: ${item.reps}`}{item.untested ? ' · без тесту' : ''}</div>
                </div>
                <div className="setdots" aria-hidden="true">{Array.from({ length: item.sets }, (_, i) => <i key={i} className={i < si ? 'done' : i === si ? 'cur' : ''} />)}</div>
              </div>
              <Stepper value={reps} onChange={setReps} unit={unit} step={seconds ? 5 : 1} />
            </div>
          </div>
          <div className="session-foot">
            <button className="btn lime full" onClick={completeSet}><IconCheck size={22} />Готово, підхід {si + 1}</button>
          </div>
        </>
      )}

      {phase === 'rest' && nextItem && next && (
        <>
          <div className="session-body" style={{ display: 'flex', flexDirection: 'column', justifyContent: 'center' }}>
            <div className="t-label" style={{ textAlign: 'center' }}>Відпочинок</div>
            <div className="ring" role="timer" aria-live="off">
              <svg width="220" height="220" viewBox="0 0 220 220" aria-hidden="true">
                <circle className="track" cx="110" cy="110" r="100" />
                <circle className="bar" cx="110" cy="110" r="100" strokeDasharray={RING} strokeDashoffset={RING * (1 - left / total)} />
              </svg>
              <div className="center"><b>{left}</b><span className="t-cap">секунд</span></div>
            </div>
            <div className="card row">
              <span className="tile"><IconNext size={22} /></span>
              <span className="grow">
                <span className="t-label" style={{ display: 'block', marginBottom: 6 }}>{next.e === ei ? 'Далі' : 'Наступна вправа'}</span>
                <span className="item-title" style={{ display: 'block' }}>{nextItem.ex.name}</span>
                <span className="item-sub num" style={{ display: 'block' }}>підхід {next.s + 1} з {nextItem.sets} · {next.e === ei ? reps : nextItem.reps}{nextItem.ex.metric === 'seconds' ? ' с' : ' повторів'}</span>
              </span>
            </div>
          </div>
          <div className="session-foot row">
            <button className="btn ghost grow" onClick={() => { setLeft((l) => l + 15); setTotal((t) => t + 15) }}><IconTimer size={20} />+15 с</button>
            <button className="btn grow" onClick={() => advance(next)}>Пропустити</button>
          </div>
        </>
      )}

      {phase === 'done' && (
        <>
          <div className="session-body">
            <div className="done-badge"><IconCheck size={44} /></div>
            <h1 className="t-display" style={{ textAlign: 'center' }}>Тренування завершено</h1>
            <p className="t-cap" style={{ textAlign: 'center', margin: 'var(--s2) 0 var(--s5)' }}>{day.label}</p>
            <div className="card dark stats">
              <div className="stat"><b>{totals.current.sets}</b><span>підходів</span></div>
              <div className="stat"><b>{totals.current.reps}</b><span>повторів</span></div>
              <div className="stat"><b>{Math.max(1, Math.round(totals.current.sec / 60))}</b><span>хвилин</span></div>
            </div>
          </div>
          <div className="session-foot"><button className="btn lime full" onClick={() => nav('/', { replace: true })}>Готово</button></div>
        </>
      )}
    </div>
  )
}
