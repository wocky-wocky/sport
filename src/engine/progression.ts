/** Подвійна прогресія: спочатку повторення, потім опір. Детерміновано, без UI. */
import type { Band, Day, Decision, ExerciseFeedback, ExerciseState, ReasonCode, SetResult, WorkoutItem } from '../domain/types.ts'
import { CONFIG } from '../domain/config.ts'
import { getExercise } from '../domain/catalog.ts'
import { stepLoad } from '../domain/load.ts'
import { floorFor, makeDecision } from './calibration.ts'

const P = CONFIG.progression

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
  const say = (code: ReasonCode, detail = '') =>
    decisions.push(makeDecision({ id: workoutId, at, date, exerciseId: ex.id, workoutId }, code, detail))
  const next: ExerciseState = { ...state, targets: [...state.targets] }
  if (sets.length) next.lastPerformed = date
  // Полегшений режим після перерви стає новою відправною точкою.
  if (item.adjust < 1 && sets.length) next.targets = next.targets.map((t) => Math.max(Math.min(t, floor), Math.floor(t * item.adjust)))
  const result = (detail = '') => {
    if (detail) decisions[decisions.length - 1].detail = detail
    return { state: next, decisions }
  }
  const change = (before: number[]) => `${before.join(' / ')} → ${next.targets.join(' / ')}`

  if (feedback.pain) {
    const before = [...next.targets]
    // повторне повідомлення про біль не зменшує ціль безкінечно нижче мінімуму
    next.targets = next.targets.map((t) => Math.max(Math.min(t, floor), Math.floor(t * P.painFactor)))
    next.painHold = true; next.topStreak = 0; next.pendingTest = null
    say('PAIN_HOLD')
    return result(change(before))
  }
  if (!sets.length) { say(feedback.skipped ? 'SKIPPED_HOLD' : 'NOT_ENOUGH_DATA'); return result() }

  const met = sets.every((s) => s.value >= (s.target ?? 0))
  const allDone = sets.length >= planned

  if (feedback.technique === 'degraded') {
    next.topStreak = 0
    next.techniqueStreak = state.techniqueStreak + 1
    if (next.techniqueStreak >= 2) {
      const before = [...next.targets]
      next.targets = next.targets.map((t) => Math.max(Math.min(t, floor), t - (ex.metric === 'seconds' ? P.secondsIncrement : P.repIncrement)))
      next.techniqueStreak = 0
      say('TECHNIQUE_REDUCE')
      return result(change(before))
    }
    say('TECHNIQUE_HOLD'); return result()
  }
  next.techniqueStreak = 0

  if (!met) {
    next.failStreak = state.failStreak + 1
    next.topStreak = 0
    if (next.failStreak < P.failStreakForReduce) { say('SINGLE_FAIL_HOLD'); return result() }
    const before = [...next.targets]
    next.targets = next.targets.map((t, i) => {
      const s = sets.find((x) => x.setIndex === i)
      return s ? Math.max(Math.min(t, floor), Math.min(t, s.value)) : t
    })
    // непідтверджені підходи не повинні лишатися вищими за попередні
    next.targets.forEach((t, i) => { if (i && t > next.targets[i - 1]) next.targets[i] = next.targets[i - 1] })
    next.restBonusSec = Math.min(P.restBonusMaxSec, state.restBonusSec + P.restBonusStepSec)
    next.failStreak = 0
    say('REPEATED_FAIL_REDUCE', change(before))
    if (next.targets[0] < lo) {
      const easier = stepLoad(ex, state.load, bands, 'lighter')
      if (easier) { next.pendingTest = { load: easier, reason: 'lighter' }; say('LIGHTER_SUGGESTED') }
    }
    return { state: next, decisions }
  }

  if (!allDone) { say('NOT_ENOUGH_DATA'); return result() }

  next.failStreak = 0
  next.successes = state.successes + 1
  next.painHold = false
  if (wellbeing === 'tired') { next.topStreak = 0; say('FATIGUE_HOLD'); return result() }
  if (feedback.difficulty === 'hard') { next.topStreak = 0; say('HARD_HOLD'); return result() }

  const fullVolume = mode === 'full' && !item.adaptation && item.adjust === 1 && sets.length >= ex.sets
  const atTop = sets.every((s) => s.value >= hi)
  if (atTop && fullVolume) {
    next.topStreak = state.topStreak + 1
    next.targets = next.targets.map(() => hi)
    if (next.topStreak < P.topStreakForHeavier) { say('TOP_REACHED_ONCE'); return result() }
    const heavier = stepLoad(ex, state.load, bands, 'heavier')
    next.topStreak = 0
    if (heavier) { next.pendingTest = { load: heavier, reason: 'heavier' }; say('HEAVIER_SUGGESTED') }
    else say('NO_HEAVIER_AVAILABLE')
    return result()
  }
  // Скорочене чи адаптаційне тренування не обнуляє накопичений прогрес на верхній межі.
  if (!atTop) next.topStreak = 0

  // Одне додаткове повторення (чи крок секунд) на вправу — у найслабший із виконаних підходів.
  const step = ex.metric === 'seconds' ? P.secondsIncrement : P.repIncrement
  const before = [...next.targets]
  let idx = -1
  for (let i = 0; i < Math.min(sets.length, next.targets.length); i++) {
    if (next.targets[i] < hi && (idx < 0 || next.targets[i] <= next.targets[idx])) idx = i
  }
  if (idx < 0) { say('TARGET_AT_TOP'); return result() }
  next.targets[idx] = Math.min(hi, next.targets[idx] + step)
  // підходи поза скороченим планом не лишаються попереду виконаних
  for (let i = sets.length; i < next.targets.length; i++) next.targets[i] = Math.min(next.targets[i], next.targets[i - 1])
  say('INCREASE_TARGET', change(before))
  return { state: next, decisions }
}
