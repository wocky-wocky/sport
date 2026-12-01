/** Які звукові сигнали дати при зміні стану. Пропущені (фонові) сигнали не накопичуються. */
import type { ActiveWorkout } from '../domain/types.ts'
import { CONFIG } from '../domain/config.ts'
import { isTimed, remainingSec } from './machine.ts'

export type Cue = 'start' | 'warmupDone' | 'tick' | 'holdStart' | 'timedDone' | 'restDone' | 'nextExercise' | 'workoutDone'

export function cuesFor(prev: ActiveWorkout | null, next: ActiveWorkout | null, prevNow: number, now: number): Cue[] {
  if (!next) return []
  if (!prev || prev.id !== next.id) return ['start']
  // повернення з фону: стан оновлюється мовчки
  if (now - prevNow > CONFIG.timing.staleTickMs) return []
  const out: Cue[] = []
  if (next.phase === 'completed') return prev.phase === 'completed' ? [] : ['workoutDone']
  const added = next.results.length > prev.results.length ? next.results[next.results.length - 1] : null
  // планка: сигнал на старті та в кінці (за таймером чи кнопкою)
  const timed = (w: ActiveWorkout) => { const i = w.plan.items[w.itemIndex]; return !!i && isTimed(i) }
  if (prev.phase === 'preparation' && next.phase === 'activeSet' && timed(next)) out.push('holdStart')
  if (added?.source === 'timer' || (prev.phase === 'activeSet' && next.phase === 'setConfirmation' && !next.unverified)) out.push('timedDone')
  if (prev.phase === 'warmup' && next.phase === 'preparation') out.push('warmupDone')
  if (prev.phase === 'rest' && (next.phase === 'activeSet' || next.phase === 'preparation')) out.push('restDone')
  if (next.phase === 'transition' && prev.phase !== 'transition' && prev.phase !== 'paused' && prev.phase !== 'interrupted') out.push('nextExercise')
  if (prev.phase === 'transition' && next.phase === 'preparation') out.push('restDone')
  if (prev.phase === 'sideSwitch' && next.phase === 'activeSet') out.push('restDone')
  // останні 3 секунди підготовки, зміни сторони та відпочинку
  if (next.phase === prev.phase && (next.phase === 'preparation' || next.phase === 'sideSwitch' || next.phase === 'rest' || next.phase === 'transition')) {
    const a = remainingSec(prev, prevNow)
    const b = remainingSec(next, now)
    if (b != null && a !== b && b >= 1 && b <= 3) out.push('tick')
  }
  return out
}
