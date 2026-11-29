/** Які звукові сигнали дати при зміні стану. Пропущені (фонові) сигнали не накопичуються. */
import type { ActiveWorkout } from '../domain/types.ts'
import { CONFIG } from '../domain/config.ts'
import { remainingSec } from './machine.ts'

export type Cue = 'start' | 'warmupDone' | 'tick' | 'timedDone' | 'restDone' | 'nextExercise' | 'workoutDone'

export function cuesFor(prev: ActiveWorkout | null, next: ActiveWorkout | null, prevNow: number, now: number): Cue[] {
  if (!next) return []
  if (!prev || prev.id !== next.id) return ['start']
  // повернення з фону: стан оновлюється мовчки
  if (now - prevNow > CONFIG.timing.staleTickMs) return []
  const out: Cue[] = []
  if (next.phase === 'completed') return prev.phase === 'completed' ? [] : ['workoutDone']
  const added = next.results.length > prev.results.length ? next.results[next.results.length - 1] : null
  if (added?.source === 'timer') out.push('timedDone')
  if (prev.phase === 'warmup' && next.phase === 'preparation') out.push('warmupDone')
  if (prev.phase === 'rest' && (next.phase === 'activeSet' || next.phase === 'preparation')) out.push('restDone')
  if (next.phase === 'transition' && prev.phase !== 'transition' && prev.phase !== 'paused' && prev.phase !== 'interrupted') out.push('nextExercise')
  if (prev.phase === 'transition' && next.phase === 'preparation') out.push('restDone')
  // останні 3 секунди підготовки та відпочинку
  if (next.phase === prev.phase && (next.phase === 'preparation' || next.phase === 'rest' || next.phase === 'transition')) {
    const a = remainingSec(prev, prevNow)
    const b = remainingSec(next, now)
    if (b != null && a !== b && b >= 1 && b <= 3) out.push('tick')
  }
  return out
}
