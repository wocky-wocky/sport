/**
 * Стан активного тренування. Чистий reducer: час передається ззовні, залишок завжди
 * рахується з дедлайнів, а не з кількості тіків. `idle` — це відсутність активного тренування.
 */
import type { ActiveWorkout, ExerciseFeedback, ExerciseId, Phase, SetResult, WorkoutItem, WorkoutPlan } from '../domain/types.ts'
import { CONFIG } from '../domain/config.ts'
import { getExercise } from '../domain/catalog.ts'
import { loadKey } from '../domain/load.ts'

const T = CONFIG.timing

export type WorkoutEvent =
  | { type: 'TICK'; visible: boolean }
  | { type: 'HIDDEN' }
  | { type: 'CLOCK_SHIFT'; deltaMs: number }
  | { type: 'WARMUP_DONE' }
  | { type: 'READY' }
  | { type: 'COMPLETE_SET'; key: string; value: number }
  | { type: 'STOP_TIMED'; key: string }
  | { type: 'REDO_SET' }
  | { type: 'SKIP_REST'; key: string }
  | { type: 'ADJUST_REST'; deltaSec: number; remember: boolean }
  | { type: 'PAUSE' }
  | { type: 'RESUME' }
  | { type: 'INTERRUPT' }
  | { type: 'CONTINUE' }
  | { type: 'SKIP_EXERCISE'; exerciseId: ExerciseId; pain: boolean }
  | { type: 'REPLACE_ITEM'; replacement: WorkoutItem | null }
  | { type: 'FEEDBACK'; exerciseId: ExerciseId; patch: ExerciseFeedback }
  | { type: 'FINISH' }

export const currentItem = (w: ActiveWorkout) => w.plan.items[w.itemIndex]
export const setsIn = (i: WorkoutItem) => (i.kind === 'test' ? 1 : i.targets.length)
export const setKey = (w: ActiveWorkout) => `${w.id}:${w.itemIndex}:${w.setIndex}`
export const isTimed = (i: WorkoutItem) => getExercise(i.exerciseId).metric === 'seconds'
export const targetOf = (w: ActiveWorkout) => (currentItem(w).kind === 'test' ? null : currentItem(w).targets[w.setIndex])
export const plannedSets = (p: WorkoutPlan) => p.items.reduce((a, i) => a + setsIn(i), 0)
export const remainingSec = (w: ActiveWorkout, now: number) => {
  if (w.deadline == null) return null
  const at = (w.phase === 'paused' || w.phase === 'interrupted') && w.pausedAt != null ? w.pausedAt : now
  return Math.max(0, Math.ceil((w.deadline - at) / 1000))
}
export const elapsedSec = (w: ActiveWorkout, now: number) => Math.max(0, Math.floor((now - w.phaseAt) / 1000))

/** Чи треба змінити обладнання перед цією вправою (порівняно з попередньо виконаною). */
export function equipmentChange(w: ActiveWorkout, index = w.itemIndex) {
  const prev = [...w.results].reverse().find((r) => r.itemIndex !== index)
  const item = w.plan.items[index]
  return !prev || loadKey(prev.load) !== loadKey(item.load)
}

export function createWorkout(id: string, plan: WorkoutPlan, prepSec: number, now: number): ActiveWorkout {
  return {
    id, plan, prepSec, phase: 'warmup', itemIndex: 0, setIndex: 0, startedAt: now, finishedAt: null,
    phaseAt: now, deadline: plan.warmupSec > 0 ? now + plan.warmupSec * 1000 : null, timerSec: plan.warmupSec,
    pausedFrom: null, pausedAt: null, pausedMs: 0, lastTickAt: now, unverified: false, confirmValue: null,
    restOverrides: {}, results: [], feedback: {}, endedEarly: false,
  }
}

const enter = (w: ActiveWorkout, phase: Phase, now: number, sec: number | null = null): ActiveWorkout => ({
  ...w, phase, phaseAt: now, deadline: sec == null ? null : now + sec * 1000, timerSec: sec ?? 0,
  pausedFrom: null, pausedAt: null, unverified: false, confirmValue: null,
})

/** Підготовка: відлік, або очікування «Готовий» — перед кожною новою вправою (інше положення чи обладнання) і тестом. */
function prepare(w: ActiveWorkout, now: number, auto: boolean): ActiveWorkout {
  const confirm = !auto || w.setIndex === 0 || currentItem(w).kind === 'test'
  return enter(w, 'preparation', now, confirm ? null : w.prepSec)
}

function startSet(w: ActiveWorkout, now: number): ActiveWorkout {
  const item = currentItem(w)
  const sec = isTimed(item) && item.kind === 'work' ? item.targets[w.setIndex] : null
  return enter(w, 'activeSet', now, sec)
}

const complete = (w: ActiveWorkout, now: number): ActiveWorkout => ({
  ...enter(w, 'completed', now), finishedAt: now,
  pausedMs: w.pausedMs + (w.pausedAt == null ? 0 : Math.max(0, now - w.pausedAt)),
})

function record(w: ActiveWorkout, value: number, source: SetResult['source'], now: number): ActiveWorkout {
  const item = currentItem(w)
  const key = setKey(w)
  if (w.results.some((r) => r.key === key)) return w
  const result: SetResult = {
    key, exerciseId: item.exerciseId, itemIndex: w.itemIndex, setIndex: w.setIndex, kind: item.kind, load: item.load,
    metric: getExercise(item.exerciseId).metric, target: targetOf(w), value, restSec: null, completedAt: now, source,
  }
  const done = { ...w, results: [...w.results, result] }
  if (w.setIndex + 1 < setsIn(item)) {
    const rest = w.restOverrides[item.exerciseId] ?? item.restSec
    return enter({ ...done, setIndex: w.setIndex + 1 }, 'rest', now, rest)
  }
  if (w.itemIndex + 1 < w.plan.items.length) {
    const rest = Math.max(T.transitionMinSec, w.restOverrides[item.exerciseId] ?? item.restSec)
    return enter({ ...done, itemIndex: w.itemIndex + 1, setIndex: 0 }, 'transition', now, rest)
  }
  return complete(done, now)
}

function leaveRest(w: ActiveWorkout, now: number, auto: boolean): ActiveWorkout {
  const last = w.results[w.results.length - 1]
  const results = last && last.restSec == null
    ? [...w.results.slice(0, -1), { ...last, restSec: Math.max(0, Math.round((now - w.phaseAt) / 1000)) }]
    : w.results
  const next = { ...w, results }
  if (w.phase === 'rest' && !isTimed(currentItem(w))) return startSet(next, now)
  return prepare(next, now, auto)
}

function skipItem(w: ActiveWorkout, now: number): ActiveWorkout {
  if (w.itemIndex + 1 >= w.plan.items.length) return complete(w, now)
  const touched = w.results.some((r) => r.itemIndex === w.itemIndex)
  const next = { ...w, itemIndex: w.itemIndex + 1, setIndex: 0 }
  return touched ? enter(next, 'transition', now, T.transitionMinSec) : prepare(next, now, false)
}

function resume(w: ActiveWorkout, now: number): ActiveWorkout {
  const from = w.pausedFrom ?? 'preparation'
  const wasInterrupted = w.phase === 'interrupted'
  const gap = now - (w.pausedAt ?? now)
  const back: ActiveWorkout = {
    ...w, phase: from, pausedFrom: null, pausedAt: null, lastTickAt: now, pausedMs: w.pausedMs + Math.max(0, gap),
    phaseAt: w.phaseAt + gap, deadline: w.deadline == null ? null : w.deadline + gap,
  }
  // Перерваний підхід на час починається заново — паузу не можна зарахувати як виконання.
  if (from === 'activeSet' && isTimed(currentItem(w))) return prepare(back, now, !wasInterrupted)
  if (from === 'preparation' && wasInterrupted) return { ...back, deadline: null }
  return back
}

export function reduce(w: ActiveWorkout, e: WorkoutEvent, now: number): ActiveWorkout {
  if (w.phase === 'completed') {
    return e.type === 'FEEDBACK' ? { ...w, feedback: { ...w.feedback, [e.exerciseId]: { ...w.feedback[e.exerciseId], ...e.patch } } } : w
  }
  const halted = w.phase === 'paused' || w.phase === 'interrupted'
  switch (e.type) {
    case 'TICK': {
      const fresh = e.visible && now - w.lastTickAt <= T.staleTickMs
      let next: ActiveWorkout = { ...w, lastTickAt: now }
      if (halted) return next
      // застосунок був закритий надовго — це не час тренування
      if (now - w.lastTickAt > T.longGapMs) next.pausedMs += now - w.lastTickAt
      const timedSet = w.phase === 'activeSet' && isTimed(currentItem(w))
      if (timedSet && !fresh) next.unverified = true
      // годинник перевели назад: залишок не може перевищувати тривалість таймера
      if (next.deadline != null && next.deadline - now > next.timerSec * 1000) next.deadline = now + next.timerSec * 1000
      if (next.deadline == null || now < next.deadline) return next
      switch (next.phase) {
        case 'warmup': return prepare(next, now, false)
        case 'preparation': return fresh ? startSet(next, now) : { ...next, deadline: null }
        case 'rest':
        case 'transition': return leaveRest(next, now, fresh)
        case 'activeSet': {
          const target = targetOf(next)!
          // Минулий час — ще не виконана вправа: після фону результат підтверджує людина.
          if (next.unverified || !fresh) return { ...enter(next, 'setConfirmation', now), unverified: true, confirmValue: null }
          return record(next, target, 'timer', now)
        }
        default: return next
      }
    }
    case 'HIDDEN':
      return w.phase === 'activeSet' && isTimed(currentItem(w)) ? { ...w, unverified: true } : w
    case 'CLOCK_SHIFT': {
      const s = (v: number) => v + e.deltaMs
      return { ...w, startedAt: s(w.startedAt), phaseAt: s(w.phaseAt), lastTickAt: s(w.lastTickAt),
        deadline: w.deadline == null ? null : s(w.deadline), pausedAt: w.pausedAt == null ? null : s(w.pausedAt) }
    }
    case 'WARMUP_DONE':
      return w.phase === 'warmup' ? prepare({ ...w, lastTickAt: now }, now, false) : w
    case 'READY': {
      if (w.phase !== 'preparation') return w
      const live = { ...w, lastTickAt: now }
      // на час: спершу відлік, щоб встигнути прийняти позу; повторний тап — почати одразу
      if (isTimed(currentItem(w)) && w.deadline == null) return enter(live, 'preparation', now, w.prepSec)
      return startSet(live, now)
    }
    case 'COMPLETE_SET': {
      if (e.key !== setKey(w)) return w
      const item = currentItem(w)
      const manual = w.phase === 'activeSet' && !isTimed(item)
      if (!manual && w.phase !== 'setConfirmation') return w
      const value = Math.min(999, Math.max(0, Math.round(e.value)))
      if (item.kind === 'test' && value < 1) return w
      return record({ ...w, lastTickAt: now }, value, manual ? 'manual' : 'confirmed', now)
    }
    case 'STOP_TIMED': {
      if (e.key !== setKey(w) || w.phase !== 'activeSet' || !isTimed(currentItem(w))) return w
      const target = targetOf(w)
      // тест і підхід, перерваний фоном, вводяться тільки вручну; секундомір — лише довідка
      const held = target == null ? elapsedSec(w, now) : Math.min(target, elapsedSec(w, now))
      return { ...enter(w, 'setConfirmation', now), confirmValue: held, unverified: w.unverified }
    }
    case 'REDO_SET':
      return w.phase === 'setConfirmation' ? prepare({ ...w, lastTickAt: now }, now, false) : w
    case 'SKIP_REST':
      if (e.key !== setKey(w) || (w.phase !== 'rest' && w.phase !== 'transition')) return w
      return leaveRest({ ...w, lastTickAt: now }, now, true)
    case 'ADJUST_REST': {
      if ((w.phase !== 'rest' && w.phase !== 'transition') || w.deadline == null) return w
      const left = Math.max(5, (w.deadline - now) / 1000 + e.deltaSec)
      const timerSec = Math.max(5, w.timerSec + e.deltaSec, Math.ceil(left))
      const next = { ...w, deadline: now + left * 1000, timerSec }
      if (!e.remember || w.phase !== 'rest') return next
      const id = currentItem(w).exerciseId
      const base = w.restOverrides[id] ?? currentItem(w).restSec
      return { ...next, restOverrides: { ...w.restOverrides, [id]: Math.max(15, base + e.deltaSec) } }
    }
    case 'PAUSE':
      return halted ? w : { ...w, phase: 'paused', pausedFrom: w.phase, pausedAt: now }
    case 'INTERRUPT':
      if (w.phase === 'interrupted') return w
      return { ...w, phase: 'interrupted', pausedFrom: w.phase === 'paused' ? w.pausedFrom : w.phase, pausedAt: w.pausedAt ?? now }
    case 'RESUME':
      return w.phase === 'paused' ? resume(w, now) : w
    case 'CONTINUE':
      return w.phase === 'interrupted' ? resume(w, now) : w
    case 'SKIP_EXERCISE': {
      if (currentItem(w).exerciseId !== e.exerciseId || w.phase === 'warmup' || w.phase === 'interrupted') return w
      const done = w.results.some((r) => r.itemIndex === w.itemIndex)
      const patch: ExerciseFeedback = { ...(e.pain ? { pain: true } : {}), ...(done ? {} : { skipped: true }) }
      const next = { ...w, lastTickAt: now, feedback: { ...w.feedback, [e.exerciseId]: { ...w.feedback[e.exerciseId], ...patch } } }
      return skipItem(next, now)
    }
    case 'REPLACE_ITEM': {
      if (w.phase !== 'preparation' || w.setIndex !== 0 || currentItem(w).kind !== 'test') return w
      const items = [...w.plan.items]
      if (e.replacement) items[w.itemIndex] = e.replacement
      else items.splice(w.itemIndex, 1)
      const next = { ...w, plan: { ...w.plan, items } }
      return w.itemIndex >= items.length ? complete(next, now) : prepare(next, now, false)
    }
    case 'FEEDBACK':
      return { ...w, feedback: { ...w.feedback, [e.exerciseId]: { ...w.feedback[e.exerciseId], ...e.patch } } }
    case 'FINISH':
      return complete({ ...w, endedEarly: true }, now)
  }
}
