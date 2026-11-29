import { useState } from 'react'
import { Navigate, useNavigate, useParams } from 'react-router-dom'
import { DAY_LABEL, getExercise } from '../domain/catalog.ts'
import { toDay } from '../domain/dates.ts'
import { canReassess, reassess } from '../workout/finalize.ts'
import { nextWorkout } from '../engine/schedule.ts'
import { update, useData } from '../app/store.ts'
import { count, fmtRelative, fmtValue, minutes, SETS } from '../ui/format.ts'
import { IconCheck } from '../ui/icons.tsx'
import { FeedbackChips } from './Workout.tsx'
import { useArm } from '../ui/components/common.tsx'

export default function Summary() {
  const { id } = useParams()
  const data = useData()
  const nav = useNavigate()
  const [open, setOpen] = useState(false)
  const arm = useArm('summary')
  const entry = data.history.find((h) => h.id === id)
  if (!entry || entry.type === 'legacy') return <Navigate to="/" replace />
  const editable = canReassess(data, entry.id)
  const next = nextWorkout(data, toDay())
  const decisions = data.decisions.filter((d) => d.workoutId === entry.id)
  const ids = [...new Set(entry.items.map((i) => i.exerciseId))]

  return (
    <div className="session">
      <div className="session-body">
        <div className="done-badge"><IconCheck size={44} /></div>
        <h1 className="t-display center">{entry.status === 'completed' ? 'Тренування завершено' : 'Виконане збережено'}</h1>
        <p className="t-cap center">{DAY_LABEL[entry.type]}{entry.mode === 'short' ? ' · скорочене' : ''}</p>
        <div className="card stats">
          <div className="stat"><b>{entry.sets.length}/{entry.plannedSets}</b><span>підходи</span></div>
          <div className="stat"><b>{minutes(entry.durationSec)}</b><span>хвилин</span></div>
          <div className="stat"><b>{ids.filter((x) => entry.sets.some((s) => s.exerciseId === x)).length}</b><span>вправ</span></div>
        </div>
        <p className="t-body center" style={{ margin: 'var(--s4) 0' }}>Наступне: <b>{DAY_LABEL[next.type]}</b>, {fmtRelative(next.date)}</p>

        <div className="card flush list">
          {ids.map((exId) => {
            const ex = getExercise(exId)
            const sets = entry.sets.filter((s) => s.exerciseId === exId)
            return (
              <div key={exId} className="item static column">
                <span className="item-title">{ex.name}</span>
                <span className="item-sub num">{sets.length ? `${count(sets.length, SETS)}: ${sets.map((s) => fmtValue(s.value, s.metric)).join(' / ')}` : 'не виконано'}</span>
                {decisions.filter((d) => d.exerciseId === exId).map((d) => <span key={d.id} className="why">{d.text}{d.detail ? ` (${d.detail})` : ''}</span>)}
                {open && <FeedbackChips value={entry.feedback[exId] ?? {}} onChange={(patch) => update((d) => reassess(d, entry.id, { ...entry.feedback, [exId]: { ...entry.feedback[exId], ...patch } }, entry.wellbeing))} />}
              </div>
            )
          })}
        </div>

        {editable && (
          <div className="feedback">
            <p className="t-cap">Самопочуття (необов’язково):</p>
            <div className="chips">
              {(['good', 'tired'] as const).map((k) => (
                <button key={k} className={`chip-btn ${entry.wellbeing === k ? 'on' : ''}`} aria-pressed={entry.wellbeing === k}
                  onClick={() => update((d) => reassess(d, entry.id, entry.feedback, entry.wellbeing === k ? null : k))}>{k === 'good' ? 'Добре' : 'Втома'}</button>
              ))}
              <button className="chip-btn" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? 'Сховати оцінки вправ' : 'Оцінити вправи'}</button>
            </div>
          </div>
        )}
      </div>
      <div className="session-foot" onClickCapture={arm}><button className="btn lime full xl" onClick={() => nav('/', { replace: true })}>На головну</button></div>
    </div>
  )
}
