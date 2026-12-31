/** Калібрування: з фактичного результату тесту — робочі цілі. Чисті функції. */
import type { AppData, CalibrationRecord, Decision, Exercise, ExerciseState, ReasonCode, Technique, TestType } from '../domain/types.ts'
import { CONFIG } from '../domain/config.ts'
import { getExercise } from '../domain/catalog.ts'
import { harderAfter, isHarder, isLoadAvailable, loadKey, stepLoad } from '../domain/load.ts'
import { isLoadAllowed } from '../domain/availability.ts'
import { addDays } from '../domain/dates.ts'
import { isComplete, isUnilateral } from '../domain/sides.ts'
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

/** Справжній максимум у придатних умовах: тільки такі результати порівнюються між собою. */
export const isComparableMax = (r: Pick<CalibrationRecord, 'technique' | 'conditions' | 'testType'>) =>
  r.testType !== 'submax' && isSuitableTest(r)

/** Порожні поля адаптивного стану (нове калібрування або міграція). */
export const freshProgress = () => ({
  successStreak: 0, rampFactor: null, heavierBlockedUntil: null, recalibrationAdvised: false, needsRecalibration: false,
  painReturn: false, provisional: false,
}) satisfies Partial<ExerciseState>

/** Чому запис тесту не бере участі в порівняннях (позначка в записі або рішення давніших версій). */
export const exclusionOf = (data: Pick<AppData, 'decisions'>, r: CalibrationRecord): CalibrationRecord['excluded'] | null =>
  r.excluded ?? (data.decisions.some((d) => d.id === `${r.id}:${r.exerciseId}:PAIN_CALIBRATION_BLOCKED`) ? 'blocked' : null)

/** Зіставні максимуми навантаження: придатні, не «із запасом», не заблоковані й на тій самій гумі. */
export const comparableMaxes = (data: Pick<AppData, 'calibrations' | 'decisions'>, id: CalibrationRecord['exerciseId'], key: string) =>
  data.calibrations.filter((c) => c.exerciseId === id && loadKey(c.load) === key && isComparableMax(c) && !exclusionOf(data, c))

/**
 * Останні (до двох) придатні виконання цим навантаженням: повне звичайне тренування без болю, втоми
 * та порушень техніки, вправа виконана повністю. true — усі успішні; null — даних нема.
 */
export function recentWorkSuccess(data: AppData, id: CalibrationRecord['exerciseId'], key: string): boolean | null {
  const seen: boolean[] = []
  for (let i = data.history.length - 1; i >= 0 && seen.length < 2; i--) {
    const h = data.history[i]
    if (h.mode !== 'full' || h.endedEarly || h.wellbeing === 'tired') continue
    for (const [index, item] of h.items.entries()) {
      if (item.exerciseId !== id || item.kind !== 'work' || item.adjust < 1 || loadKey(item.load) !== key) continue
      if (h.feedback[id]?.pain || h.feedback[id]?.technique === 'degraded') continue
      const sets = h.sets.filter((s) => s.itemIndex === index && isComplete(s))
      if (sets.length >= item.targets.length) seen.push(sets.every((s) => s.value >= (s.target ?? 0)))
    }
  }
  return seen.length ? seen.every(Boolean) : null
}

/**
 * Контрольний тест того самого навантаження. Він фіксує максимум і НЕ перераховує цілі за формулою:
 * не підвищує їх і не знижує, доки результат не гірший. Гірший — тимчасове полегшення.
 */
function controlTest(data: AppData, prev: ExerciseState, record: CalibrationRecord, ex: Exercise) {
  const E = CONFIG.breaks.easeFactor
  const codes: [ReasonCode, string][] = []
  if (!isSuitableTest(record)) {
    const formBroke = record.technique === 'degraded' || !record.conditions.fullRom || !record.conditions.controlledTempo
    codes.push(['TEST_CONDITIONS_NO_INCREASE', ''])
    // непридатний тест нічого не доводить; порушена техніка — привід тимчасово полегшити
    const state: ExerciseState = {
      ...prev, successStreak: 0, topStreak: 0, rampFactor: formBroke ? Math.min(E, prev.rampFactor ?? 1) : prev.rampFactor,
      testPostponedUntil: addDays(record.date, CONFIG.monthly.postponeDays),
    }
    return { state, codes }
  }
  const key = loadKey(record.load)
  const comparable = comparableMaxes(data, ex.id, key)
  const last = comparable[comparable.length - 1]
  const before = comparable[comparable.length - 2]
  const decline = last ? last.value - record.value : 0
  const C2 = CONFIG.control
  const minAbs = ex.metric === 'seconds' ? C2.significantMinSeconds : C2.significantMinReps
  const significant = !!last && decline >= Math.max(minAbs, Math.ceil(last.value * C2.significantFraction))
  const repeated = decline > 0 && !!before && last.value < before.value
  const belowPlan = record.value < (prev.targets[0] ?? 0)
  const detail = last ? `максимум ${last.value} → ${record.value}` : `максимум ${record.value}`
  const state: ExerciseState = {
    ...prev, calibrationId: record.id, lastCalibrationDate: record.date, testPostponedUntil: null,
    recalibrationAdvised: false, provisional: false,
  }
  const ease = (code: ReasonCode) => {
    codes.push([code, detail])
    state.rampFactor = Math.min(E, prev.rampFactor ?? 1)
    state.successStreak = 0; state.topStreak = 0
    if (state.pendingTest?.reason === 'heavier') state.pendingTest = null
  }

  if (record.testType === 'return' && (belowPlan || decline > 0)) {
    // підтверджений спад після довгої перерви — перерахунок, але ніколи не вгору
    const calc = workingTargets(ex, record.value, 'monthly')
    state.targets = prev.targets.map((t, i) => Math.min(t, calc.targets[i] ?? t))
    state.successStreak = 0; state.topStreak = 0; state.rampFactor = null
    if (state.pendingTest?.reason === 'heavier') state.pendingTest = null
    codes.push(['RETURN_TEST_LOWERED', `${detail}; ціль ${fmt(state.targets)}`])
  } else if (belowPlan) ease('CONTROL_BELOW_PLAN')
  else if (!last) codes.push(['CONTROL_BASELINE', detail])
  else if (decline <= 0) codes.push(['CONTROL_CONFIRMED', detail])
  else if (significant || repeated || recentWorkSuccess(data, ex.id, key) === false) ease('CONTROL_DECLINE_EASE')
  else codes.push(['CONTROL_DIP_HOLD', detail])

  if (record.value < ex.range[0]) {
    const easier = stepLoad(ex, record.load, data.bands, 'lighter')
    if (easier) { state.pendingTest = { load: easier, reason: 'lighter' }; codes.push(['LIGHTER_SUGGESTED', '']) }
  }
  return { state, codes }
}

/**
 * Застосувати запис тесту: зберегти його та оновити стан вправи. Контрольний тест і (пере)калібрування
 * обробляються окремо. Важче навантаження приймається лише після придатного тесту з достатнім результатом.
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

  // Біль: ні перекалібрування, ні тест не обходять паузу та полегшене повернення.
  const usableNow = !!prev && !prev.needsRecalibration && isLoadAllowed(ex, prev.load) && isLoadAvailable(ex, prev.load, data.bands)
  if (prev && (prev.painHold || (prev.painReturn && usableNow))) {
    say('PAIN_CALIBRATION_BLOCKED')
    // результат лишається в історії, але не бере участі в порівняннях і рекордах
    return { ...done(prev), calibrations: [...data.calibrations, { ...record, excluded: 'blocked' }] }
  }

  const changesLoad = !!prev && loadKey(prev.load) !== loadKey(record.load)
  // перехід між двостороннім і одностороннім виконанням — нове калібрування, а не крок угору чи вниз
  const changesSides = !!prev && isUnilateral(ex.id, prev.load) !== isUnilateral(ex.id, record.load)
  const goingUp = changesLoad && !changesSides && (record.testType === 'heavier' || isHarder(ex, prev.load, record.load, data.bands))

  // Невдалий або непридатний тест важчого: програма лишається, повтор — не раніше ніж за кілька тижнів.
  if (prev && goingUp && (!suitable || calc.fit === 'too-hard')) {
    say(suitable ? 'HEAVIER_REJECTED' : 'HEAVIER_REJECTED_CONDITIONS', suitable ? `результат ${record.value}, потрібна ціль від ${ex.range[0]}` : '')
    // дату місячного тесту поточного навантаження не зсуваємо
    return done({ ...prev, pendingTest: null, topStreak: 0, heavierBlockedUntil: addDays(record.date, CONFIG.progression.heavierRetryDays) })
  }

  if (prev && !changesLoad && !prev.needsRecalibration && (record.testType === 'monthly' || record.testType === 'return')) {
    const out = controlTest(data, prev, record, ex)
    for (const [code, detail] of out.codes) say(code, detail)
    return done(out.state)
  }

  // Повторне калібрування того самого навантаження в непридатних умовах нічого не змінює.
  if (prev && !changesLoad && !prev.needsRecalibration && !suitable) {
    say('TEST_CONDITIONS_NO_INCREASE', `ціль ${fmt(prev.targets)}`)
    return done({ ...prev, successStreak: 0, topStreak: 0, testPostponedUntil: addDays(record.date, CONFIG.monthly.postponeDays) })
  }

  let targets = calc.targets
  // Свідоме перекалібрування того самого навантаження: не стрибати різко вгору від поточних цілей.
  if (prev && !changesLoad && !prev.needsRecalibration) {
    const cap = ex.metric === 'seconds' ? CONFIG.monthly.maxIncreaseSeconds : CONFIG.monthly.maxIncreaseReps
    targets = targets.map((t, i) => Math.min(t, (prev.targets[i] ?? t) + cap))
  }

  let code: ReasonCode = 'CALIBRATED'
  if (goingUp) code = 'HEAVIER_ACCEPTED'
  else if (changesLoad && !changesSides && prev.pendingTest?.reason === 'lighter') code = 'LIGHTER_ACCEPTED'
  say(code, `ціль ${fmt(targets)}`)
  if (!suitable) say('CALIBRATION_PROVISIONAL')

  let pendingTest: ExerciseState['pendingTest'] = null
  if (calc.fit === 'too-easy') {
    // щойно спустилися з важчого — не пропонуємо одразу повертатися
    const cameDown = changesLoad && !goingUp && !changesSides
    const next = suitable && !cameDown ? harderAfter(ex, record.load, data.bands, record.value) : null
    if (next) pendingTest = { load: next, reason: 'heavier' }
    say(next ? 'CALIBRATION_TOO_EASY' : suitable && !cameDown ? 'NO_HEAVIER_AVAILABLE' : 'TARGET_AT_TOP')
  } else if (calc.fit === 'too-hard') {
    say('CALIBRATION_TOO_HARD', `ціль нижча за ${ex.range[0]}`)
    const easier = stepLoad(ex, record.load, data.bands, 'lighter')
    if (easier) { pendingTest = { load: easier, reason: 'lighter' }; say('LIGHTER_SUGGESTED') }
  }
  // повернення після болю триває й на новому обладнанні
  const returning = !!prev?.painReturn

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
    pendingTest: returning ? null : pendingTest,
    testPostponedUntil: null,
    ...freshProgress(),
    painReturn: returning,
    rampFactor: returning ? CONFIG.pain.returnFactor : null,
    provisional: !suitable,
    // пауза перед важчим зберігається, доки перехід угору не відбувся
    heavierBlockedUntil: goingUp || changesSides ? null : prev?.heavierBlockedUntil ?? null,
  })
}
