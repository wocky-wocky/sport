/** Перевірка цілісності даних (завантаження та імпорт). Без зовнішніх залежностей. */
import type { AppData } from '../domain/types.ts'
import { EXERCISES } from '../domain/catalog.ts'
import { defaultSettings, SCHEMA_VERSION } from './schema.ts'
import { isUnilateral, sidesValue } from '../domain/sides.ts'

type Check = (v: unknown, path: string, errors: string[]) => void

const fail = (errors: string[], path: string, what: string) => { if (errors.length < 20) errors.push(`${path}: ${what}`) }
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)

const str: Check = (v, p, e) => { if (typeof v !== 'string') fail(e, p, 'очікується текст') }
const id: Check = (v, p, e) => { if (typeof v !== 'string' || !v) fail(e, p, 'порожній ідентифікатор') }
const num: Check = (v, p, e) => { if (typeof v !== 'number' || !Number.isFinite(v)) fail(e, p, 'очікується число') }
const count: Check = (v, p, e) => { if (typeof v !== 'number' || !Number.isFinite(v) || v < 0) fail(e, p, 'очікується невід’ємне число') }
const bool: Check = (v, p, e) => { if (typeof v !== 'boolean') fail(e, p, 'очікується так/ні') }
const day: Check = (v, p, e) => { if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v)) fail(e, p, 'очікується дата') }
const oneOf = (...list: unknown[]): Check => (v, p, e) => { if (!list.includes(v)) fail(e, p, `недопустиме значення ${JSON.stringify(v)}`) }
const nullable = (c: Check): Check => (v, p, e) => { if (v !== null) c(v, p, e) }
const arr = (c: Check): Check => (v, p, e) => {
  if (!Array.isArray(v)) return fail(e, p, 'очікується список')
  v.forEach((x, i) => c(x, `${p}[${i}]`, e))
}
const obj = (shape: Record<string, Check>): Check => (v, p, e) => {
  if (!isObj(v)) return fail(e, p, 'очікується об’єкт')
  for (const [k, c] of Object.entries(shape)) c(v[k], p ? `${p}.${k}` : k, e)
}
const record = (c: Check): Check => (v, p, e) => {
  if (!isObj(v)) return fail(e, p, 'очікується об’єкт')
  for (const [k, x] of Object.entries(v)) c(x, `${p}.${k}`, e)
}

const optional = (c: Check): Check => (v, p, e) => { if (v !== undefined) c(v, p, e) }
const side = oneOf('left', 'right')
const exerciseId = oneOf(...EXERCISES.map((x) => x.id))
const load = obj({ variantId: id, bandId: nullable(id), setupId: str })
const setResult = obj({ key: id, exerciseId, itemIndex: count, setIndex: count, kind: oneOf('work', 'test'), load, metric: oneOf('reps', 'seconds'), value: count, completedAt: num, sides: optional(obj({ left: nullable(count), right: nullable(count) })) })
const item = obj({ exerciseId, kind: oneOf('work', 'test'), load, targets: arr(count), restSec: count, adjust: num, reasons: arr(obj({ code: str, text: str })), firstSide: optional(side) })
const state = obj({
  exerciseId, load, calibrationId: str, startDate: day, lastCalibrationDate: day, targets: arr(count),
  successes: count, failStreak: count, topStreak: count, techniqueStreak: count, restBonusSec: count,
  lastPerformed: nullable(day), painHold: bool, pendingTest: nullable(obj({ load, reason: oneOf('heavier', 'lighter') })),
  testPostponedUntil: nullable(day), successStreak: count, rampFactor: nullable(count), heavierBlockedUntil: nullable(day),
  recalibrationAdvised: bool, needsRecalibration: bool, painReturn: bool, provisional: bool,
})
const active = obj({
  id, plan: obj({ type: oneOf('upper', 'lower'), mode: oneOf('full', 'short'), warmupSec: count, items: arr(item) }),
  phase: oneOf('warmup', 'preparation', 'activeSet', 'setConfirmation', 'sideSwitch', 'rest', 'transition', 'paused', 'completed', 'interrupted'),
  itemIndex: count, setIndex: count, startedAt: num, phaseAt: num, deadline: nullable(num), timerSec: count, pausedMs: count, lastTickAt: num,
  prepSec: count, endedEarly: bool, results: arr(setResult), feedback: record(obj({})), restOverrides: record(count),
  sideDone: optional(nullable(obj({ left: optional(nullable(count)), right: optional(nullable(count)) }))),
})

const appData = obj({
  schemaVersion: oneOf(SCHEMA_VERSION), revision: count, createdAt: str,
  settings: obj({
    trainingDays: arr(oneOf(0, 1, 2, 3, 4, 5, 6)), sound: bool, volume: count, vibration: bool, wakeLock: bool,
    warmupSec: count, prepSec: count, restCompoundSec: count, restIsolationSec: count, restHoldSec: count,
  }),
  bands: arr(obj({
    id, name: str, color: str, maker: str, lengthCm: nullable(count), lengthKind: oneOf('perimeter', 'half-loop', 'unknown'),
    widthMm: nullable(count), thicknessMm: nullable(count),
    resistance: nullable(obj({ min: nullable(count), max: nullable(count), unit: oneOf('kg', 'lb'), conditions: str })),
    status: oneOf('available', 'unavailable', 'archived'), condition: oneOf('unknown', 'good', 'worn', 'damaged'), photoId: nullable(id), notes: str, createdAt: str,
  })),
  calibrations: arr(obj({
    id, exerciseId, load, at: str, date: day, value: count, metric: oneOf('reps', 'seconds'),
    testType: oneOf('max', 'submax', 'monthly', 'heavier', 'return'), technique: oneOf('good', 'degraded'), notes: str,
    conditions: obj({ fullRom: bool, controlledTempo: bool, rested: bool }), workoutId: nullable(str), excluded: oneOf(undefined, 'blocked', 'equipment'),
    sides: optional(obj({ left: count, right: count })),
  })),
  exercises: record(state),
  history: arr(obj({
    id, type: oneOf('upper', 'lower', 'legacy'), mode: oneOf('full', 'short'), date: day, startedAt: num, durationSec: count,
    status: oneOf('completed', 'partial'), plannedSets: count, items: arr(item), sets: arr(obj({ key: id, exerciseId: str, value: count, sides: optional(obj({ left: nullable(count), right: nullable(count) })) })),
    feedback: record(obj({})), statesBefore: record(state), statesAfter: record(state), endedEarly: bool, rating: nullable(oneOf('easy', 'ok', 'hard')),
  })),
  decisions: arr(obj({ id, code: str, text: str, date: day, exerciseId: str })),
  active: nullable(active),
  measurements: arr(obj({ id, date: day, weightKg: nullable(count), waistCm: nullable(count), chestCm: nullable(count), armCm: nullable(count), hipsCm: nullable(count), custom: arr(obj({ name: str, value: num, unit: str })) })),
  photos: arr(obj({ id, date: day, view: oneOf('front', 'side', 'back') })),
  lastBackupAt: nullable(str), seededBands: optional(arr(id)),
})

/**
 * Результати по сторонах мають бути саме там, де спосіб односторонній, а значення — відповідати слабшій
 * стороні: інакше одностороннє змішалося б із двостороннім.
 */
function checkSides(d: AppData, errors: string[]) {
  const known = new Set<string>(EXERCISES.map((x) => x.id))
  const records = [...d.calibrations, ...d.history.flatMap((h) => h.sets), ...(d.active?.results ?? [])]
  for (const r of records) {
    // записи першої версії не мають поточних вправ і навантажень
    if (!known.has(r.exerciseId) || !r.load) continue
    if (isUnilateral(r.exerciseId, r.load) !== !!r.sides) { errors.push(`${r.exerciseId}: сторони не відповідають способу виконання`); return }
    if (r.sides && r.value !== sidesValue(r.sides)) { errors.push(`${r.exerciseId}: значення не відповідає слабшій стороні`); return }
  }
}

/** Нові необов'язкові налаштування отримують значення за замовчуванням. */
export function withDefaults(raw: unknown): unknown {
  if (!isObj(raw) || !isObj(raw.settings)) return raw
  return { ...raw, settings: { ...defaultSettings(), ...raw.settings } }
}

export function validateData(raw: unknown): { ok: true; data: AppData } | { ok: false; errors: string[] } {
  const value = withDefaults(raw)
  const errors: string[] = []
  appData(value, '', errors)
  if (!errors.length) {
    const d = value as AppData
    const unique = (list: { id: string }[], name: string) => { if (new Set(list.map((x) => x.id)).size !== list.length) errors.push(`${name}: повторювані ідентифікатори`) }
    checkSides(d, errors)
    unique(d.bands, 'bands'); unique(d.history, 'history'); unique(d.calibrations, 'calibrations')
    // колір вставляється в стилі, тому лише #RRGGBB
    if (d.bands.some((b) => !/^#[0-9a-fA-F]{6}$/.test(b.color))) errors.push('bands: некоректний колір')
    if (d.active && !['completed'].includes(d.active.phase) && !d.active.plan.items[d.active.itemIndex]) errors.push('active: неіснуюча вправа')
  }
  return errors.length ? { ok: false, errors } : { ok: true, data: value as AppData }
}
