/** Складання конкретного тренування зі стану вправ. Не змінює дані. */
import type { AppData, Day, DayType, Exercise, ExerciseState, Load, ReasonCode, WorkoutItem, WorkoutPlan } from '../domain/types.ts'
import { CONFIG } from '../domain/config.ts'
import { exercisesFor, getExercise } from '../domain/catalog.ts'
import { isLoadAvailable } from '../domain/load.ts'
import { addDays, daysBetween } from '../domain/dates.ts'
import { floorFor } from './calibration.ts'
import { reason } from './reasons.ts'

const T = CONFIG.timing

export function isAdaptation(s: ExerciseState, today: Day) {
  const A = CONFIG.adaptation
  const days = daysBetween(s.startDate, today)
  if (days >= A.maxDays && s.successes >= 1) return false
  return !(days >= A.minDays && s.successes >= A.minSuccesses)
}

/** Днів без цієї вправи (калібрування теж рахується як виконання). */
export function breakDays(s: ExerciseState, today: Day) {
  const last = s.lastPerformed && s.lastPerformed > s.lastCalibrationDate ? s.lastPerformed : s.lastCalibrationDate
  return daysBetween(last, today)
}

export const testDueDate = (s: ExerciseState): Day => {
  const due = addDays(s.lastCalibrationDate, CONFIG.monthly.intervalDays)
  return s.testPostponedUntil && s.testPostponedUntil > due ? s.testPostponedUntil : due
}

export function restFor(ex: Exercise, data: AppData) {
  const s = data.settings
  return ex.complexity === 'compound' ? s.restCompoundSec : ex.complexity === 'hold' ? s.restHoldSec : s.restIsolationSec
}

function workItem(data: AppData, ex: Exercise, s: ExerciseState, mode: 'full' | 'short', today: Day): WorkoutItem {
  const gap = breakDays(s, today)
  const B = CONFIG.breaks
  const adjust = gap > B.recalibrateAfterDays ? B.recalibrateFactor : gap > B.easeAfterDays ? B.easeFactor : 1
  const adaptation = isAdaptation(s, today)
  let count = adaptation || adjust < 1 ? Math.min(ex.sets, CONFIG.adaptation.sets) : ex.sets
  if (mode === 'short') count = Math.min(count, T.shortSets)
  const floor = floorFor(ex)
  const targets = s.targets.slice(0, count).map((t) => (adjust < 1 ? Math.max(Math.min(t, floor), Math.floor(t * adjust)) : t))
  const codes: ReasonCode[] = []
  if (adjust === B.recalibrateFactor) codes.push('RETURN_RECALIBRATE')
  else if (adjust < 1) codes.push('RETURN_REDUCED')
  if (s.painHold) codes.push('PAIN_CHECK')
  if (adaptation && ex.sets > CONFIG.adaptation.sets) codes.push('ADAPTATION')
  return {
    exerciseId: ex.id, kind: 'work', testType: null, load: s.load, targets,
    restSec: restFor(ex, data) + s.restBonusSec, adjust, adaptation, reasons: codes.map(reason),
  }
}

export function estimateSec(plan: Pick<WorkoutPlan, 'items' | 'warmupSec'>, prepSec: number = T.prepSec) {
  let total = plan.warmupSec
  plan.items.forEach((item, i) => {
    const ex = getExercise(item.exerciseId)
    const sets = item.kind === 'test' ? [ex.range[1]] : item.targets
    total += T.setupSec + prepSec
    sets.forEach((t, k) => {
      total += ex.metric === 'seconds' ? t : t * ex.secPerRep
      if (k < sets.length - 1) total += item.restSec
    })
    if (i < plan.items.length - 1) total += Math.max(T.transitionMinSec, item.restSec)
  })
  return Math.round(total)
}

/** Чи є сьогодні умови для контрольного тесту (відновлення, самопочуття). */
function recovered(data: AppData, type: DayType, today: Day) {
  const last = data.history[data.history.length - 1]
  if (last?.wellbeing === 'tired' && daysBetween(last.date, today) <= 3) return false
  return !data.history.some((h) => h.type === type && daysBetween(h.date, today) < 2)
}

export function buildPlan(data: AppData, type: DayType, mode: 'full' | 'short', today: Day): WorkoutPlan {
  const items: WorkoutItem[] = []
  const excluded: WorkoutPlan['excluded'] = []
  for (const ex of exercisesFor(type)) {
    const s = data.exercises[ex.id]
    if (!s) { excluded.push({ exerciseId: ex.id, code: 'UNCALIBRATED' }); continue }
    if (!isLoadAvailable(ex, s.load, data.bands)) { excluded.push({ exerciseId: ex.id, code: 'BAND_UNAVAILABLE' }); continue }
    items.push(workItem(data, ex, s, mode, today))
  }
  const warmupSec = mode === 'short' ? Math.min(data.settings.warmupSec, T.shortWarmupSec) : data.settings.warmupSec
  const prep = data.settings.prepSec

  if (mode === 'full' && recovered(data, type, today)) {
    // Не більше одного тесту за тренування; спочатку тести навантаження, потім найдавніший місячний.
    type Candidate = { item: WorkoutItem; testType: 'monthly' | 'heavier' | 'lighter'; load: Load; rank: number }
    const candidates = items.flatMap((item): Candidate[] => {
      const s = data.exercises[item.exerciseId]!
      const ex = getExercise(item.exerciseId)
      if (s.painHold || item.adjust < 1 || (s.testPostponedUntil && today < s.testPostponedUntil)) return []
      if (s.pendingTest && isLoadAvailable(ex, s.pendingTest.load, data.bands)) {
        return [{ item, testType: s.pendingTest.reason, load: s.pendingTest.load, rank: 100000 }]
      }
      const over = daysBetween(testDueDate(s), today)
      return over >= 0 ? [{ item, testType: 'monthly' as const, load: s.load, rank: over }] : []
    }).sort((a, b) => b.rank - a.rank).slice(0, CONFIG.monthly.maxPerWorkout)
    for (const c of candidates) {
      const test: WorkoutItem = {
        ...c.item, kind: 'test', testType: c.testType, load: c.load, targets: [], adaptation: false,
        reasons: [reason(c.testType === 'monthly' ? 'MONTHLY_DUE' : c.testType === 'heavier' ? 'HEAVIER_TEST' : 'LIGHTER_TEST')],
      }
      // тест — на початку, до накопиченої втоми
      items.splice(items.indexOf(c.item), 1)
      items.unshift(test)
    }
  }

  if (mode === 'short' && items.length > 2) {
    const byPriority = [...items].sort((a, b) => getExercise(a.exerciseId).priority - getExercise(b.exerciseId).priority)
    const chosen: WorkoutItem[] = []
    for (const item of byPriority) {
      // відпочинок не скорочуємо — натомість беремо менше вправ
      if (chosen.length >= 2 && estimateSec({ items: [...chosen, item], warmupSec }, prep) > T.shortMaxSec) continue
      chosen.push(item)
    }
    items.splice(0, items.length, ...chosen)
  }

  const plan: WorkoutPlan = { type, mode, date: today, warmupSec, items, excluded, estimatedSec: 0 }
  plan.estimatedSec = items.length ? estimateSec(plan, prep) : 0
  return plan
}

/** Перенести тест: замість нього звичайні робочі підходи. */
export function postponeTest(data: AppData, item: WorkoutItem, mode: 'full' | 'short', today: Day) {
  const ex = getExercise(item.exerciseId)
  const state = { ...data.exercises[ex.id]!, testPostponedUntil: addDays(today, CONFIG.monthly.postponeDays) }
  const next: AppData = { ...data, exercises: { ...data.exercises, [ex.id]: state } }
  const replacement = isLoadAvailable(ex, state.load, data.bands) ? workItem(next, ex, state, mode, today) : null
  return { data: next, replacement }
}

/** Найближчий контрольний тест серед відкаліброваних вправ. */
export function nextTest(data: AppData) {
  return Object.values(data.exercises)
    .map((s) => ({ exerciseId: s!.exerciseId, date: testDueDate(s!), pending: s!.pendingTest?.reason ?? null }))
    .sort((a, b) => (a.pending ? 0 : 1) - (b.pending ? 0 : 1) || a.date.localeCompare(b.date))[0] ?? null
}
