import { useSyncExternalStore } from 'react'
import { EXERCISES, type BandId, type Exercise, type Group } from './data/exercises'

export interface MaxRecord { value: number; band: BandId; date: string }
export interface SetLog { id: string; exId: string; date: string; reps: number; band: BandId; effort: number }
export interface SessionLog { id: string; date: string; sec: number; sets: number; reps: number; plan: string }
export interface State {
  profile: { name: string; heightCm: number; weightKg: number }
  maxes: Record<string, MaxRecord>
  logs: SetLog[]
  sessions: SessionLog[]
}

// Стартові значення з розмови: віджимання max ~30
const initial: State = {
  profile: { name: 'Атлет', heightCm: 185, weightKg: 101 },
  maxes: { pushup: { value: 30, band: 'none', date: localDate() } },
  logs: [],
  sessions: [],
}

/** Локальна дата YYYY-MM-DD (не UTC, інакше після півночі запис потрапляє у «вчора»). */
function localDate(d = new Date()) {
  const p = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`
}
export const today = () => localDate()

const KEY = 'sport.v1'
function load(): State {
  try {
    const raw = localStorage.getItem(KEY)
    if (raw) return { ...initial, ...JSON.parse(raw) }
  } catch { /* ignore */ }
  return initial
}

let state: State = load()
const listeners = new Set<() => void>()

function set(next: State) {
  state = next
  try { localStorage.setItem(KEY, JSON.stringify(state)) } catch { /* ignore */ }
  listeners.forEach((l) => l())
}

export const useStore = () =>
  useSyncExternalStore((cb) => { listeners.add(cb); return () => listeners.delete(cb) }, () => state)

export const actions = {
  setMax(exId: string, value: number, band: BandId) {
    set({ ...state, maxes: { ...state.maxes, [exId]: { value, band, date: today() } } })
  },
  logSet(s: Omit<SetLog, 'id' | 'date'>) {
    set({ ...state, logs: [...state.logs, { ...s, id: crypto.randomUUID(), date: today() }] })
  },
  finishSession(s: Omit<SessionLog, 'id' | 'date'>) {
    set({ ...state, sessions: [...state.sessions, { ...s, id: crypto.randomUUID(), date: today() }] })
  },
  setProfile(p: Partial<State['profile']>) { set({ ...state, profile: { ...state.profile, ...p } }) },
  exportJson: () => JSON.stringify(state, null, 2),
  importJson(text: string) { set({ ...initial, ...JSON.parse(text) }) },
}

// ---- Програма ----
export interface DayPlan { id: string; label: string; short: string; groups: Group[] }
export const DAY_PLANS: DayPlan[] = [
  { id: 'push', label: 'Жим + Кор', short: 'Жим', groups: ['push', 'core'] },
  { id: 'pull', label: 'Тяга', short: 'Тяга', groups: ['pull'] },
  { id: 'legs', label: 'Ноги + Кор', short: 'Ноги', groups: ['legs', 'core'] },
]

/** Який із трьох днів сьогодні за ротацією (по локальній даті). */
export function todaysPlanIndex(date = new Date()) {
  const day = Math.floor(new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime() / 86400000)
  return day % DAY_PLANS.length
}

export interface PlanItem {
  ex: Exercise; sets: number; reps: number; band: BandId; restSec: number; pct: number
  /** немає тесту максимуму — стартова ціль приблизна, її можна змінити степером у ході тренування */
  untested: boolean
}

const DEFAULT_REPS = 10
const DEFAULT_SECONDS = 30

export function buildPlan(groups: Group[], maxes: State['maxes']): PlanItem[] {
  const pct = 0.7
  return EXERCISES.filter((e) => groups.includes(e.group)).map((ex) => {
    const m = maxes[ex.id]
    const seconds = ex.metric === 'seconds'
    return {
      ex, sets: 3, pct: Math.round(pct * 100), band: m?.band ?? (ex.band ? 'medium' : 'none'),
      reps: m ? Math.max(3, Math.round(m.value * pct)) : seconds ? DEFAULT_SECONDS : DEFAULT_REPS,
      restSec: seconds ? 45 : 90,
      untested: !m,
    }
  })
}

/** Приблизна тривалість: підходи × (≈40 с роботи + відпочинок) */
export const planMinutes = (plan: PlanItem[]) =>
  Math.max(1, Math.round(plan.reduce((a, p) => a + p.sets * (40 + p.restSec), 0) / 60))

/** Результат останнього підходу цієї вправи (підказка «минулого разу»). */
export function lastReps(logs: SetLog[], exId: string): number | null {
  for (let i = logs.length - 1; i >= 0; i--) if (logs[i].exId === exId) return logs[i].reps
  return null
}

/** Останні 7 днів (від старого до нового): чи було тренування. */
export function weekStrip(s: State) {
  const done = new Set([...s.sessions.map((x) => x.date), ...s.logs.map((x) => x.date)])
  return Array.from({ length: 7 }, (_, i) => {
    const d = new Date(); d.setDate(d.getDate() - (6 - i))
    return { date: localDate(d), label: d.toLocaleDateString('uk-UA', { weekday: 'short' }).slice(0, 2), done: done.has(localDate(d)), isToday: i === 6 }
  })
}

/** «24 листопада» з ISO-дати YYYY-MM-DD. */
export const fmtDate = (iso: string) => new Date(iso + 'T00:00').toLocaleDateString('uk-UA', { day: 'numeric', month: 'long' })
