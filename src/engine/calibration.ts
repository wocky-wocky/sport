/** Калібрування: з фактичного результату тесту — робочі цілі. Чисті функції. */
import type { AppData, CalibrationRecord, Decision, Exercise, ExerciseState, ReasonCode, Technique, TestType } from '../domain/types.ts'
import { CONFIG } from '../domain/config.ts'
import { getExercise } from '../domain/catalog.ts'
import { isHarder, loadKey, stepLoad } from '../domain/load.ts'
import { addDays } from '../domain/dates.ts'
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

/** Чи можна довіряти тесту настільки, щоб підвищити навантаження. */
export const isSuitableTest = (r: Pick<CalibrationRecord, 'technique' | 'conditions'>) =>
  r.technique === 'good' && r.conditions.fullRom && r.conditions.controlledTempo && r.conditions.rested

/** Порожні поля адаптивного стану (нове калібрування або міграція). */
export const freshProgress = () => ({
  successStreak: 0, rampFactor: null, heavierBlockedUntil: null, recalibrationAdvised: false, needsRecalibration: false,
}) satisfies Partial<ExerciseState>

/**
 * Застосувати запис калібрування: зберегти його та перерахувати стан вправи.
 * Важче навантаження приймається лише після придатного тесту з достатнім результатом;
 * тест у непридатних умовах ніколи не підвищує навантаження.
 */
export function applyCalibration(data: AppData, record: CalibrationRecord): AppData {
  if (data.calibrations.some((c) => c.id === record.id)) return data
  const ex = getExercise(record.exerciseId)
  const prev = data.exercises[ex.id]
  const calc = workingTargets(ex, record.value, record.testType, record.technique)
  const suitable = isSuitableTest(record)
  const calibrations = [...data.calibrations, record]
  const decisions: Decision[] = []
  const done = (state: ExerciseState): AppData => ({
    ...data, calibrations, exercises: { ...data.exercises, [ex.id]: state }, decisions: [...data.decisions, ...decisions],
  })
  const say = (code: ReasonCode, detail = '') => decisions.push(makeDecision(record, code, detail))

  const changesLoad = !!prev && loadKey(prev.load) !== loadKey(record.load)
  const goingUp = changesLoad && (record.testType === 'heavier' || isHarder(ex, prev.load, record.load, data.bands))

  // Невдалий або непридатний тест важчого: програма лишається, повтор — не раніше ніж за кілька тижнів.
  if (prev && goingUp && (!suitable || calc.fit === 'too-hard')) {
    say(suitable ? 'HEAVIER_REJECTED' : 'HEAVIER_REJECTED_CONDITIONS', suitable ? `результат ${record.value}, потрібна ціль від ${ex.range[0]}` : '')
    // дату місячного тесту поточного навантаження не зсуваємо
    return done({ ...prev, pendingTest: null, topStreak: 0, heavierBlockedUntil: addDays(record.date, CONFIG.progression.heavierRetryDays) })
  }

  // Повторний тест того самого навантаження в непридатних умовах нічого не підвищує.
  if (prev && !changesLoad && !suitable) {
    const formBroke = record.technique === 'degraded' || !record.conditions.fullRom || !record.conditions.controlledTempo
    // втома сама по собі не привід і знижувати; порушена техніка — привід
    const targets = formBroke ? prev.targets.map((t, i) => Math.min(t, calc.targets[i] ?? t)) : [...prev.targets]
    say('TEST_CONDITIONS_NO_INCREASE', `ціль ${fmt(targets)}`)
    return done({ ...prev, targets, successStreak: 0, topStreak: 0, testPostponedUntil: addDays(record.date, CONFIG.monthly.postponeDays) })
  }

  let targets = calc.targets
  // Повторний тест того самого навантаження: не стрибати різко вгору від поточних цілей.
  if (prev && !changesLoad && record.testType === 'monthly') {
    const cap = ex.metric === 'seconds' ? CONFIG.monthly.maxIncreaseSeconds : CONFIG.monthly.maxIncreaseReps
    targets = targets.map((t, i) => Math.min(t, (prev.targets[i] ?? t) + cap))
  }

  let code: ReasonCode = 'CALIBRATED'
  if (goingUp) code = 'HEAVIER_ACCEPTED'
  else if (record.testType === 'monthly') code = 'MONTHLY_RECALIBRATED'
  else if (changesLoad && prev.pendingTest?.reason === 'lighter') code = 'LIGHTER_ACCEPTED'
  say(code, `ціль ${fmt(targets)}`)

  let pendingTest: ExerciseState['pendingTest'] = null
  if (calc.fit === 'too-easy') {
    // щойно спустилися з важчого — не пропонуємо одразу повертатися
    const cameDown = changesLoad && !goingUp
    const next = suitable && !cameDown ? stepLoad(ex, record.load, data.bands, 'heavier') : null
    if (next) pendingTest = { load: next, reason: 'heavier' }
    say(next ? 'CALIBRATION_TOO_EASY' : suitable && !cameDown ? 'NO_HEAVIER_AVAILABLE' : 'TARGET_AT_TOP')
  } else if (calc.fit === 'too-hard') {
    say('CALIBRATION_TOO_HARD', `ціль нижча за ${ex.range[0]}`)
    const easier = stepLoad(ex, record.load, data.bands, 'lighter')
    if (easier) { pendingTest = { load: easier, reason: 'lighter' }; say('LIGHTER_SUGGESTED') }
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
    ...freshProgress(),
    // пауза перед важчим зберігається, доки перехід угору не відбувся
    heavierBlockedUntil: goingUp ? null : prev?.heavierBlockedUntil ?? null,
  })
}
