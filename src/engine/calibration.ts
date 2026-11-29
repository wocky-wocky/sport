/** Калібрування: з фактичного результату тесту — робочі цілі. Чисті функції. */
import type { AppData, CalibrationRecord, Decision, Exercise, ExerciseState, ReasonCode, Technique, TestType } from '../domain/types.ts'
import { CONFIG } from '../domain/config.ts'
import { getExercise } from '../domain/catalog.ts'
import { loadKey, stepLoad } from '../domain/load.ts'
import { reason } from './reasons.ts'

const C = CONFIG.calibration

export type Fit = 'ok' | 'too-easy' | 'too-hard'

export const floorFor = (ex: Exercise) => (ex.metric === 'seconds' ? C.minSeconds : C.minReps)
const roundDown = (ex: Exercise, v: number) =>
  ex.metric === 'seconds' ? Math.floor(v / C.secondsRound) * C.secondsRound : Math.floor(v)

/**
 * Робочі цілі з результату тесту. Відсоток від максимуму — лише стартовий орієнтир, не RIR.
 * Ціль ніколи не перевищує показаний результат і верхню межу діапазону.
 */
export function workingTargets(ex: Exercise, value: number, testType: TestType, technique: Technique = 'good') {
  const hold = ex.metric === 'seconds'
  const fraction = hold ? C.holdFraction : testType === 'submax' ? C.submaxFraction : C.maxFraction
  const raw = roundDown(ex, value * fraction * (technique === 'degraded' ? C.degradedTechniqueFactor : 1) + 1e-9)
  const [lo, hi] = ex.range
  const floor = Math.max(1, Math.min(floorFor(ex), Math.floor(value)))
  const drop = hold ? 0 : C.fatigueDropPerSet
  const targets = Array.from({ length: ex.sets }, (_, i) => Math.min(hi, Math.max(floor, raw - i * drop)))
  const fit: Fit = raw > hi ? 'too-easy' : raw < lo ? 'too-hard' : 'ok'
  return { targets, base: raw, fit }
}

export function makeDecision(r: CalibrationRecord | { id: string; at: string; date: string; exerciseId: CalibrationRecord['exerciseId']; workoutId: string | null }, code: ReasonCode, detail = ''): Decision {
  return { ...reason(code), id: `${r.id}:${r.exerciseId}:${code}`, at: r.at, date: r.date, exerciseId: r.exerciseId, workoutId: r.workoutId, detail }
}

const fmt = (t: number[]) => t.join(' / ')

/**
 * Застосувати запис калібрування: зберегти його та перерахувати стан вправи.
 * Тест важчого навантаження змінює резинку лише тоді, коли результат вкладається в діапазон.
 */
export function applyCalibration(data: AppData, record: CalibrationRecord): AppData {
  if (data.calibrations.some((c) => c.id === record.id)) return data
  const ex = getExercise(record.exerciseId)
  const prev = data.exercises[ex.id]
  const calc = workingTargets(ex, record.value, record.testType, record.technique)
  const calibrations = [...data.calibrations, record]
  const decisions: Decision[] = []
  const done = (state: ExerciseState): AppData => ({
    ...data, calibrations, exercises: { ...data.exercises, [ex.id]: state }, decisions: [...data.decisions, ...decisions],
  })

  const changesLoad = prev && loadKey(prev.load) !== loadKey(record.load)

  // Невдалий тест важчого навантаження: поточна програма лишається.
  if (record.testType === 'heavier' && prev && changesLoad && calc.fit === 'too-hard') {
    decisions.push(makeDecision(record, 'HEAVIER_REJECTED', `результат ${record.value}, потрібна ціль від ${ex.range[0]}`))
    // дату контрольного тесту поточного навантаження не зсуваємо
    return done({ ...prev, pendingTest: null, topStreak: 0 })
  }

  let targets = calc.targets
  // Повторний тест того самого навантаження: не стрибати різко вгору від поточних цілей.
  if (prev && !changesLoad && record.testType === 'monthly') {
    const cap = ex.metric === 'seconds' ? CONFIG.monthly.maxIncreaseSeconds : CONFIG.monthly.maxIncreaseReps
    targets = targets.map((t, i) => Math.min(t, (prev.targets[i] ?? t) + cap))
  }

  let code: ReasonCode = 'CALIBRATED'
  if (record.testType === 'heavier' && changesLoad) code = calc.fit === 'too-hard' ? 'CALIBRATION_TOO_HARD' : 'HEAVIER_ACCEPTED'
  else if (record.testType === 'monthly') code = 'MONTHLY_RECALIBRATED'
  else if (changesLoad && prev?.pendingTest?.reason === 'lighter') code = 'LIGHTER_ACCEPTED'
  decisions.push(makeDecision(record, code, `ціль ${fmt(targets)}`))

  let pendingTest: ExerciseState['pendingTest'] = null
  if (calc.fit === 'too-easy') {
    const next = stepLoad(ex, record.load, data.bands, 'heavier')
    if (next) pendingTest = { load: next, reason: 'heavier' }
    decisions.push(makeDecision(record, next ? 'CALIBRATION_TOO_EASY' : 'NO_HEAVIER_AVAILABLE'))
  } else if (calc.fit === 'too-hard') {
    decisions.push(makeDecision(record, 'CALIBRATION_TOO_HARD', `ціль нижча за ${ex.range[0]}`))
  }

  return done({
    exerciseId: ex.id,
    load: record.load,
    calibrationId: record.id,
    startDate: prev?.startDate ?? record.date,
    lastCalibrationDate: record.date,
    targets,
    successes: prev?.successes ?? 0,
    failStreak: 0,
    topStreak: 0,
    techniqueStreak: 0,
    restBonusSec: changesLoad ? 0 : prev?.restBonusSec ?? 0,
    lastPerformed: prev?.lastPerformed ?? null,
    painHold: false,
    pendingTest,
    testPostponedUntil: null,
  })
}
