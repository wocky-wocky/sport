/**
 * Графік: заплановані дні тижня + адаптація. Послідовність верх/низ не губиться,
 * пропуски не накопичуються в борг, двох тренувань на день не буває.
 */
import { isComplete } from '../domain/sides.ts'
import type { AppData, Day, DayType, HistoryEntry } from '../domain/types.ts'
import { CONFIG } from '../domain/config.ts'
import { addDays, daysBetween, weekStart, weekday } from '../domain/dates.ts'

const S = CONFIG.schedule

type Done = { date: Day; type: DayType; advances: boolean }

export const programWorkouts = (history: HistoryEntry[]): Done[] =>
  history.filter((h): h is HistoryEntry & { type: DayType } => h.type !== 'legacy')
    // менше половини запланованого — тип тренування повторюється
    .map((h) => ({ date: h.date, type: h.type, advances: h.sets.filter(isComplete).length * 2 >= h.plannedSets }))
    .sort((a, b) => a.date.localeCompare(b.date))

export function nextType(done: Done[]): DayType {
  const last = [...done].reverse().find((d) => d.advances)
  return !last ? 'upper' : last.type === 'upper' ? 'lower' : 'upper'
}

function missedRecently(done: Done[], days: number[], today: Day) {
  const start = done[0]?.date
  if (!start) return false
  for (let i = 1; i <= S.carryOverDays; i++) {
    const d = addDays(today, -i)
    if (done.some((w) => w.date === d)) return false // пропуски до цього тренування вже закриті
    if (d > start && days.includes(weekday(d))) return true
  }
  return false
}

type Eligibility = 'scheduled' | 'carry-over' | null

function eligibility(done: Done[], days: number[], d: Day, allowCarry: boolean): Eligibility {
  if (done.some((w) => w.date === d)) return null
  const on = (n: number) => done.some((w) => w.date === addDays(d, -n))
  if (Array.from({ length: S.maxConsecutiveDays }, (_, i) => on(i + 1)).every(Boolean)) return null
  if (done.filter((w) => { const gap = daysBetween(w.date, d); return gap > 0 && gap < 7 }).length >= S.maxPerWeek) return null
  if (days.includes(weekday(d))) return 'scheduled'
  return allowCarry && missedRecently(done, days, d) ? 'carry-over' : null
}

export interface NextWorkout {
  date: Day
  type: DayType
  kind: 'scheduled' | 'carry-over'
  todayStatus: 'train' | 'done' | 'rest'
}

export function nextWorkout(data: AppData, today: Day): NextWorkout {
  const done = programWorkouts(data.history)
  const days = data.settings.trainingDays.length ? data.settings.trainingDays : [...S.trainingDays]
  const type = nextType(done)
  const doneToday = done.some((w) => w.date === today)
  for (let i = 0; i <= 14; i++) {
    const date = addDays(today, i)
    // перенесення пропущеного — лише на сьогодні, майбутнє йде за графіком
    const kind = eligibility(done, days, date, i === 0)
    if (kind) return { date, type, kind, todayStatus: doneToday ? 'done' : i === 0 ? 'train' : 'rest' }
  }
  return { date: addDays(today, 1), type, kind: 'scheduled', todayStatus: doneToday ? 'done' : 'rest' }
}

export interface WeekDay {
  date: Day
  status: 'done' | 'missed' | 'planned' | 'rest'
  type: DayType | null
  isToday: boolean
}

export function weekView(data: AppData, today: Day): WeekDay[] {
  const real = programWorkouts(data.history)
  const days = data.settings.trainingDays.length ? data.settings.trainingDays : [...S.trainingDays]
  const virtual = [...real]
  const start = real[0]?.date
  return Array.from({ length: 7 }, (_, i): WeekDay => {
    const date = addDays(weekStart(today), i)
    const isToday = date === today
    const did = real.filter((w) => w.date === date).pop()
    if (did) return { date, status: 'done', type: did.type, isToday }
    if (date < today) {
      const missed = !!start && date > start && days.includes(weekday(date))
      return { date, status: missed ? 'missed' : 'rest', type: null, isToday }
    }
    if (!eligibility(virtual, days, date, isToday)) return { date, status: 'rest', type: null, isToday }
    const type = nextType(virtual)
    virtual.push({ date, type, advances: true })
    return { date, status: 'planned', type, isToday }
  })
}
