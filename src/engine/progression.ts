/**
 * Подвійна прогресія: спочатку повторення, потім опір. Детерміновано, без UI.
 * Відрізняє тимчасове полегшення (після перерви чи болю) від постійної зміни програми.
 * Цілі завжди незростаючі від першого підходу до останнього.
 */
import type { Band, Day, Decision, ExerciseFeedback, ExerciseState, ReasonCode, SetResult, WorkoutItem } from '../domain/types.ts'
import { CONFIG } from '../domain/config.ts'
import { getExercise } from '../domain/catalog.ts'
import { stepLoad } from '../domain/load.ts'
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
  /** Робочі підходи цієї вправи. */
  sets: SetResult[]
  feedback: ExerciseFeedback
  wellbeing: 'good' | 'tired' | null
  mode: 'full' | 'short'
  date: Day
  at: string
  workoutId: string
  bands: Band[]
}

export function progressExercise(input: ProgressInput): { state: ExerciseState; decisions: Decision[] } {
  const { state, item, sets, feedback, wellbeing, mode, date, at, workoutId, bands } = input
  const ex = getExercise(state.exerciseId)
  const floor = floorFor(ex)
  const [lo, hi] = ex.range
  const planned = item.targets.length
  const decisions: Decision[] = []
  const next: ExerciseState = { ...state, targets: [...state.targets] }
  const say = (code: ReasonCode, detail = '') =>
    decisions.push(makeDecision({ id: workoutId, at, date, exerciseId: ex.id, workoutId }, code, detail))
  const end = () => ({ state: next, decisions })
  const change = (before: number[]) => `${before.join(' / ')} → ${next.targets.join(' / ')}`
  const stop = () => { next.successStreak = 0; next.topStreak = 0 }
  /** Постійне зниження: лише виконані підходи за фактом; решта — тільки щоб зберегти порядок. */
  const reduceToActual = () => {
    next.targets = monotone(next.targets.map((t, i) => {
      const s = sets.find((x) => x.setIndex === i)
      return s ? Math.max(Math.min(t, floor), Math.min(t, s.value)) : t
    }))
  }

  if (sets.length) next.lastPerformed = date

  if (feedback.pain) {
    stop()
    next.painHold = true; next.pendingTest = null; next.rampFactor = null
    say('PAIN_HOLD'); return end()
  }
  if (!sets.length) { say(feedback.skipped ? 'SKIPPED_HOLD' : 'NOT_ENOUGH_DATA'); return end() }

  const met = sets.every((s) => s.value >= (s.target ?? 0))
  const allDone = sets.length >= planned
  const held = wellbeing === 'tired' || feedback.difficulty === 'hard'
  const degraded = feedback.technique === 'degraded'

  // ── Тимчасово полегшене тренування (після перерви чи болю) ──
  if (item.adjust < 1) {
    stop()
    // старі докази для переходу на важче більше не актуальні
    if (next.pendingTest?.reason === 'heavier') next.pendingTest = null
    const deep = item.reasons.some((r) => r.code === 'RETURN_RECALIBRATE')
    if (deep) next.recalibrationAdvised = true
    if (degraded) { next.rampFactor = item.adjust; say('TECHNIQUE_HOLD'); return end() }
    if (!met) {
      const before = [...next.targets]
      reduceToActual()
      next.rampFactor = null; next.failStreak = 0
      say('RETURN_FAILED_REDUCE', change(before))
      if (next.targets[0] < lo) {
        const easier = stepLoad(ex, state.load, bands, 'lighter')
        if (easier) { next.pendingTest = { load: easier, reason: 'lighter' }; say('LIGHTER_SUGGESTED') }
      }
      return end()
    }
    if (!allDone || held) { next.rampFactor = item.adjust; say('RETURN_HOLD'); return end() }
    next.failStreak = 0
    next.successes = state.successes + 1
    // після глибокого полегшення — ще одна проміжна сходинка
    next.rampFactor = item.adjust < CONFIG.breaks.easeFactor && deep ? CONFIG.breaks.easeFactor : null
    say('RETURN_OK')
    if (next.recalibrationAdvised && next.rampFactor == null) say('RECALIBRATION_ADVISED')
    return end()
  }

  next.rampFactor = null

  if (degraded) {
    stop()
    next.techniqueStreak = state.techniqueStreak + 1
    if (next.techniqueStreak >= 2) {
      const before = [...next.targets]
      const step = ex.metric === 'seconds' ? P.secondsIncrement : P.repIncrement
      next.targets = monotone(next.targets.map((t, i) => (i < sets.length ? Math.max(Math.min(t, floor), t - step) : t)))
      next.techniqueStreak = 0
      say('TECHNIQUE_REDUCE', change(before))
    } else say('TECHNIQUE_HOLD')
    return end()
  }
  next.techniqueStreak = 0

  if (!met) {
    stop()
    next.failStreak = state.failStreak + 1
    if (next.failStreak < P.failStreakForReduce) { say('SINGLE_FAIL_HOLD'); return end() }
    const before = [...next.targets]
    reduceToActual()
    next.restBonusSec = Math.min(P.restBonusMaxSec, state.restBonusSec + P.restBonusStepSec)
    next.failStreak = 0
    say('REPEATED_FAIL_REDUCE', change(before))
    if (next.targets[0] < lo) {
      const easier = stepLoad(ex, state.load, bands, 'lighter')
      if (easier) { next.pendingTest = { load: easier, reason: 'lighter' }; say('LIGHTER_SUGGESTED') }
    }
    return end()
  }

  // Неповні дані нічого не змінюють — ні вгору, ні вниз.
  if (!allDone) { say('NOT_ENOUGH_DATA'); return end() }
  next.failStreak = 0
  if (wellbeing === 'tired') { stop(); say('FATIGUE_HOLD'); return end() }
  if (feedback.difficulty === 'hard') { stop(); say('HARD_HOLD'); return end() }
  // Скорочене тренування не рахується ні за прогрес, ні проти нього.
  if (mode === 'short') { say('SHORT_HOLD'); return end() }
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

  const explicit = feedback.difficulty === 'easy' || feedback.difficulty === 'ok'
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

