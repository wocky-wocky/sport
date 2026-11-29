/** Єдиний диспетчер активного тренування: reducer + збереження + сигнали + автозавершення. */
import { useEffect, useState } from 'react'
import type { ActiveWorkout, DayType } from '../domain/types.ts'
import { CONFIG } from '../domain/config.ts'
import { toDay } from '../domain/dates.ts'
import { buildPlan, postponeTest } from '../engine/planner.ts'
import { createWorkout, currentItem, reduce, type WorkoutEvent } from '../workout/machine.ts'
import { cuesFor } from '../workout/cues.ts'
import { finalizeWorkout } from '../workout/finalize.ts'
import { playCue, unlockAudio } from '../services/audio.ts'
import { uid } from '../services/uid.ts'
import { repo, update } from './store.ts'

/** Час останнього тіку тримаємо в пам'яті, щоб не писати в базу щосекунди. */
let volatile: { id: string; at: number } | null = null

const lastTick = (w: ActiveWorkout) => (volatile?.id === w.id ? volatile.at : w.lastTickAt)

export function dispatch(event: WorkoutEvent, now = Date.now()) {
  const stored = repo.data.active
  if (!stored) return
  const prevAt = lastTick(stored)
  const prev = { ...stored, lastTickAt: prevAt }
  const next = reduce(prev, event, now)
  volatile = { id: next.id, at: next.lastTickAt }
  if (next === prev) return
  const changed = (Object.keys(next) as (keyof ActiveWorkout)[]).some((k) => k !== 'lastTickAt' && next[k] !== prev[k])
  if (!changed) return
  const settings = repo.data.settings
  for (const cue of cuesFor(prev, next, prevAt, now)) playCue(cue, settings)
  update((d) => {
    const withActive = { ...d, active: next }
    return next.phase === 'completed' ? finalizeWorkout(withActive) : withActive
  })
}

export function startWorkout(type: DayType, mode: 'full' | 'short') {
  const data = repo.data
  if (data.active) return false
  const now = Date.now()
  const plan = buildPlan(data, type, mode, toDay(now))
  if (!plan.items.length) return false
  unlockAudio()
  const w = createWorkout(uid(), plan, data.settings.prepSec, now)
  volatile = { id: w.id, at: now }
  update((d) => ({ ...d, active: w }))
  for (const cue of cuesFor(null, w, now, now)) playCue(cue, data.settings)
  return true
}

export function postponeCurrentTest() {
  const w = repo.data.active
  if (!w || currentItem(w).kind !== 'test') return
  const { data, replacement } = postponeTest(repo.data, currentItem(w), w.plan.mode, toDay())
  update(() => data)
  dispatch({ type: 'REPLACE_ITEM', replacement })
}

export function discardWorkout() {
  volatile = null
  update((d) => ({ ...d, active: null }))
}

/** Позначити тренування перерваним, коли користувач не на його екрані. */
export function interruptIfRunning() {
  const w = repo.data.active
  if (w && w.phase !== 'interrupted' && w.phase !== 'completed') dispatch({ type: 'INTERRUPT' }, lastTick(w))
}

/** Цикл таймера: працює лише на екрані тренування. Повертає «зараз» для малювання. */
export function useWorkoutClock(running: boolean) {
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    if (!running) return
    let base = { date: Date.now(), perf: performance.now() }
    const tick = () => {
      const date = Date.now(), perf = performance.now()
      const dd = date - base.date, dp = perf - base.perf
      // стрибок системного годинника під час безперервної роботи
      if (!document.hidden && dp < 1500 && Math.abs(dd - dp) > CONFIG.timing.clockJumpMs) dispatch({ type: 'CLOCK_SHIFT', deltaMs: dd - dp }, date)
      base = { date, perf }
      dispatch({ type: 'TICK', visible: !document.hidden }, date)
      setNow(date)
    }
    const vis = () => {
      if (document.hidden) dispatch({ type: 'HIDDEN' })
      else { base = { date: Date.now(), perf: performance.now() }; tick() }
    }
    tick()
    const id = setInterval(tick, 250)
    document.addEventListener('visibilitychange', vis)
    return () => { clearInterval(id); document.removeEventListener('visibilitychange', vis) }
  }, [running])
  return now
}
