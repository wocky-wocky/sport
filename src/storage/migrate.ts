/**
 * Міграції. v2 → v3: нові поля адаптивного стану та стану резинки; v3 → v4; v4 → v5.
 * Міграція з першої версії (localStorage `sport.v1`). Старі дані не видаляються.
 * Старі максимуми не мають конкретної резинки, тому НЕ стають калібруванням.
 */
import type { AppData, Day, HistoryEntry, SetResult } from '../domain/types.ts'
import { emptyData } from './schema.ts'

export const V1_KEY = 'sport.v1'

interface V1 {
  profile?: { name?: string; heightCm?: number; weightKg?: number }
  maxes?: Record<string, { value?: number; band?: string; date?: string }>
  logs?: { id?: string; exId?: string; date?: string; reps?: number; band?: string }[]
  sessions?: { id?: string; date?: string; sec?: number; sets?: number }[]
}

export const isV1 = (raw: unknown): raw is V1 =>
  typeof raw === 'object' && raw !== null && !('schemaVersion' in raw) && ('maxes' in raw || 'logs' in raw || 'sessions' in raw)

const isDay = (v: unknown): v is Day => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v)
const n = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : 0)

export function migrateV1(raw: unknown, now = new Date()): AppData {
  if (!isV1(raw)) throw new Error('Це не дані першої версії')
  const data = emptyData(now)
  const logs = Array.isArray(raw.logs) ? raw.logs.filter((l) => l && isDay(l.date) && typeof l.exId === 'string') : []
  const sessions = Array.isArray(raw.sessions) ? raw.sessions.filter((s) => s && isDay(s.date)) : []
  const dates = [...new Set([...logs.map((l) => l.date!), ...sessions.map((s) => s.date!)])].sort()
  const history: HistoryEntry[] = dates.map((date) => {
    const sets = logs.filter((l) => l.date === date).map((l, i): SetResult => ({
      key: `legacy:${date}:${l.id ?? i}:${i}`, exerciseId: l.exId as SetResult['exerciseId'], itemIndex: 0, setIndex: i, kind: 'work',
      load: { variantId: 'legacy', bandId: l.band && l.band !== 'none' ? `legacy-${l.band}` : null, setupId: 'none' },
      metric: l.exId === 'plank' ? 'seconds' : 'reps', target: null, value: n(l.reps), restSec: null,
      completedAt: Date.parse(`${date}T12:00:00`), source: 'manual',
    }))
    return {
      id: `legacy:${date}`, type: 'legacy', mode: 'full', date, startedAt: Date.parse(`${date}T12:00:00`),
      durationSec: sessions.filter((s) => s.date === date).reduce((a, s) => a + n(s.sec), 0),
      status: 'completed', plannedSets: sets.length, items: [], sets, feedback: {}, wellbeing: null, rating: null, endedEarly: false, statesBefore: {}, statesAfter: {},
    }
  })
  const maxes = Object.entries(raw.maxes ?? {}).flatMap(([exerciseId, m]) =>
    m && typeof m.value === 'number' && isDay(m.date) ? [{ exerciseId, value: m.value, band: m.band ?? 'none', date: m.date }] : [])
  return { ...data, history, legacy: { profile: raw.profile ?? null, maxes } }
}

type Loose = Record<string, unknown>
const isLoose = (v: unknown): v is Loose => typeof v === 'object' && v !== null && !Array.isArray(v)
const mapValues = (v: unknown, f: (x: Loose) => Loose) =>
  isLoose(v) ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, isLoose(x) ? f(x) : x])) : v

const stateV3 = (s: Loose): Loose => ({
  ...s,
  // стара прогресія могла лишити незростаючий порядок порушеним
  targets: Array.isArray(s.targets) ? [...s.targets].sort((a, b) => Number(b) - Number(a)) : s.targets,
  successStreak: 0, rampFactor: null, heavierBlockedUntil: null, recalibrationAdvised: false, needsRecalibration: false,
})

export const isV2 = (raw: unknown): raw is Loose => isLoose(raw) && raw.schemaVersion === 2

/** Перетворює документ v2 на v3; перевірку виконує validateData після цього. */
export function migrateV2(raw: Loose): Loose {
  return {
    ...raw,
    schemaVersion: 3,
    bands: Array.isArray(raw.bands) ? raw.bands.map((b) => (isLoose(b) ? { ...b, condition: 'unknown' } : b)) : raw.bands,
    exercises: mapValues(raw.exercises, stateV3),
    history: Array.isArray(raw.history)
      ? raw.history.map((h) => (isLoose(h) ? { ...h, statesBefore: mapValues(h.statesBefore, stateV3), statesAfter: mapValues(h.statesAfter, stateV3) } : h))
      : raw.history,
  }
}

export const isV3 = (raw: unknown): raw is Loose => isLoose(raw) && raw.schemaVersion === 3

/** v3 → v4: повернення після болю, «попереднє» калібрування, дострокове завершення, загальна оцінка. */
export function migrateV3(raw: Loose): Loose {
  const records = new Map((Array.isArray(raw.calibrations) ? raw.calibrations : []).filter(isLoose).map((c) => [c.id, c]))
  const lastPain = new Map<unknown, unknown>()
  for (const d of (Array.isArray(raw.decisions) ? raw.decisions : []).filter(isLoose)) {
    if (d.code === 'PAIN_HOLD' || d.code === 'PAIN_RESUMED') lastPain.set(d.exerciseId, d.code)
  }
  const stateV4 = (s: Loose): Loose => {
    const c = records.get(s.calibrationId)
    const suitable = !c || (c.technique === 'good' && isLoose(c.conditions) && c.conditions.fullRom === true && c.conditions.controlledTempo === true && c.conditions.rested === true)
    // повернення після болю ще триває, якщо діє тимчасовий множник
    return { ...s, painReturn: !s.painHold && s.rampFactor != null && lastPain.get(s.exerciseId) === 'PAIN_RESUMED', provisional: !suitable }
  }
  return {
    ...raw,
    schemaVersion: 4,
    exercises: mapValues(raw.exercises, stateV4),
    history: Array.isArray(raw.history)
      ? raw.history.map((h) => (isLoose(h) ? { ...h, rating: null, endedEarly: false, statesBefore: mapValues(h.statesBefore, stateV4), statesAfter: mapValues(h.statesAfter, stateV4) } : h))
      : raw.history,
    active: isLoose(raw.active) ? { ...raw.active, endedEarly: false } : raw.active,
  }
}

export const isV4 = (raw: unknown): raw is Loose => isLoose(raw) && raw.schemaVersion === 4

/**
 * v4 → v5: односторонні вправи. Нові поля (`sides`, `firstSide`, `sideDone`) необов'язкові, тому
 * наявні записи не змінюються й лишаються двосторонніми. Версія піднята, щоб старіший код не читав нових.
 */
export const migrateV4 = (raw: Loose): Loose => ({ ...raw, schemaVersion: 5 })

/** Привести будь-яку підтримувану версію документа до поточної. */
export function upgrade(raw: unknown): unknown {
  const v3 = isV2(raw) ? migrateV2(raw) : raw
  const v4 = isV3(v3) ? migrateV3(v3) : v3
  return isV4(v4) ? migrateV4(v4) : v4
}
