/**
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
      status: 'completed', plannedSets: sets.length, items: [], sets, feedback: {}, wellbeing: null, statesBefore: {}, statesAfter: {},
    }
  })
  const maxes = Object.entries(raw.maxes ?? {}).flatMap(([exerciseId, m]) =>
    m && typeof m.value === 'number' && isDay(m.date) ? [{ exerciseId, value: m.value, band: m.band ?? 'none', date: m.date }] : [])
  return { ...data, history, legacy: { profile: raw.profile ?? null, maxes } }
}
