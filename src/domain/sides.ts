/** Односторонні вправи: один підхід = обидві сторони, результат підходу — слабша сторона. Чисті функції. */
import type { AppData, Exercise, ExerciseId, Load, SetResult, Side, SideValues } from './types.ts'
import { getExercise } from './catalog.ts'
import { loadKey } from './load.ts'

export const setupOf = (ex: Exercise | undefined, load: Pick<Load, 'setupId'>) => ex?.setups.find((s) => s.id === load.setupId)

/** Односторонність — властивість способу виконання, тому інший `setupId` і окремі результати. */
export const isUnilateral = (id: ExerciseId, load: Pick<Load, 'setupId'>) => !!setupOf(getExercise(id), load)?.unilateral

export const otherSide = (s: Side): Side => (s === 'left' ? 'right' : 'left')

export const SIDE: Record<Side, { short: string; hand: string; handAcc: string; handIns: string }> = {
  left: { short: 'Л', hand: 'Ліва рука', handAcc: 'ліву руку', handIns: 'лівою' },
  right: { short: 'П', hand: 'Права рука', handAcc: 'праву руку', handIns: 'правою' },
}

/** Значення підходу: менша зі сторін. Без однієї сторони підхід не зараховується (0). */
export const sidesValue = (s: SideValues) => (s.left == null || s.right == null ? 0 : Math.min(s.left, s.right))

type Sided = Pick<SetResult, 'sides'>
/** Зараховується в прогрес і статистику: двосторонній підхід або обидві сторони виконані. */
export const isComplete = (s: Sided) => !s.sides || (s.sides.left != null && s.sides.right != null)
/** Хоч щось виконано (для історії та дати останнього тренування). */
export const isPerformed = (s: Sided) => !s.sides || s.sides.left != null || s.sides.right != null

// нерозривний пробіл: літера сторони не відривається від свого числа
export const fmtSides = (s: SideValues) => `${SIDE.left.short}\u00a0${s.left ?? '—'} · ${SIDE.right.short}\u00a0${s.right ?? '—'}`

/** Техніка, підказка й застереження: власні для способу, якщо вони є, інакше — вправи. */
export const guideFor = (ex: Exercise, load: Pick<Load, 'setupId'>) =>
  setupOf(ex, load)?.guide ?? { technique: ex.technique, cue: ex.cue, safety: ex.safety }

/**
 * З якої сторони починати: зі слабшої за найсвіжішим результатом, де сторони різнилися
 * (тест або повний підхід цим навантаженням). Якщо такого не було — з лівої.
 */
export function weakerSide(data: Pick<AppData, 'calibrations' | 'history'>, id: ExerciseId, load: Load): Side {
  const key = loadKey(load)
  let found: { at: number; side: Side } | null = null
  const see = (at: number, s: SideValues | undefined) => {
    if (s?.left == null || s.right == null || s.left === s.right || (found && at < found.at)) return
    found = { at, side: s.left < s.right ? 'left' : 'right' }
  }
  for (const c of data.calibrations) if (c.exerciseId === id && !c.excluded && loadKey(c.load) === key) see(Date.parse(c.at), c.sides)
  for (const h of data.history) for (const s of h.sets) if (s.exerciseId === id && loadKey(s.load) === key) see(s.completedAt, s.sides)
  return (found as { side: Side } | null)?.side ?? 'left'
}
