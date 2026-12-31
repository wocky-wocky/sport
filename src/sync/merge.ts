/** Об'єднання змін із двох пристроїв відносно спільної основи (останнього узгодженого стану). Чисті функції. */
import type { AppData, ExerciseState } from '../domain/types.ts'

/** Те, що йде в базу: без незавершеного тренування (воно належить пристрою) і локального лічильника. */
export const shared = (d: AppData): AppData => ({ ...d, active: null, revision: 0 })

const canon = (v: unknown): unknown => Array.isArray(v) ? v.map(canon)
  : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).filter(([, x]) => x !== undefined).sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, x]) => [k, canon(x)])) : v
export const same = (a: unknown, b: unknown) => JSON.stringify(canon(a)) === JSON.stringify(canon(b))

/** Змінила одна сторона — береться її значення; обидві — вирішує `clash`. */
function pick<T>(base: T, local: T, server: T, clash: (l: T, s: T) => T = (l) => l): T {
  if (same(local, server) || same(local, base)) return server
  return same(server, base) ? local : clash(local, server)
}

/** Список за id: додане з обох боків лишається; видалене з одного — зникає, якщо інший його не змінював. */
function lists<T extends { id: string }>(base: T[], local: T[], server: T[], by?: (x: T) => string | number): T[] {
  if (same(local, base)) return server
  if (same(server, base)) return local
  const B = new Map(base.map((x) => [x.id, x])), L = new Map(local.map((x) => [x.id, x])), S = new Map(server.map((x) => [x.id, x]))
  const out: T[] = []
  for (const id of new Set([...L.keys(), ...S.keys()])) {
    const b = B.get(id), l = L.get(id), s = S.get(id)
    const x = l && s ? pick(b, l, s) : b && same(b, l ?? s) ? undefined : l ?? s
    if (x) out.push(x)
  }
  if (by) out.sort((p, q) => { const x = by(p), y = by(q); return x < y ? -1 : x > y ? 1 : 0 })
  return out
}

const fresh = (s: ExerciseState) => (s.lastPerformed && s.lastPerformed > s.lastCalibrationDate ? s.lastPerformed : s.lastCalibrationDate)

export function merge(base: AppData, local: AppData, server: AppData): AppData {
  const exercises: AppData['exercises'] = {}
  for (const id of new Set([...Object.keys(local.exercises), ...Object.keys(server.exercises)] as (keyof AppData['exercises'])[])) {
    // обидва пристрої тренували ту саму вправу: вірити свіжішому стану
    const x = pick(base.exercises[id], local.exercises[id], server.exercises[id], (l, s) => (!l ? s : !s ? l : fresh(s) > fresh(l) ? s : l))
    if (x) exercises[id] = x
  }
  const settings = { ...server.settings }
  for (const k of Object.keys(local.settings) as (keyof AppData['settings'])[]) Object.assign(settings, { [k]: pick<unknown>(base.settings[k], local.settings[k], server.settings[k]) })
  return {
    ...server, settings, exercises,
    bands: lists(base.bands, local.bands, server.bands),
    calibrations: lists(base.calibrations, local.calibrations, server.calibrations, (x) => x.at),
    history: lists(base.history, local.history, server.history, (x) => x.startedAt),
    decisions: lists(base.decisions, local.decisions, server.decisions, (x) => x.at),
    measurements: lists(base.measurements, local.measurements, server.measurements, (x) => x.date),
    photos: lists(base.photos, local.photos, server.photos, (x) => x.date),
    legacy: pick(base.legacy, local.legacy, server.legacy),
    lastBackupAt: pick(base.lastBackupAt, local.lastBackupAt, server.lastBackupAt),
    seededBands: [...new Set([...(server.seededBands ?? []), ...(local.seededBands ?? [])])],
    active: local.active, revision: local.revision,
  }
}
