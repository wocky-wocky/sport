import { useState } from 'react'
import { Navigate, useNavigate, useParams } from 'react-router-dom'
import type { AppData, ExerciseId, HistoryEntry } from '../domain/types.ts'
import { DAY_LABEL, getExercise } from '../domain/catalog.ts'
import { toDay } from '../domain/dates.ts'
import { loadKey } from '../domain/load.ts'
import { isComplete, isUnilateral } from '../domain/sides.ts'
import { canReassess, reassess } from '../workout/finalize.ts'
import { nextWorkout } from '../engine/schedule.ts'
import { update, useData } from '../app/store.ts'
import { fmtRelative, fmtResults, fmtValue, loadLabel, minutes, plural, testTitle } from '../ui/format.ts'
import { useArm } from '../ui/components/common.tsx'
import { IconCheck } from '../ui/icons.tsx'
import { FeedbackChips } from './Workout.tsx'

/** Одним рядком: що змінилося в програмі вправи після цього тренування. */
function change(data: AppData, entry: HistoryEntry, id: ExerciseId): { text: string; changed: boolean } {
  const ex = getExercise(id)
  const before = entry.statesBefore[id], after = entry.statesAfter[id]
  if (!after) return { text: 'без змін', changed: false }
  if (after.painHold) return { text: 'на паузі через біль', changed: true }
  const t = (v: number[]) => v.map((x) => fmtValue(x, ex.metric)).join(' / ') + (isUnilateral(id, after.load) ? ' на кожну руку' : '')
  if (before && loadKey(before.load) !== loadKey(after.load)) return { text: `${loadLabel(data, ex, after.load)}: ${t(after.targets)}`, changed: true }
  const test = after.pendingTest ? `далі — ${testTitle(after.pendingTest.reason, after.pendingTest.load, after.load).toLowerCase()}` : ''
  if (before && before.targets.join() !== after.targets.join()) return { text: [`${before.targets.map((x) => fmtValue(x, ex.metric)).join(' / ')} → ${t(after.targets)}`, test].filter(Boolean).join(' · '), changed: true }
  if (test) return { text: test, changed: true }
  if (after.rampFactor != null) return { text: 'ще трохи легше наступного разу', changed: false }
  if (after.successStreak > 0) return { text: 'план виконано · ще один успіх — і ціль зросте', changed: false }
  return { text: 'без змін', changed: false }
}

const RATINGS = [['easy', 'Легко'], ['ok', 'Нормально'], ['hard', 'Важко']] as const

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
  const done = ids.filter((x) => entry.sets.some((s) => s.exerciseId === x))
  const apply = (feedback: HistoryEntry['feedback'], wellbeing = entry.wellbeing) => update((d) => reassess(d, entry.id, feedback, wellbeing))
  // загальна оцінка зберігається окремо й не перезаписує оцінки вправ
  const rate = (value: NonNullable<HistoryEntry['rating']>) => update((d) => reassess(d, entry.id, entry.feedback, entry.wellbeing, entry.rating === value ? null : value))
  const advice = [
    decisions.some((d) => d.code === 'PAIN_HOLD') && 'Вправу з болем призупинено — поверни її лише тоді, коли будеш готовий. Якщо біль повторюється, звернись до фахівця.',
    decisions.some((d) => d.code === 'RECALIBRATION_ADVISED') && 'Після довгої перерви рекомендовано повторити калібрування.',
  ].filter(Boolean) as string[]

  return (
    <div className="session">
      <div className="session-body">
        <div className="done-badge"><IconCheck size={40} /></div>
        <h1 className="t-display center">{entry.status === 'completed' ? 'Тренування завершено' : 'Виконане збережено'}</h1>
        <p className="t-cap center">{DAY_LABEL[entry.type]}{entry.mode === 'short' ? ' · скорочене' : ''}</p>
        <div className="card stats">
          <div className="stat"><b>{minutes(entry.durationSec)}</b><span>{plural(minutes(entry.durationSec), ['хвилина', 'хвилини', 'хвилин'])}</span></div>
          <div className="stat"><b>{entry.sets.filter(isComplete).length}/{entry.plannedSets}</b><span>підходи</span></div>
        </div>

        <h2 className="t-title">Програма далі</h2>
        <div className="card flush list">
          {ids.map((exId) => {
            const c = change(data, entry, exId)
            const sets = entry.sets.filter((s) => s.exerciseId === exId)
            return (
              <div key={exId} className="item static column">
                <span className="item-title">{getExercise(exId).name}</span>
                <span className={c.changed ? 'why num' : 'item-sub num'}>{c.text}</span>
                {open && (
                  <>
                    <span className="item-sub num">{sets.length ? `Виконано: ${fmtResults(sets)}` : 'не виконано'}</span>
                    {decisions.filter((d) => d.exerciseId === exId).map((d) => <span key={d.id} className="item-sub">{d.text}{d.detail ? ` (${d.detail})` : ''}</span>)}
                    {editable && <FeedbackChips value={entry.feedback[exId] ?? {}} onChange={(patch) => apply({ ...entry.feedback, [exId]: { ...entry.feedback[exId], ...patch } })} />}
                  </>
                )}
              </div>
            )
          })}
        </div>
        <button className="btn text full" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? 'Сховати пояснення' : 'Пояснення та оцінки вправ'}</button>

        {editable && done.length > 0 && (
          <div className="feedback">
            <p className="t-cap">Як пройшло? Необов’язково. Оцінки окремих вправ мають перевагу.</p>
            <div className="chips">
              {RATINGS.map(([k, label]) => <button key={k} className={`chip-btn ${entry.rating === k ? 'on' : ''}`} aria-pressed={entry.rating === k} onClick={() => rate(k)}>{label}</button>)}
              <button className={`chip-btn ${entry.wellbeing === 'tired' ? 'on' : ''}`} aria-pressed={entry.wellbeing === 'tired'} onClick={() => apply(entry.feedback, entry.wellbeing === 'tired' ? null : 'tired')}>Втома</button>
            </div>
          </div>
        )}
        {advice.map((a) => <p key={a} className="callout">{a}</p>)}
        <p className="t-body center">Наступне: <b>{DAY_LABEL[next.type]}</b>, {fmtRelative(next.date)}</p>
      </div>
      <div className="session-foot" onClickCapture={arm}><button className="btn lime full xl" onClick={() => nav('/', { replace: true })}>На головну</button></div>
    </div>
  )
}
