/** Складання конкретного тренування зі стану вправ. Не змінює дані. */
import type { AppData, Day, DayType, Exercise, ExerciseState, Load, ReasonCode, WorkoutItem, WorkoutPlan } from '../domain/types.ts'
import { CONFIG } from '../domain/config.ts'
import { exercisesFor, getExercise } from '../domain/catalog.ts'
import { isLoadAvailable } from '../domain/load.ts'
import { isLoadAllowed } from '../domain/availability.ts'
import { isUnilateral, weakerSide } from '../domain/sides.ts'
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

/** Тимчасовий множник: сильніше з двох — перерва чи ще не завершене повернення. */
export function easeFor(s: ExerciseState, today: Day) {
  const B = CONFIG.breaks
  const gap = breakDays(s, today)
  const byGap = gap > B.recalibrateAfterDays ? B.recalibrateFactor : gap > B.easeAfterDays ? B.easeFactor : 1
  return { factor: Math.min(byGap, s.rampFactor ?? 1), gap }
}

/** Для односторонньої вправи — з якої сторони почати; для решти поле відсутнє. */
function withSide(data: AppData, item: WorkoutItem): WorkoutItem {
  const { firstSide: _, ...rest } = item
  return isUnilateral(item.exerciseId, item.load) ? { ...rest, firstSide: weakerSide(data, item.exerciseId, item.load) } : rest
}

function workItem(data: AppData, ex: Exercise, s: ExerciseState, mode: 'full' | 'short', today: Day): WorkoutItem {
  const B = CONFIG.breaks
  const { factor: adjust, gap } = easeFor(s, today)
  const adaptation = isAdaptation(s, today)
  let count = adaptation || adjust < 1 ? Math.min(ex.sets, CONFIG.adaptation.sets) : ex.sets
  if (mode === 'short') count = Math.min(count, T.shortSets)
  const floor = floorFor(ex)
  // програма могла звузити діапазон: збережена стара ціль не має перевищувати нову межу
  const targets = s.targets.slice(0, count).map((t) => Math.min(t, ex.range[1])).map((t) => (adjust < 1 ? Math.max(Math.min(t, floor), Math.floor(t * adjust)) : t))
  const codes: ReasonCode[] = []
  if (gap > B.recalibrateAfterDays) codes.push('RETURN_RECALIBRATE')
  else if (gap > B.easeAfterDays) codes.push('RETURN_REDUCED')
  else if (adjust < 1) {
    // тимчасове полегшення без нової перерви: після болю, слабкого тесту чи проміжна сходинка
    codes.push(s.painReturn ? 'PAIN_CHECK' : 'RETURN_RAMP')
    if (s.recalibrationAdvised) codes.push('RETURN_RECALIBRATE')
  }
  if (s.painReturn && !codes.includes('PAIN_CHECK')) codes.push('PAIN_CHECK')
  if (adaptation && ex.sets > CONFIG.adaptation.sets) codes.push('ADAPTATION')
  return withSide(data, {
    exerciseId: ex.id, kind: 'work', testType: null, load: s.load, targets,
    restSec: restFor(ex, data) + s.restBonusSec, adjust, adaptation, reasons: codes.map(reason),
  })
}

export function estimateSec(plan: Pick<WorkoutPlan, 'items' | 'warmupSec'>, prepSec: number = T.prepSec) {
  let total = plan.warmupSec
  plan.items.forEach((item, i) => {
    const ex = getExercise(item.exerciseId)
    const sets = item.kind === 'test' ? [ex.range[1]] : item.targets
    total += T.setupSec + prepSec
    const sides = isUnilateral(item.exerciseId, item.load)
    sets.forEach((t, k) => {
      const one = ex.metric === 'seconds' ? t : t * ex.secPerRep
      // ціль — на кожну сторону, між ними — зміна положення
      total += sides ? 2 * one + T.sideSwitchSec : one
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
    if (s.painHold) { excluded.push({ exerciseId: ex.id, code: 'PAIN_PAUSED' }); continue }
    if (s.needsRecalibration) { excluded.push({ exerciseId: ex.id, code: 'NEEDS_RECALIBRATION' }); continue }
    if (!isLoadAllowed(ex, s.load)) { excluded.push({ exerciseId: ex.id, code: 'VARIANT_HIDDEN' }); continue }
    if (!isLoadAvailable(ex, s.load, data.bands)) { excluded.push({ exerciseId: ex.id, code: 'BAND_UNAVAILABLE' }); continue }
    items.push(workItem(data, ex, s, mode, today))
  }
  const warmupSec = mode === 'short' ? Math.min(data.settings.warmupSec, T.shortWarmupSec) : data.settings.warmupSec
  const prep = data.settings.prepSec

  if (mode === 'full' && recovered(data, type, today)) {
    // Не більше одного тесту за тренування; спочатку тести навантаження, потім найдавніший місячний.
    type Candidate = { item: WorkoutItem; testType: NonNullable<WorkoutItem['testType']>; load: Load; rank: number }
    const candidates = items.flatMap((item): Candidate[] => {
      const s = data.exercises[item.exerciseId]!
      const ex = getExercise(item.exerciseId)
      // спершу повернення в тонус, і лише потім будь-які тести
      if (item.adjust < 1 || s.painReturn || (s.testPostponedUntil && today < s.testPostponedUntil)) return []
      const pending = s.pendingTest
      const blocked = pending?.reason === 'heavier' && s.heavierBlockedUntil && today < s.heavierBlockedUntil
      if (pending && !blocked && isLoadAllowed(ex, pending.load) && isLoadAvailable(ex, pending.load, data.bands)) {
        return [{ item, testType: pending.reason, load: pending.load, rank: pending.reason === 'lighter' ? 200000 : 100000 }]
      }
      if (s.recalibrationAdvised) return [{ item, testType: 'return', load: s.load, rank: 50000 }]
      const over = daysBetween(testDueDate(s), today)
      return over >= 0 ? [{ item, testType: 'monthly', load: s.load, rank: over }] : []
    }).sort((a, b) => b.rank - a.rank).slice(0, CONFIG.monthly.maxPerWorkout)
    for (const c of candidates) {
      const test: WorkoutItem = withSide(data, {
        ...c.item, kind: 'test', testType: c.testType, load: c.load, targets: [], adaptation: false,
        reasons: [reason(({ monthly: 'MONTHLY_DUE', heavier: 'HEAVIER_TEST', lighter: 'LIGHTER_TEST', return: 'RETURN_TEST' } as const)[c.testType])],
      })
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
  const replacement = isLoadAllowed(ex, state.load) && isLoadAvailable(ex, state.load, data.bands) ? workItem(next, ex, state, mode, today) : null
  return { data: next, replacement }
}

/** Найближчий тест серед вправ, які зараз можна тренувати. */
export function nextTest(data: AppData, today: Day) {
  const list = Object.values(data.exercises).flatMap((s) => {
    if (!s || s.painHold || s.painReturn || s.needsRecalibration || !isLoadAllowed(getExercise(s.exerciseId), s.load)) return []
    const pending = s.pendingTest && isLoadAllowed(getExercise(s.exerciseId), s.pendingTest.load) ? s.pendingTest : null
    const kind: NonNullable<WorkoutItem['testType']> = pending?.reason ?? (s.recalibrationAdvised ? 'return' : 'monthly')
    const waiting = kind === 'heavier' ? s.heavierBlockedUntil : s.testPostponedUntil
    const date = kind === 'monthly' ? testDueDate(s) : waiting && waiting > today ? waiting : today
    return [{ exerciseId: s.exerciseId, date, kind, load: pending?.load ?? s.load }]
  })
  return list.sort((a, b) => a.date.localeCompare(b.date) || (a.kind === 'monthly' ? 1 : 0) - (b.kind === 'monthly' ? 1 : 0))[0] ?? null
}
