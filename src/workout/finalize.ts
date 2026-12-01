/** Завершення тренування: історія, калібрування з тестів, прогресія. Повторний виклик нічого не дублює. */
import type { ActiveWorkout, AppData, CalibrationRecord, ExerciseId, ExerciseState, HistoryEntry } from '../domain/types.ts'
import { addDays, toDay } from '../domain/dates.ts'
import { CONFIG } from '../domain/config.ts'
import { loadKey } from '../domain/load.ts'
import { isComplete, isPerformed } from '../domain/sides.ts'
import { applyCalibration, makeDecision } from '../engine/calibration.ts'
import { progressExercise } from '../engine/progression.ts'
import { plannedSets } from './machine.ts'

type States = HistoryEntry['statesBefore']

const snapshot = (data: AppData, ids: ExerciseId[]): States =>
  Object.fromEntries(ids.flatMap((id) => (data.exercises[id] ? [[id, data.exercises[id]]] : [])))

/** Прогнати двигун по вже записаному тренуванню. */
function applyOutcome(data: AppData, entry: HistoryEntry, at: string): AppData {
  const ids = entry.items.map((i) => i.exerciseId)
  let next: AppData = data
  entry.items.forEach((item, index) => {
    const id = item.exerciseId
    const sets = entry.sets.filter((s) => s.itemIndex === index)
    const feedback = entry.feedback[id] ?? {}
    const state = next.exercises[id]
    if (item.kind === 'test' && !feedback.pain) {
      // тест без однієї сторони не є результатом
      const result = sets.find(isComplete)
      if (!result) {
        if (!state) return
        next = {
          ...next,
          exercises: { ...next.exercises, [id]: { ...state, testPostponedUntil: addDays(entry.date, CONFIG.monthly.postponeDays) } },
          decisions: [...next.decisions, makeDecision({ id: entry.id, at, date: entry.date, exerciseId: id, workoutId: entry.id }, 'TEST_SKIPPED')],
        }
        return
      }
      const degraded = feedback.technique === 'degraded'
      const record: CalibrationRecord = {
        id: `${entry.id}:test:${id}`, exerciseId: id, load: item.load, at, date: entry.date, value: result.value, metric: result.metric,
        ...(result.sides ? { sides: result.sides as CalibrationRecord['sides'] } : {}),
        testType: item.testType === 'lighter' ? 'max' : item.testType!,
        // повідомлена втома робить тест непридатним для підвищення
        conditions: { fullRom: !degraded, controlledTempo: !degraded, rested: entry.wellbeing !== 'tired' },
        technique: degraded ? 'degraded' : 'good', notes: '', workoutId: entry.id,
      }
      next = applyCalibration(next, record)
      next = { ...next, exercises: { ...next.exercises, [id]: { ...next.exercises[id]!, lastPerformed: entry.date } } }
      return
    }
    if (!state) return
    // вправу перекалібрували, поки тренування чекало: старі підходи не рухають нову програму.
    // Біль реєструється завжди, зокрема під час тесту іншого навантаження.
    if (!feedback.pain && loadKey(state.load) !== loadKey(item.load)) {
      next = { ...next, decisions: [...next.decisions, makeDecision({ id: entry.id, at, date: entry.date, exerciseId: id, workoutId: entry.id }, 'NOT_ENOUGH_DATA')] }
      return
    }
    const out = progressExercise({
      state, item, sets, feedback, wellbeing: entry.wellbeing, mode: entry.mode, endedEarly: entry.endedEarly, rating: entry.rating,
      date: entry.date, at, workoutId: entry.id, bands: next.bands,
    })
    next = { ...next, exercises: { ...next.exercises, [id]: out.state }, decisions: [...next.decisions, ...out.decisions] }
  })
  const done: HistoryEntry = { ...entry, statesAfter: snapshot(next, ids) }
  return { ...next, history: [...next.history, done] }
}

/** Порожнє тренування не записується, але пропущений тест не повинен повертатись щоразу. */
function postponeSkippedTests(data: AppData, w: ActiveWorkout): AppData {
  const date = toDay(w.startedAt)
  const at = new Date(w.finishedAt ?? w.startedAt).toISOString()
  return w.plan.items.reduce((d, item, index) => {
    const state = d.exercises[item.exerciseId]
    // пропущено вправу цілком або обидві сторони тесту
    const skipped = w.feedback[item.exerciseId]?.skipped || w.results.some((r) => r.itemIndex === index)
    if (item.kind !== 'test' || !state || !skipped) return d
    return {
      ...d,
      exercises: { ...d.exercises, [item.exerciseId]: { ...state, testPostponedUntil: addDays(date, CONFIG.monthly.postponeDays) } },
      decisions: [...d.decisions, makeDecision({ id: w.id, at, date, exerciseId: item.exerciseId, workoutId: w.id }, 'TEST_SKIPPED')],
    }
  }, data)
}

export function finalizeWorkout(data: AppData): AppData {
  const w: ActiveWorkout | null = data.active
  if (!w || w.phase !== 'completed') return data
  const cleared: AppData = { ...data, active: null }
  if (data.history.some((h) => h.id === w.id)) return cleared
  // нічого не виконано і болю не було — нема чого записувати
  if (!w.results.some(isPerformed) && !Object.values(w.feedback).some((f) => f?.pain)) return postponeSkippedTests(cleared, w)
  const end = w.finishedAt ?? w.startedAt
  const planned = plannedSets(w.plan)
  const entry: HistoryEntry = {
    id: w.id, type: w.plan.type, mode: w.plan.mode, date: toDay(w.startedAt), startedAt: w.startedAt,
    durationSec: Math.max(0, Math.round((end - w.startedAt - w.pausedMs) / 1000)),
    status: w.results.filter(isComplete).length >= planned ? 'completed' : 'partial', plannedSets: planned,
    items: w.plan.items, sets: w.results, feedback: w.feedback, wellbeing: null, rating: null, endedEarly: w.endedEarly,
    statesBefore: snapshot(data, w.plan.items.map((i) => i.exerciseId)), statesAfter: {},
  }
  return applyOutcome(cleared, entry, new Date(end).toISOString())
}

/** Чи ще можна перерахувати рішення: це останнє тренування і стан вправ відтоді не змінювався. */
export function canReassess(data: AppData, workoutId: string) {
  const last = data.history[data.history.length - 1]
  return !!last && last.id === workoutId &&
    Object.entries(last.statesAfter).every(([id, s]) => JSON.stringify(data.exercises[id as ExerciseId]) === JSON.stringify(s))
}

/**
 * Необов'язкова оцінка на екрані підсумку: рішення перераховуються з початкового стану,
 * тому повторне редагування не накопичується. `rating` не чіпає оцінок окремих вправ.
 */
export function reassess(data: AppData, workoutId: string, feedback: HistoryEntry['feedback'], wellbeing: HistoryEntry['wellbeing'], rating?: HistoryEntry['rating']): AppData {
  if (!canReassess(data, workoutId)) return data
  const entry = data.history[data.history.length - 1]
  const exercises: AppData['exercises'] = { ...data.exercises }
  for (const [id, s] of Object.entries(entry.statesBefore)) exercises[id as ExerciseId] = s as ExerciseState
  const base: AppData = {
    ...data, exercises, history: data.history.slice(0, -1),
    calibrations: data.calibrations.filter((c) => c.workoutId !== workoutId),
    decisions: data.decisions.filter((d) => d.workoutId !== workoutId),
  }
  const at = data.decisions.find((d) => d.workoutId === workoutId)?.at ?? new Date(entry.startedAt).toISOString()
  return applyOutcome(base, { ...entry, feedback, wellbeing, rating: rating === undefined ? entry.rating : rating }, at)
}
