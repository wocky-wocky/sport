/**
 * Подвійна прогресія: спочатку повторення, потім опір. Детерміновано, без UI.
 * Відрізняє тимчасове полегшення (після перерви чи болю) від постійної зміни програми.
 * Цілі завжди незростаючі від першого підходу до останнього.
 */
import type { Band, Day, Decision, Difficulty, ExerciseFeedback, ExerciseState, ReasonCode, SetResult, WorkoutItem } from '../domain/types.ts'
import { CONFIG } from '../domain/config.ts'
import { getExercise } from '../domain/catalog.ts'
import { stepLoad } from '../domain/load.ts'
import { isComplete, isPerformed } from '../domain/sides.ts'
import { floorFor, makeDecision } from './calibration.ts'

const P = CONFIG.progression

/** Жоден наступний підхід не плануємо більшим за попередній. */
export const monotone = (targets: number[]) =>
  targets.reduce<number[]>((out, t) => [...out, out.length ? Math.min(t, out[out.length - 1]) : t], [])

/**
 * +крок рівно в один підхід: перший (найраніший) із найменших серед виконаних, ще не на межі.
 * 12/11/10 → 12/11/11 → 12/12/11 → 12/12/12 → 13/12/12.
 */
export function increaseOne(targets: number[], performed: number, step: number, hi: number): number[] | null {
  let idx = -1
  for (let i = 0; i < Math.min(performed, targets.length); i++) {
    if (targets[i] < hi && (idx < 0 || targets[i] < targets[idx])) idx = i
  }
  if (idx < 0) return null
  const next = [...targets]
  // не перескакуємо попередній підхід (важливо для кроку в секундах)
  next[idx] = Math.min(hi, next[idx] + step, idx ? next[idx - 1] : hi)
  return next[idx] === targets[idx] ? null : next
}

export interface ProgressInput {
  state: ExerciseState
  item: WorkoutItem
  /** Робочі підходи цієї вправи, зокрема з пропущеною стороною. */
  sets: SetResult[]
  feedback: ExerciseFeedback
  wellbeing: 'good' | 'tired' | null
  mode: 'full' | 'short'
  /** Тренування завершено достроково. */
  endedEarly?: boolean
  /** Загальна оцінка тренування — діє, лише якщо вправу не оцінено окремо. */
  rating?: Difficulty | null
  date: Day
  at: string
  workoutId: string
  bands: Band[]
}

/** Що саме виконано з вправи. */
export type Execution = 'skipped' | 'partial' | 'complete'
export const execution = (item: WorkoutItem, sets: SetResult[]): Execution =>
  !sets.length ? 'skipped' : sets.length < item.targets.length ? 'partial' : 'complete'

/**
 * Порядок пріоритетів: біль → техніка → повнота виконання → тимчасове полегшення → невдача →
 * оцінка (окрема вправи, далі загальна) → автоматична консервативна прогресія.
 */
export function progressExercise(input: ProgressInput): { state: ExerciseState; decisions: Decision[] } {
  const { state, item, sets: recorded, feedback, wellbeing, mode, date, at, workoutId, bands, endedEarly = false, rating = null } = input
  const ex = getExercise(state.exerciseId)
  // доказом є лише підходи з обома сторонами
  const sets = recorded.filter(isComplete)
  const sideMissing = sets.length < recorded.length
  const floor = floorFor(ex)
  const [lo, hi] = ex.range
  const decisions: Decision[] = []
  const next: ExerciseState = { ...state, targets: [...state.targets] }
  const say = (code: ReasonCode, detail = '') =>
    decisions.push(makeDecision({ id: workoutId, at, date, exerciseId: ex.id, workoutId }, code, detail))
  const end = () => ({ state: next, decisions })
  const change = (before: number[]) => `${before.join(' / ')} → ${next.targets.join(' / ')}`
  const stop = () => { next.successStreak = 0; next.topStreak = 0 }
  /** Постійне зниження: виконані підходи за фактом; решта — лише щоб зберегти порядок. */
  const reduceToActual = () => {
    next.targets = monotone(next.targets.map((t, i) => {
      const s = sets.find((x) => x.setIndex === i)
      return s ? Math.max(Math.min(t, floor), Math.min(t, s.value)) : t
    }))
  }
  const suggestLighter = () => {
    if (next.targets[0] >= lo) return
    const easier = stepLoad(ex, state.load, bands, 'lighter')
    if (easier) { next.pendingTest = { load: easier, reason: 'lighter' }; say('LIGHTER_SUGGESTED') }
  }

  const done = execution(item, sets)
  if (recorded.some(isPerformed)) next.lastPerformed = date

  if (feedback.pain) {
    stop()
    next.painHold = true; next.painReturn = false; next.pendingTest = null; next.rampFactor = null
    say('PAIN_HOLD'); return end()
  }
  if (done === 'skipped') { say(sideMissing ? 'SIDE_SKIPPED_HOLD' : feedback.skipped ? 'SKIPPED_HOLD' : 'NOT_ENOUGH_DATA'); return end() }

  const temporary = item.adjust < 1
  const degraded = feedback.technique === 'degraded'
  const difficulty = feedback.difficulty ?? rating ?? undefined
  const held = wellbeing === 'tired' || difficulty === 'hard'
  const met = sets.every((s) => s.value >= (s.target ?? 0))

  if (temporary) {
    stop()
    // старі докази для переходу на важче більше не актуальні
    if (next.pendingTest?.reason === 'heavier') next.pendingTest = null
    if (item.reasons.some((r) => r.code === 'RETURN_RECALIBRATE')) next.recalibrationAdvised = true
    next.rampFactor = item.adjust
  }

  // ── Неповна вправа не доводить нічого: ні готовності рости, ні потреби знижувати ──
  if (done === 'partial') {
    if (!met || degraded) next.successStreak = 0
    if (degraded) next.topStreak = 0
    say(degraded ? 'TECHNIQUE_HOLD' : temporary ? 'RETURN_HOLD' : sideMissing ? 'SIDE_SKIPPED_HOLD' : 'PARTIAL_HOLD'); return end()
  }

  // ── Тимчасово полегшене тренування (після перерви, болю чи слабкого тесту) ──
  if (temporary) {
    if (degraded) { say('TECHNIQUE_HOLD'); return end() }
    if (!met) {
      // скорочений план не підстава міняти постійні цілі
      if (mode === 'short') { say('RETURN_HOLD'); return end() }
      const before = [...next.targets]
      reduceToActual()
      next.failStreak = 0
      // після болю полегшення триває, доки тренування не вдасться
      next.rampFactor = state.painReturn ? item.adjust : null
      say('RETURN_FAILED_REDUCE', change(before))
      suggestLighter()
      return end()
    }
    if (held || endedEarly) { say('RETURN_HOLD'); return end() }
    next.failStreak = 0
    next.painReturn = false
    next.successes = state.successes + 1
    // після глибокого полегшення — ще одна проміжна сходинка
    const deep = item.reasons.some((r) => r.code === 'RETURN_RECALIBRATE')
    next.rampFactor = item.adjust < CONFIG.breaks.easeFactor && deep ? CONFIG.breaks.easeFactor : null
    say('RETURN_OK')
    if (next.recalibrationAdvised && next.rampFactor == null) say('RECALIBRATION_ADVISED')
    return end()
  }

  next.rampFactor = null

  if (degraded) {
    stop()
    next.techniqueStreak = state.techniqueStreak + 1
    if (next.techniqueStreak < 2) { say('TECHNIQUE_HOLD'); return end() }
    next.techniqueStreak = 0
    if (mode === 'short') { next.rampFactor = CONFIG.breaks.easeFactor; say('SHORT_EASE'); return end() }
    const before = [...next.targets]
    const step = ex.metric === 'seconds' ? P.secondsIncrement : P.repIncrement
    next.targets = monotone(next.targets.map((t, i) => (i < sets.length ? Math.max(Math.min(t, floor), t - step) : t)))
    say('TECHNIQUE_REDUCE', change(before))
    return end()
  }
  next.techniqueStreak = 0

  if (!met) {
    stop()
    next.failStreak = state.failStreak + 1
    if (next.failStreak < P.failStreakForReduce) { say('SINGLE_FAIL_HOLD'); return end() }
    next.failStreak = 0
    if (mode === 'short') { next.rampFactor = CONFIG.breaks.easeFactor; say('SHORT_EASE'); return end() }
    const before = [...next.targets]
    reduceToActual()
    next.restBonusSec = Math.min(P.restBonusMaxSec, state.restBonusSec + P.restBonusStepSec)
    say('REPEATED_FAIL_REDUCE', change(before))
    suggestLighter()
    return end()
  }

  // Скорочене тренування не рахується ні за прогрес, ні проти нього.
  if (wellbeing === 'tired') { stop(); next.failStreak = 0; say('FATIGUE_HOLD'); return end() }
  if (difficulty === 'hard') { stop(); next.failStreak = 0; say('HARD_HOLD'); return end() }
  if (mode === 'short') { say('SHORT_HOLD'); return end() }
  if (endedEarly) { say('PARTIAL_WORKOUT_HOLD'); return end() }
  next.failStreak = 0
  next.successes = state.successes + 1

  const fullVolume = !item.adaptation && sets.length >= ex.sets
  const atTop = sets.every((s) => s.value >= hi)
  if (atTop && fullVolume) {
    next.successStreak = 0
    next.topStreak = state.topStreak + 1
    if (next.topStreak < P.topStreakForHeavier) { say('TOP_REACHED_ONCE'); return end() }
    next.targets = next.targets.map(() => hi)
    if (state.heavierBlockedUntil && date < state.heavierBlockedUntil) {
      next.topStreak = P.topStreakForHeavier - 1
      say('HEAVIER_WAIT', `тест не раніше ${state.heavierBlockedUntil}`); return end()
    }
    next.topStreak = 0
    const heavier = stepLoad(ex, state.load, bands, 'heavier')
    if (heavier) { next.pendingTest = { load: heavier, reason: 'heavier' }; say('HEAVIER_SUGGESTED') }
    else say('NO_HEAVIER_AVAILABLE')
    return end()
  }
  if (!atTop) next.topStreak = 0

  const explicit = difficulty === 'easy' || difficulty === 'ok'
  const needed = explicit ? P.successesWithFeedback : P.successesWithoutFeedback
  next.successStreak = state.successStreak + 1
  if (next.successStreak < needed) { say('SUCCESS_WAIT'); return end() }
  const before = [...next.targets]
  const raised = increaseOne(next.targets, sets.length, ex.metric === 'seconds' ? P.secondsIncrement : P.repIncrement, hi)
  next.successStreak = 0
  if (!raised) { say('TARGET_AT_TOP'); return end() }
  next.targets = raised
  say('INCREASE_TARGET', change(before))
  return end()
}
